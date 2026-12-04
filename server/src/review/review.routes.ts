import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middlewares/auth";
import { Flag } from "../models/flag.model";
import { Session } from "../models/session.model";
import { User } from "../models/user.model";
import { AppError } from "../shared/errors";
import { canProctorExam } from "../shared/permissions";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";

export const reviewRoutes = Router();

reviewRoutes.use(requireAuth, requireRole("PROCTOR", "ADMIN"));

reviewRoutes.get(
  "/exams/:id/flags",
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    if (!(await canProctorExam(req.user!, req.params.id))) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }
    const flags = await Flag.find({ examId: req.params.id }).sort({ raisedAt: -1 }).lean();
    ok(res, flags.map((flag) => ({
      ...flag,
      _id: flag._id.toString(),
      sessionId: flag.sessionId.toString(),
      examId: flag.examId.toString(),
    })));
  }),
);

reviewRoutes.get(
  "/sessions/:id/flags",
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    const session = await Session.findById(req.params.id).lean();
    if (!session) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    if (!(await canProctorExam(req.user!, session.examId.toString()))) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }

    const [flags, candidate] = await Promise.all([
      Flag.find({ sessionId: session._id }).sort({ raisedAt: -1 }).lean(),
      User.findById(session.candidateId).select("_id name email role").lean(),
    ]);
    ok(res, flags.map((flag) => ({
      ...flag,
      _id: flag._id.toString(),
      sessionId: flag.sessionId.toString(),
      examId: flag.examId.toString(),
      candidate: candidate ? { ...candidate, _id: candidate._id.toString() } : undefined,
    })));
  }),
);

reviewRoutes.patch(
  "/flags/:id",
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError(404, "FLAG_NOT_FOUND", "Flag not found");
    const schema = z.object({
      reviewed: z.boolean().optional(),
      note: z.string().trim().max(1000).optional(),
      verdict: z.enum(["PENDING", "SUSPICIOUS", "CLEARED"]).optional(),
    }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || Object.keys(req.body as object).length === 0) {
      throw new AppError(400, "VALIDATION_ERROR", "A valid review update is required", parsed.success ? undefined : parsed.error.flatten());
    }
    const flag = await Flag.findById(req.params.id);
    if (!flag) throw new AppError(404, "FLAG_NOT_FOUND", "Flag not found");
    if (!(await canProctorExam(req.user!, flag.examId.toString()))) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }
    if (parsed.data.reviewed !== undefined) flag.reviewed = parsed.data.reviewed;
    if (parsed.data.note !== undefined) flag.note = parsed.data.note;
    if (parsed.data.verdict !== undefined) flag.verdict = parsed.data.verdict;
    if (parsed.data.reviewed || (parsed.data.verdict && parsed.data.verdict !== "PENDING")) {
      flag.reviewedBy = req.user!.id as never;
    }
    await flag.save();
    ok(res, { ...flag.toObject(), _id: flag.id, sessionId: flag.sessionId.toString(), examId: flag.examId.toString() });
  }),
);
