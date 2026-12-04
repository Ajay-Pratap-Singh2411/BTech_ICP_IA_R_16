import { Router } from "express";
import PDFDocument from "pdfkit";
import { requireAuth, requireRole } from "../middlewares/auth";
import { Exam } from "../models/exam.model";
import { Flag } from "../models/flag.model";
import { Session } from "../models/session.model";
import { AppError } from "../shared/errors";
import { canProctorExam } from "../shared/permissions";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";

export const reportRoutes = Router();

const validId = (id: string) => /^[a-f\d]{24}$/i.test(id);

reportRoutes.get(
  "/exams/:id/report",
  requireAuth,
  requireRole("PROCTOR", "ADMIN"),
  asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");
    if (!(await canProctorExam(req.user!, req.params.id))) {
      throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
    }
    const exam = await Exam.findById(req.params.id).select("title").lean();
    if (!exam) throw new AppError(404, "EXAM_NOT_FOUND", "Exam not found");

    const sessions = await Session.find({ examId: req.params.id })
      .populate("candidateId", "_id name email")
      .sort({ startedAt: 1 })
      .lean();
    const flags = await Flag.find({ examId: req.params.id }).sort({ raisedAt: 1 }).lean();
    const flagsBySession = new Map<string, typeof flags>();
    const flagsByType = new Map<string, number>();
    for (const flag of flags) {
      const sessionKey = flag.sessionId.toString();
      flagsBySession.set(sessionKey, [...(flagsBySession.get(sessionKey) || []), flag]);
      flagsByType.set(flag.code, (flagsByType.get(flag.code) || 0) + 1);
    }

    const candidates = sessions.map((session) => {
      const sessionFlags = flagsBySession.get(session._id.toString()) || [];
      const counts = { HIGH: 0, MED: 0, LOW: 0 };
      for (const flag of sessionFlags) counts[flag.severity] += 1;
      const highest = counts.HIGH > 0 ? "HIGH" : counts.MED > 0 ? "MED" : counts.LOW > 0 ? "LOW" : "NONE";
      const verdict = sessionFlags.some((flag) => flag.verdict === "SUSPICIOUS")
        ? "SUSPICIOUS"
        : sessionFlags.length > 0 && sessionFlags.every((flag) => flag.verdict === "CLEARED")
          ? "CLEARED"
          : "PENDING";
      const candidate = session.candidateId as unknown as { _id: { toString(): string }; name: string; email: string };
      return {
        sessionId: session._id.toString(),
        name: candidate.name,
        email: candidate.email,
        highest,
        high: counts.HIGH,
        medium: counts.MED,
        low: counts.LOW,
        verdict,
      };
    });

    const report = {
      examTitle: exam.title,
      flagsByType: [...flagsByType].map(([code, count]) => ({ code, count })),
      candidates,
    };
    const format = req.query.format;
    if (format === "csv") {
      const escapeCsv = (value: string | number) => {
        const safe = String(value).replace(/^[=+\-@]/, "'$&");
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const rows = [
        ["Candidate", "Email", "Highest", "High", "Medium", "Low", "Verdict"],
        ...candidates.map((candidate) => [
          candidate.name,
          candidate.email,
          candidate.highest,
          candidate.high,
          candidate.medium,
          candidate.low,
          candidate.verdict,
        ]),
      ];
      res.type("text/csv").attachment(`exam-${req.params.id}-report.csv`);
      res.send(rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n"));
      return;
    }
    if (format === "pdf") {
      res.type("application/pdf").attachment(`exam-${req.params.id}-report.pdf`);
      const pdf = new PDFDocument({ margin: 48 });
      pdf.pipe(res);
      pdf.fontSize(18).text(`Integrity report: ${exam.title}`);
      pdf.moveDown();
      pdf.fontSize(10).text(`Candidates: ${candidates.length} | Flags: ${flags.length}`);
      pdf.moveDown();
      for (const candidate of candidates) {
        pdf.fontSize(11).text(`${candidate.name} (${candidate.email})`);
        pdf.fontSize(9).text(
          `Highest: ${candidate.highest} | High: ${candidate.high} | Medium: ${candidate.medium} | Low: ${candidate.low} | Verdict: ${candidate.verdict}`,
        );
        pdf.moveDown(0.5);
      }
      pdf.end();
      return;
    }
    ok(res, report);
  }),
);
