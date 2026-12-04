import { Router } from "express";
import { requireAuth, requireRole } from "../middlewares/auth";
import { Session } from "../models/session.model";
import { AppError } from "../shared/errors";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";
import { validateSignalsBatchPayload } from "./validation";
import { ingestSignals } from "./runtime";

export const signalRoutes = Router();

signalRoutes.post(
  "/sessions/:id/signals",
  requireAuth,
  requireRole("CANDIDATE"),
  asyncRoute(async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    const parsed = validateSignalsBatchPayload({ ...req.body, sessionId: req.params.id });
    if (!parsed.ok) throw new AppError(400, "VALIDATION_ERROR", parsed.error);
    const session = await Session.findById(req.params.id).select("candidateId");
    if (!session || session.candidateId.toString() !== req.user!.id) {
      throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
    }

    const result = await ingestSignals({
      sessionId: req.params.id,
      candidateId: req.user!.id,
      signals: parsed.data.signals,
    });
    if (!result.ok) {
      const status = result.code === "NOT_FOUND" ? 404 : result.code === "FORBIDDEN" ? 403 : 409;
      throw new AppError(status, result.code, result.message);
    }
    ok(res, { accepted: true, raisedCount: result.raisedCount });
  }),
);
