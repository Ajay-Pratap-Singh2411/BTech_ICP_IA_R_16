import type { NextFunction, Request, Response } from "express";
import { User } from "../models/user.model";
import { AppError } from "../shared/errors";
import { verifyToken } from "../shared/auth-token";
import type { UserRole } from "../shared/types";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; role: UserRole };
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const authorization = req.header("authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = bearer ?? req.cookies?.accessToken;

  if (!token) {
    next(new AppError(401, "UNAUTHENTICATED", "Authentication is required"));
    return;
  }

  try {
    const payload = verifyToken(token);
    if (payload.sessionId) {
      throw new AppError(401, "INVALID_TOKEN", "Session tokens cannot be used for API requests");
    }
    const user = await User.findById(payload.id).select("_id role isActive").lean();
    if (!user || !user.isActive || user.role !== payload.role) {
      throw new AppError(401, "UNAUTHENTICATED", "This account is unavailable");
    }
    req.user = { id: user._id.toString(), role: user.role };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "UNAUTHENTICATED", "Authentication is required"));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError(403, "FORBIDDEN", "You do not have permission to perform this action"));
      return;
    }
    next();
  };
}
