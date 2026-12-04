import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middlewares/auth";
import { Exam } from "../models/exam.model";
import { Fingerprint } from "../models/fingerprint.model";
import { Session } from "../models/session.model";
import { User } from "../models/user.model";
import { AppError } from "../shared/errors";
import { signToken } from "../shared/auth-token";
import { canProctorExam } from "../shared/permissions";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";

export const examRoutes = Router();

const questionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  type: z.enum(["MCQ", "TEXT"]),
  prompt: z.string().trim().min(1).max(2000),
  options: z.array(z.string().trim().min(1).max(300)).max(12).default([]),
}).superRefine((question, ctx) => {
  if (question.type === "MCQ" && question.options.length < 2) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["options"], message: "MCQ questions require at least two options" });
  }
  if (question.type === "TEXT" && question.options.length > 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["options"], message: "Text questions cannot have options" });
  }
});

const examInputSchema = z.object({
  title: z.string().trim().min(2).max(160),
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
  sensitivity: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
  candidateIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).default([]),
  proctorIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).default([]),
  questions: z.array(questionSchema).max(100).default([]),
}).strict();

const examSchema = examInputSchema.refine((value) => value.endAt > value.startAt, {
  path: ["endAt"],
  message: "The exam end time must be after its start time",
});

function parsePage(query: Record<string, unknown>): { page: number; limit: number } {
  const page = Math.max(Number.parseInt(String(query.page || "1"), 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(String(query.limit || "20"), 10) || 20, 1), 500);
  return { page, limit };
}

function validId(id: string): boolean {
  return /^[a-f\d]{24}$/i.test(id);
}

async function validateAssignments(candidateIds: string[], proctorIds: string[]): Promise<void> {
  if (new Set(candidateIds).size !== candidateIds.length || new Set(proctorIds).size !== proctorIds.length) {
    throw new AppError(400, "DUPLICATE_ASSIGNMENT", "Each user can only be assigned once");
  }
  const [candidates, proctors] = await Promise.all([
    User.countDocuments({ _id: { $in: candidateIds }, role: "CANDIDATE", isActive: true }),
    User.countDocuments({ _id: { $in: proctorIds }, role: "PROCTOR", isActive: true }),
  ]);
  if (candidates !== candidateIds.length || proctors !== proctorIds.length) {
    throw new AppError(400, "INVALID_ASSIGNMENT", "Assignments must reference active users with the matching role");
  }
}

examRoutes.use(requireAuth);

examRoutes.get(
  "/",
  asyncRoute(async (req, res) => {
    const { page, limit } = parsePage(req.query as Record<string, unknown>);
    const search = String(req.query.search || "").trim();
    const filter: Record<string, unknown> = {};
    if (req.user!.role === "CANDIDATE") filter.candidateIds = req.user!.id;
    if (req.user!.role === "PROCTOR") filter.proctorIds = req.user!.id;
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.title = new RegExp(escaped, "i");
    }
    const [items, total] = await Promise.all([
      Exam.find(filter).sort({ startAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Exam.countDocuments(filter),
    ]);
    ok(res, {
      items: items.map((exam) => ({
        ...exam,
        _id: exam._id.toString(),
        questionCount: exam.questions.length,
        questions: undefined,
      })),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  }),
);

examRoutes.post(
  "/",
  requireRole("ADMIN"),
  asyncRoute(async (req, res) => {
    const parsed = examSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    }
    await validateAssignments(parsed.data.candidateIds, parsed.data.proctorIds);
    const exam = await Exam.create({ ...parsed.data, createdBy: req.user!.id });
    ok(res, { ...exam.toObject(), _id: exam.id }, 201);
  }),
);

examRoutes.get(
  "/:id",
  asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    const exam = await Exam.findById(req.params.id).lean();
    if (!exam) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");

    if (req.user!.role === "CANDIDATE") {
      if (!exam.candidateIds.some((id) => id.toString() === req.user!.id)) {
        throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
      }
      const active = Date.now() >= exam.startAt.getTime() && Date.now() <= exam.endAt.getTime();
      ok(res, { ...exam, _id: exam._id.toString(), questions: active ? exam.questions : [] });
      return;
    }
    if (req.user!.role === "PROCTOR" && !(await canProctorExam(req.user!, req.params.id))) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }
    ok(res, { ...exam, _id: exam._id.toString() });
  }),
);

examRoutes.patch(
  "/:id",
  requireRole("ADMIN"),
  asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    const parsed = examInputSchema.partial().strict().safeParse(req.body);
    if (!parsed.success || Object.keys(req.body as object).length === 0) {
      throw new AppError(400, "VALIDATION_ERROR", "A valid set of exam fields is required", parsed.success ? undefined : parsed.error.flatten());
    }
    const current = await Exam.findById(req.params.id);
    if (!current) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    const merged = {
      title: parsed.data.title ?? current.title,
      startAt: parsed.data.startAt ?? current.startAt,
      endAt: parsed.data.endAt ?? current.endAt,
      sensitivity: parsed.data.sensitivity ?? current.sensitivity,
      candidateIds: parsed.data.candidateIds ?? current.candidateIds.map(String),
      proctorIds: parsed.data.proctorIds ?? current.proctorIds.map(String),
      questions: parsed.data.questions ?? current.questions,
    };
    if (merged.endAt <= merged.startAt) throw new AppError(400, "INVALID_EXAM_WINDOW", "The exam end time must be after its start time");
    await validateAssignments(merged.candidateIds, merged.proctorIds);
    current.set(merged);
    await current.save();
    ok(res, { ...current.toObject(), _id: current.id });
  }),
);

examRoutes.post(
  "/:id/sessions",
  requireRole("CANDIDATE"),
  asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    const exam = await Exam.findById(req.params.id);
    if (!exam) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    if (!exam.candidateIds.some((id) => id.toString() === req.user!.id)) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }
    const now = new Date();
    if (now < exam.startAt || now > exam.endAt) {
      throw new AppError(403, "EXAM_NOT_OPEN", "This exam is not currently open");
    }
    const bodySchema = z.object({
      userAgent: z.string().max(512).optional(),
      screen: z.object({ width: z.number().int().min(0), height: z.number().int().min(0) }).optional(),
    }).strict();
    const body = bodySchema.safeParse(req.body);
    if (!body.success) throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", body.error.flatten());

    let session = await Session.findOne({ examId: exam.id, candidateId: req.user!.id });
    if (session?.status === "ENDED") throw new AppError(409, "SESSION_ENDED", "This exam session has already ended");
    if (!session) {
      session = await Session.create({
        examId: exam.id,
        candidateId: req.user!.id,
        status: "ONLINE",
        focused: true,
        startedAt: now,
        lastHeartbeat: now,
        ...body.data,
      });
    } else {
      session.status = "ONLINE";
      session.focused = true;
      session.lastHeartbeat = now;
      await session.save();
    }
    const expiresInSeconds = Math.max(Math.floor((exam.endAt.getTime() - now.getTime()) / 1000), 1);
    const wsToken = signToken(
      { id: req.user!.id, role: "CANDIDATE", sessionId: session.id },
      `${expiresInSeconds}s`,
    );
    const fingerprints = await Fingerprint.find({ isActive: true })
      .select("_id name tool matcherType matcher weight severity")
      .lean();
    ok(res, {
      sessionId: session.id,
      wsToken,
      fingerprints: fingerprints.map((fp) => ({
        id: fp._id.toString(),
        name: fp.name,
        tool: fp.tool,
        matcherType: fp.matcherType,
        matcher: fp.matcher,
        weight: fp.weight,
        severity: fp.severity,
      })),
    }, 201);
  }),
);

examRoutes.get(
  "/:id/sessions",
  requireRole("PROCTOR", "ADMIN"),
  asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    if (!(await canProctorExam(req.user!, req.params.id))) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }
    const { page, limit } = parsePage(req.query as Record<string, unknown>);
    const sessions = await Session.find({ examId: req.params.id })
      .populate("candidateId", "_id name email role isActive")
      .sort({ startedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();
    const total = await Session.countDocuments({ examId: req.params.id });
    ok(res, {
      items: sessions.map((session) => ({ ...session, _id: session._id.toString(), examId: session.examId.toString() })),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  }),
);
