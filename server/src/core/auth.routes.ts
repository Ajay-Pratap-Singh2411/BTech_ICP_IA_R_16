import bcrypt from "bcrypt";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env";
import { User } from "../models/user.model";
import { requireAuth } from "../middlewares/auth";
import { AppError } from "../shared/errors";
import { signToken } from "../shared/auth-token";
import { asyncRoute } from "../shared/async-route";
import { ok } from "../shared/response";

export const authRoutes = Router();

const credentialsSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(6).max(128),
});

const registrationSchema = credentialsSchema.extend({
  name: z.string().trim().min(2).max(80),
  role: z.enum(["CANDIDATE", "PROCTOR", "ADMIN"]).default("CANDIDATE"),
}).strict();

const loginSchema = credentialsSchema.extend({
  role: z.enum(["CANDIDATE", "PROCTOR", "ADMIN"]),
}).strict();

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

function publicUser(user: {
  _id: { toString(): string };
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  approvalStatus: string;
}) {
  return {
    _id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    approvalStatus: user.approvalStatus,
  };
}

function setAuthCookie(res: Parameters<typeof ok>[0], token: string): void {
  res.cookie("accessToken", token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  });
}

authRoutes.post(
  "/register",
  authRateLimit,
  asyncRoute(async (req, res) => {
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    }

    const email = parsed.data.email.toLowerCase();
    if (await User.exists({ email })) {
      throw new AppError(409, "EMAIL_IN_USE", "An account with this email already exists");
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const approvalRequired = parsed.data.role !== "CANDIDATE";
    const user = await User.create({
      name: parsed.data.name,
      email,
      passwordHash,
      role: parsed.data.role,
      isActive: !approvalRequired,
      approvalStatus: approvalRequired ? "PENDING" : "NOT_REQUIRED",
    });
    if (approvalRequired) {
      ok(res, { user: publicUser(user), approvalRequired: true }, 201);
      return;
    }

    const accessToken = signToken({ id: user.id, role: user.role });
    setAuthCookie(res, accessToken);
    ok(res, { user: publicUser(user), accessToken, approvalRequired: false }, 201);
  }),
);

authRoutes.post(
  "/login",
  authRateLimit,
  asyncRoute(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.flatten());
    }

    const user = await User.findOne({ email: parsed.data.email.toLowerCase() }).select("+passwordHash");
    const passwordMatches = user ? await bcrypt.compare(parsed.data.password, user.passwordHash) : false;
    if (!user || !user.isActive || !passwordMatches || user.role !== parsed.data.role) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Email, password, or selected role is incorrect");
    }

    const accessToken = signToken({ id: user.id, role: user.role });
    setAuthCookie(res, accessToken);
    ok(res, { user: publicUser(user), accessToken });
  }),
);

authRoutes.post("/logout", requireAuth, (_req, res) => {
  res.clearCookie("accessToken", {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  });
  ok(res, { loggedOut: true });
});

authRoutes.get(
  "/me",
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = await User.findById(req.user!.id).select("_id name email role isActive").lean();
    if (!user || !user.isActive) {
      throw new AppError(401, "UNAUTHENTICATED", "This account is unavailable");
    }
    ok(res, publicUser(user));
  }),
);
