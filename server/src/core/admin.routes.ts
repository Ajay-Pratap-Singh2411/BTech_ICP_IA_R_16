import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middlewares/auth";
import { Fingerprint } from "../models/fingerprint.model";
import { FingerprintSet } from "../models/fingerprint-set.model";
import { Threshold } from "../models/threshold.model";
import { AppError } from "../shared/errors";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";

export const adminRoutes = Router();

const thresholdDefaults = [
  { sensitivity: "LOW", windowMs: 15000, flagScore: 6, debounceMs: 30000 },
  { sensitivity: "MEDIUM", windowMs: 15000, flagScore: 4, debounceMs: 30000 },
  { sensitivity: "HIGH", windowMs: 15000, flagScore: 2, debounceMs: 30000 },
] as const;

const fingerprintSchema = z.object({
  name: z.string().trim().min(1).max(100),
  tool: z.string().trim().min(1).max(100),
  matcherType: z.enum(["SELECTOR", "IFRAME_SRC", "GLOBAL_VAR"]),
  matcher: z.string().trim().min(1).max(500),
  weight: z.number().min(0).max(100),
  severity: z.enum(["LOW", "MED", "HIGH"]),
  isActive: z.boolean().optional(),
}).strict();

adminRoutes.use(requireAuth, requireRole("ADMIN"));

adminRoutes.get(
  "/fingerprints",
  asyncRoute(async (_req, res) => {
    const [fingerprints, thresholds] = await Promise.all([
      Fingerprint.find().sort({ name: 1 }).lean(),
      Promise.all(thresholdDefaults.map((defaults) =>
        Threshold.findOneAndUpdate(
          { sensitivity: defaults.sensitivity },
          { $setOnInsert: defaults },
          { upsert: true, new: true },
        ).lean(),
      )),
    ]);
    ok(res, {
      fingerprints: fingerprints.map((fp) => ({ ...fp, _id: fp._id.toString() })),
      thresholds,
    });
  }),
);

adminRoutes.post(
  "/fingerprints",
  asyncRoute(async (req, res) => {
    const parsed = fingerprintSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    const fingerprint = await Fingerprint.create(parsed.data);
    ok(res, { ...fingerprint.toObject(), _id: fingerprint.id }, 201);
  }),
);

adminRoutes.patch(
  "/fingerprints/:id",
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError(404, "FINGERPRINT_NOT_FOUND", "Fingerprint not found");
    const parsed = fingerprintSchema.partial().safeParse(req.body);
    if (!parsed.success || Object.keys(req.body as object).length === 0) {
      throw new AppError(400, "VALIDATION_ERROR", "A valid set of fingerprint fields is required", parsed.success ? undefined : parsed.error.flatten());
    }
    const fingerprint = await Fingerprint.findByIdAndUpdate(req.params.id, { $set: parsed.data }, { new: true }).lean();
    if (!fingerprint) throw new AppError(404, "FINGERPRINT_NOT_FOUND", "Fingerprint not found");
    ok(res, { ...fingerprint, _id: fingerprint._id.toString() });
  }),
);

adminRoutes.get(
  "/thresholds",
  asyncRoute(async (_req, res) => {
    const thresholds = await Promise.all(thresholdDefaults.map((defaults) =>
      Threshold.findOneAndUpdate(
        { sensitivity: defaults.sensitivity },
        { $setOnInsert: defaults },
        { upsert: true, new: true },
      ).lean(),
    ));
    ok(res, thresholds);
  }),
);

adminRoutes.patch(
  "/thresholds/:sensitivity",
  asyncRoute(async (req, res) => {
    const sensitivity = z.enum(["LOW", "MEDIUM", "HIGH"]).safeParse(req.params.sensitivity);
    const values = z.object({
      windowMs: z.number().int().min(1000).max(120000).optional(),
      flagScore: z.number().min(1).max(100).optional(),
      debounceMs: z.number().int().min(0).max(600000).optional(),
    }).strict().safeParse(req.body);
    if (!sensitivity.success || !values.success || Object.keys(req.body as object).length === 0) {
      throw new AppError(400, "VALIDATION_ERROR", "A valid threshold sensitivity and at least one setting are required");
    }
    const threshold = await Threshold.findOneAndUpdate(
      { sensitivity: sensitivity.data },
      { $set: values.data, $setOnInsert: thresholdDefaults.find((item) => item.sensitivity === sensitivity.data) },
      { upsert: true, new: true, runValidators: true },
    ).lean();
    ok(res, threshold);
  }),
);

adminRoutes.get(
  "/fingerprint-sets",
  asyncRoute(async (_req, res) => {
    const sets = await FingerprintSet.find().populate("fingerprintIds", "_id name tool isActive").sort({ name: 1 }).lean();
    ok(res, sets.map((item) => ({ ...item, _id: item._id.toString() })));
  }),
);

adminRoutes.post(
  "/fingerprint-sets",
  asyncRoute(async (req, res) => {
    const parsed = z.object({
      name: z.string().trim().min(1).max(100),
      fingerprintIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).default([]),
    }).strict().safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    if (new Set(parsed.data.fingerprintIds).size !== parsed.data.fingerprintIds.length) {
      throw new AppError(400, "DUPLICATE_FINGERPRINT", "A fingerprint can only appear once in a set");
    }
    const count = await Fingerprint.countDocuments({ _id: { $in: parsed.data.fingerprintIds } });
    if (count !== parsed.data.fingerprintIds.length) {
      throw new AppError(400, "INVALID_FINGERPRINT", "A fingerprint does not exist");
    }
    const set = await FingerprintSet.create(parsed.data);
    ok(res, { ...set.toObject(), _id: set.id }, 201);
  }),
);
