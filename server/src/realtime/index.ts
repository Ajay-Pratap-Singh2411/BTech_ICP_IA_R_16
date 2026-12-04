import type { Server as HttpServer } from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import { Server as SocketServer, type Socket } from "socket.io";
import { redis } from "../config/redis";
import { env } from "../config/env";
import { Exam } from "../models/exam.model";
import { Fingerprint } from "../models/fingerprint.model";
import { FingerprintSet } from "../models/fingerprint-set.model";
import { Flag } from "../models/flag.model";
import { Session } from "../models/session.model";
import { Threshold } from "../models/threshold.model";
import { User } from "../models/user.model";
import { AppError } from "../shared/errors";
import { verifyToken } from "../shared/auth-token";
import { canProctorExam } from "../shared/permissions";
import { SEVERITY_RANK, DEFAULT_THRESHOLDS } from "../scoring/types";
import type { FingerprintConfig, Severity } from "../scoring/types";
import { claimSummaryBroadcastLease, getExamSummary, getTrackedActiveExams, trackActiveExam } from "../redis/examSummary";
import { markSessionEnded, recordHeartbeat, sweepStaleSessions } from "../redis/presence";
import type { SessionPresenceSeed } from "../redis/presence";
import { SignalIngestor } from "./ingest";
import type { CachedSessionContext } from "./ingest";
import { SocketRateLimiter } from "./rateLimit";
import type { RedisLike } from "../redis/types";
import { validateHeartbeatPayload, validateProctorJoinPayload, validateSessionJoinPayload, validateSignalsBatchPayload } from "./validation";
import { FlagWriteQueue } from "./writeQueue";
import { setSessionEndHandler, setSignalIngestor } from "./runtime";

const roomForExam = (examId: string) => `exam:${examId}`;
const roomForSession = (sessionId: string) => `session:${sessionId}`;

interface SocketPrincipal {
  id: string;
  role: "CANDIDATE" | "PROCTOR" | "ADMIN";
  sessionId?: string;
}

function readCookieToken(cookieHeader: string | undefined): string | undefined {
  const entry = cookieHeader?.split(";").map((part) => part.trim()).find((part) => part.startsWith("accessToken="));
  if (!entry) return undefined;
  try {
    return decodeURIComponent(entry.slice("accessToken=".length));
  } catch {
    return undefined;
  }
}

function principalFor(socket: Socket): SocketPrincipal | undefined {
  return socket.data.principal as SocketPrincipal | undefined;
}

function severityAtLeast(current: string, next: Severity): Severity | "NONE" {
  if (current === "LOW" || current === "MED" || current === "HIGH") {
    return SEVERITY_RANK[current] >= SEVERITY_RANK[next] ? current : next;
  }
  return next;
}

const redisLike: RedisLike = {
  zadd: (key, ...args) => redis.zadd(key, ...args),
  zrem: (key, ...members) => redis.zrem(key, ...members),
  zremrangebyscore: (key, min, max) => redis.zremrangebyscore(key, min, max),
  zrangebyscore: (key, min, max) => redis.zrangebyscore(key, min, max),
  pexpire: (key, milliseconds) => redis.pexpire(key, milliseconds),
  set: (key, value, ...args) => {
    if (args[0] !== "PX" || typeof args[1] !== "number") {
      return Promise.reject(new Error("Unsupported Redis SET options"));
    }
    return args[2] === "NX"
      ? redis.set(key, value, "PX", args[1], "NX")
      : redis.set(key, value, "PX", args[1]);
  },
  get: (key) => redis.get(key),
  del: (...keys) => redis.del(...keys),
  hgetall: (key) => redis.hgetall(key),
  hset: (key, ...args) => redis.hset(key, ...args),
  hincrby: (key, field, increment) => redis.hincrby(key, field, increment),
  sadd: (key, ...members) => redis.sadd(key, ...members),
  srem: (key, ...members) => redis.srem(key, ...members),
  scard: (key) => redis.scard(key),
  smembers: (key) => redis.smembers(key),
};

export async function initRealtime(httpServer: HttpServer): Promise<void> {
  const pubClient = redis.duplicate();
  const subClient = redis.duplicate();
  await Promise.all([pubClient.connect(), subClient.connect()]);

  const io = new SocketServer(httpServer, {
    cors: { origin: env.CLIENT_ORIGIN, credentials: true },
    transports: ["websocket", "polling"],
  });
  io.adapter(createAdapter(pubClient, subClient));

  const queue = new FlagWriteQueue({
    async insertManyFlags(docs) {
      if (docs.length > 0) await Flag.insertMany(docs, { ordered: true });
    },
    async bulkWriteSessions(updates) {
      if (updates.length === 0) return;
      const sessionIds = updates.map((update) => update.sessionId);
      const sessions = await Session.find({ _id: { $in: sessionIds } }).select("_id maxSeverity").lean();
      const currentSeverity = new Map(sessions.map((session) => [session._id.toString(), session.maxSeverity]));
      await Session.bulkWrite(updates.map((update) => ({
        updateOne: {
          filter: { _id: update.sessionId },
          update: {
            $inc: { flagCount: update.flagDelta },
            $set: { maxSeverity: severityAtLeast(currentSeverity.get(update.sessionId) || "NONE", update.maxSeverity) },
          },
        },
      })));
    },
  }, {
    onError(error, context) {
      console.error(`Flag persistence failed (${context})`, error instanceof Error ? error.message : "unknown error");
    },
  });
  queue.start();

  const emitSessionStatus = (event: {
    examId: string;
    sessionId: string;
    status: "ONLINE" | "OFFLINE" | "ENDED";
    focused: boolean;
    flagCount: number;
    maxSeverity: "NONE" | Severity;
  }) => {
    io.to(roomForExam(event.examId)).emit("session:status", event);
  };

  const loadPresenceState = async (sessionId: string): Promise<SessionPresenceSeed | null> => {
    const session = await Session.findById(sessionId).select("examId status focused flagCount maxSeverity").lean();
    if (!session) return null;
    return {
      sessionId,
      examId: session.examId.toString(),
      status: session.status,
      focused: session.focused,
      flagCount: session.flagCount,
      maxSeverity: session.maxSeverity,
    };
  };

  const presenceDependencies = {
    redis: redisLike,
    loadSessionState: loadPresenceState,
    async persistSessionChange(update: {
      sessionId: string;
      status: "ONLINE" | "OFFLINE" | "ENDED";
      focused: boolean;
      lastHeartbeat?: Date;
    }) {
      await Session.updateOne(
        { _id: update.sessionId, status: { $ne: "ENDED" } },
        { $set: update },
      );
    },
    emitSessionStatus,
  };

  const ingestor = new SignalIngestor({
    redis: redisLike,
    writeQueue: queue,
    async loadSessionContext(sessionId): Promise<CachedSessionContext | null> {
      const session = await Session.findById(sessionId).select("examId candidateId status startedAt maxSeverity").lean();
      if (!session) return null;
      const [exam, candidate] = await Promise.all([
        Exam.findById(session.examId).select("startAt endAt sensitivity fingerprintSetId").lean(),
        User.findById(session.candidateId).select("_id name").lean(),
      ]);
      if (!exam || !candidate) return null;

      const fingerprintSet = exam.fingerprintSetId
        ? await FingerprintSet.findById(exam.fingerprintSetId).select("fingerprintIds").lean()
        : null;
      const fingerprintFilter = fingerprintSet
        ? { _id: { $in: fingerprintSet.fingerprintIds }, isActive: true }
        : { isActive: true };
      const fingerprints = await Fingerprint.find(fingerprintFilter)
        .select("_id name tool matcherType matcher weight severity isActive")
        .lean();
      const configuredThreshold = await Threshold.findOne({ sensitivity: exam.sensitivity }).lean();
      const defaultThreshold = DEFAULT_THRESHOLDS[exam.sensitivity];
      const threshold = configuredThreshold
        ? {
            sensitivity: configuredThreshold.sensitivity,
            windowMs: configuredThreshold.windowMs,
            flagScore: configuredThreshold.flagScore,
            debounceMs: configuredThreshold.debounceMs,
          }
        : defaultThreshold;

      return {
        sessionId,
        examId: exam._id.toString(),
        candidate: { id: candidate._id.toString(), name: candidate.name },
        status: session.status,
        startedAtMs: session.startedAt.getTime(),
        maxSeverity: session.maxSeverity,
        examStartMs: exam.startAt.getTime(),
        examEndMs: exam.endAt.getTime(),
        fingerprints: fingerprints.map((fingerprint): FingerprintConfig => ({
          id: fingerprint._id.toString(),
          name: fingerprint.name,
          tool: fingerprint.tool,
          matcherType: fingerprint.matcherType,
          matcher: fingerprint.matcher,
          weight: fingerprint.weight,
          severity: fingerprint.severity,
          isActive: fingerprint.isActive,
        })),
        threshold,
      };
    },
    emitFlagNew(examId, payload) {
      io.to(roomForExam(examId)).emit("flag:new", payload);
    },
  });
  setSignalIngestor(ingestor);
  setSessionEndHandler(async (sessionId, examId) => {
    await markSessionEnded(redisLike, sessionId, examId);
    const session = await Session.findById(sessionId).select("flagCount maxSeverity").lean();
    io.to(roomForExam(examId)).emit("session:status", {
      sessionId,
      examId,
      status: "ENDED",
      focused: false,
      flagCount: session?.flagCount ?? 0,
      maxSeverity: session?.maxSeverity ?? "NONE",
    });
  });

  io.use((socket, next) => {
    void (async () => {
      const authToken = socket.handshake.auth.token;
      const token = typeof authToken === "string" ? authToken : readCookieToken(socket.handshake.headers.cookie);
      if (!token) throw new AppError(401, "UNAUTHENTICATED", "Authentication is required");
      const payload = verifyToken(token);
      const user = await User.findById(payload.id).select("_id role isActive").lean();
      if (!user || !user.isActive || user.role !== payload.role) {
        throw new AppError(401, "UNAUTHENTICATED", "This account is unavailable");
      }
      if (payload.sessionId && user.role !== "CANDIDATE") {
        throw new AppError(401, "INVALID_TOKEN", "Invalid session token");
      }
      if (payload.sessionId) {
        const session = await Session.findById(payload.sessionId).select("candidateId status").lean();
        if (!session || session.candidateId.toString() !== user._id.toString() || session.status === "ENDED") {
          throw new AppError(401, "INVALID_TOKEN", "The exam session is unavailable");
        }
      }
      socket.data.principal = {
        id: user._id.toString(),
        role: user.role,
        ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
      } satisfies SocketPrincipal;
    })().then(() => next()).catch((error: unknown) => {
      next(error instanceof Error ? error : new Error("Authentication failed"));
    });
  });

  const signalLimiter = new SocketRateLimiter({ maxEvents: 20, windowMs: 10_000 });
  io.on("connection", (socket) => {
    const principal = principalFor(socket);
    if (!principal) {
      socket.disconnect(true);
      return;
    }

    socket.on("session:join", (raw: unknown, ack?: (result: { ok: boolean; error?: string }) => void) => {
      void (async () => {
        const parsed = validateSessionJoinPayload(raw);
        if (!parsed.ok) throw new AppError(400, "VALIDATION_ERROR", parsed.error);
        const sessionToken = verifyToken(parsed.data.token);
        if (
          principal.role !== "CANDIDATE" ||
          principal.id !== sessionToken.id ||
          principal.sessionId !== parsed.data.sessionId ||
          sessionToken.sessionId !== parsed.data.sessionId
        ) {
          throw new AppError(403, "FORBIDDEN", "Cannot join another candidate session");
        }
        const session = await Session.findById(parsed.data.sessionId).select("examId status focused flagCount maxSeverity").lean();
        if (!session || session.status === "ENDED") throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
        await socket.join(roomForSession(parsed.data.sessionId));
        await recordHeartbeat(presenceDependencies, {
          sessionId: parsed.data.sessionId,
          examId: session.examId.toString(),
          focused: true,
          seed: {
            status: session.status,
            focused: session.focused,
            flagCount: session.flagCount,
            maxSeverity: session.maxSeverity,
          },
        });
        ack?.({ ok: true });
      })().catch((error: unknown) => {
        ack?.({ ok: false, error: error instanceof AppError ? error.message : "Could not join session" });
      });
    });

    socket.on("proctor:join", (raw: unknown) => {
      void (async () => {
        const parsed = validateProctorJoinPayload(raw);
        if (!parsed.ok) throw new AppError(400, "VALIDATION_ERROR", parsed.error);
        if (principal.role !== "PROCTOR" && principal.role !== "ADMIN") {
          throw new AppError(403, "FORBIDDEN", "Proctor access is required");
        }
        if (!(await canProctorExam(principal, parsed.data.examId))) {
          throw new AppError(403, "FORBIDDEN", "This exam is not assigned to you");
        }
        await socket.join(roomForExam(parsed.data.examId));
        await trackActiveExam(redisLike, parsed.data.examId);
        socket.emit("exam:summary", await getExamSummary(redisLike, parsed.data.examId));
      })().catch((error: unknown) => {
        socket.emit("authorization:error", {
          message: error instanceof AppError ? error.message : "Could not join exam",
        });
      });
    });

    socket.on("signals:batch", (raw: unknown, ack?: (result: { ok: boolean; raisedCount?: number; error?: string }) => void) => {
      void (async () => {
        if (!signalLimiter.allow(socket.id)) throw new AppError(429, "RATE_LIMITED", "Too many signal batches");
        const parsed = validateSignalsBatchPayload(raw);
        if (!parsed.ok) throw new AppError(400, "VALIDATION_ERROR", parsed.error);
        if (
          principal.role !== "CANDIDATE" ||
          !principal.sessionId ||
          principal.sessionId !== parsed.data.sessionId
        ) {
          throw new AppError(403, "FORBIDDEN", "Cannot submit signals for another candidate session");
        }
        const result = await ingestor.ingest({
          sessionId: parsed.data.sessionId!,
          candidateId: principal.id,
          signals: parsed.data.signals,
        });
        if (!result.ok) throw new AppError(403, result.code, result.message);
        ack?.({ ok: true, raisedCount: result.raisedCount });
      })().catch((error: unknown) => {
        ack?.({
          ok: false,
          error: error instanceof AppError ? error.message : "Could not process signal batch",
        });
      });
    });

    socket.on("heartbeat", (raw: unknown) => {
      void (async () => {
        const parsed = validateHeartbeatPayload(raw);
        if (!parsed.ok) throw new AppError(400, "VALIDATION_ERROR", parsed.error);
        if (principal.role !== "CANDIDATE" || principal.sessionId !== parsed.data.sessionId) {
          throw new AppError(403, "FORBIDDEN", "Cannot update another candidate session");
        }
        const session = await Session.findById(parsed.data.sessionId).select("examId status focused flagCount maxSeverity").lean();
        if (!session) throw new AppError(404, "SESSION_NOT_FOUND", "Session not found");
        await recordHeartbeat(presenceDependencies, {
          sessionId: parsed.data.sessionId,
          examId: session.examId.toString(),
          focused: parsed.data.focused,
          seed: {
            status: session.status,
            focused: session.focused,
            flagCount: session.flagCount,
            maxSeverity: session.maxSeverity,
          },
        });
      })().catch((error: unknown) => {
        socket.emit("session:error", { message: error instanceof AppError ? error.message : "Heartbeat failed" });
      });
    });

    socket.on("disconnect", () => {
      signalLimiter.clear(socket.id);
    });
  });

  const presenceTimer = setInterval(() => {
    void sweepStaleSessions(presenceDependencies).catch((error: unknown) => {
      console.error("Presence sweep failed", error instanceof Error ? error.message : "unknown error");
    });
  }, 5_000);
  presenceTimer.unref();

  const summaryTimer = setInterval(() => {
    void (async () => {
      const examIds = await getTrackedActiveExams(redisLike);
      const activeExams = examIds.length > 0
        ? examIds
        : (await Exam.find({ endAt: { $gte: new Date() } }).select("_id").lean()).map((exam) => exam._id.toString());
      await Promise.all(activeExams.map(async (examId) => {
        if (!(await claimSummaryBroadcastLease(redisLike, examId))) return;
        const summary = await getExamSummary(redisLike, examId);
        io.to(roomForExam(examId)).emit("exam:summary", summary);
      }));
    })().catch((error: unknown) => {
      console.error("Exam summary broadcast failed", error instanceof Error ? error.message : "unknown error");
    });
  }, 3_000);
  summaryTimer.unref();

  io.on("close", () => {
    clearInterval(presenceTimer);
    clearInterval(summaryTimer);
    void queue.stop();
    pubClient.disconnect();
    subClient.disconnect();
  });
}
