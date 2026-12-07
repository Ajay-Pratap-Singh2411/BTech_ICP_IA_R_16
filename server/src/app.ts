import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { env } from "./config/env";
import { redis } from "./config/redis";
import { adminRoutes } from "./core/admin.routes";
import { authRoutes } from "./core/auth.routes";
import { examRoutes } from "./core/exams.routes";
import { userRoutes } from "./core/users.routes";
import { sessionRoutes } from "./core/sessions.routes";
import { errorHandler } from "./middlewares/error-handler";
import { enforceOrigin } from "./middlewares/origin";
import { reportRoutes } from "./reports/report.routes";
import { reviewRoutes } from "./review/review.routes";
import { signalRoutes } from "./realtime/signals.routes";

export const app = express();
const healthRoute = require("./health");

app.use("/health", healthRoute);
app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(enforceOrigin);

app.get("/health", (_req, res) => {
  const mongodb = mongoose.connection.readyState === 1 ? "connected" : "disconnected";
  const redisStatus = redis.status === "ready" ? "connected" : "disconnected";

  if (mongodb !== "connected" || redisStatus !== "connected") {
    res.status(503).json({
      success: false,
      error: {
        code: "DEPENDENCY_UNAVAILABLE",
        message: "One or more service dependencies are unavailable",
        details: { mongodb, redis: redisStatus },
      },
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: {
      status: "ok",
      mongodb,
      redis: redisStatus,
      timestamp: new Date().toISOString(),
    },
  });
});

const api = express.Router();
api.use("/auth", authRoutes);
api.use("/users", userRoutes);
api.use("/exams", examRoutes);
api.use("/sessions", sessionRoutes);
api.use("/admin", adminRoutes);
api.use(signalRoutes);
api.use(reviewRoutes);
api.use(reportRoutes);
app.use("/api/v1", api);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "Route not found" },
  });
});
app.use(errorHandler);
