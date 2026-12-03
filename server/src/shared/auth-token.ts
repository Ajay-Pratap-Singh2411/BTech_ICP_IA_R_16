import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";
import type { UserRole } from "./types";
import { AppError } from "./errors";

export interface AccessTokenPayload extends JwtPayload {
  id: string;
  role: UserRole;
  sessionId?: string;
}

export function verifyToken(token: string): AccessTokenPayload {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    if (
      typeof payload === "string" ||
      typeof payload.id !== "string" ||
      !["CANDIDATE", "PROCTOR", "ADMIN"].includes(String(payload.role))
    ) {
      throw new AppError(401, "INVALID_TOKEN", "Invalid authentication token");
    }

    return payload as AccessTokenPayload;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(401, "INVALID_TOKEN", "Invalid authentication token");
  }
}

export function signToken(
  payload: Omit<AccessTokenPayload, "iat" | "exp">,
  expiresIn: string = env.JWT_EXPIRES_IN,
): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn } as SignOptions);
}
