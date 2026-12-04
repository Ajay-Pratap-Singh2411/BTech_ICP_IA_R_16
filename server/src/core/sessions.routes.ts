import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middlewares/auth";
import { Exam } from "../models/exam.model";
import { Session } from "../models/session.model";
import { AppError } from "../shared/errors";
import { canProctorExam } from "../shared/permissions";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";
import { notifySessionEnded } from "../realtime/runtime";

export const sessionRoutes = Router();

sessionRoutes.get(
  "/:id",
  requireAuth,
  requireRole("PROCTOR", "ADMIN"),
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    const session = await Session.findById(req.params.id)
      .populate("candidateId", "_id name email role isActive")
      .lean();
    if (!session) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    if (!(await canProctorExam(req.user!, session.examId.toString()))) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }
    ok(res, {
      ...session,
      _id: session._id.toString(),
      examId: session.examId.toString(),
    });
  }),
);

sessionRoutes.post(
  "/:id/end",
  requireAuth,
  requireRole("CANDIDATE"),
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    const schema = z.object({
      answers: z.array(z.object({
        questionId: z.string().trim().min(1).max(80),
        value: z.string().max(10000),
      }).strict()).max(100).optional(),
    }).strict();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    }

    const session = await Session.findById(req.params.id);
    if (!session || session.candidateId.toString() !== req.user!.id) {
      throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    }
    if (session.status === "ENDED") throw new AppError(409, "SESSION_ENDED", "This session has already ended");

    const exam = await Exam.findById(session.examId).select("questions endAt");
    if (!exam) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    const validQuestionIds = new Set(exam.questions.map((question) => question.id));
    const answers = parsed.data.answers ?? [];
    if (new Set(answers.map((answer) => answer.questionId)).size !== answers.length ||
        answers.some((answer) => !validQuestionIds.has(answer.questionId))) {
      throw new AppError(400, "INVALID_ANSWERS", "Answers must reference unique questions in this exam");
    }

    session.set("answers", answers);
    session.status = "ENDED";
    session.endedAt = new Date();
    session.focused = false;
    await session.save();
    await notifySessionEnded(session.id, session.examId.toString());
    ok(res, { sessionId: session.id, status: session.status, endedAt: session.endedAt });
  }),
);
