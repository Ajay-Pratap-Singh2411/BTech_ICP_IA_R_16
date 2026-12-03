import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { AppError } from "../shared/errors";

const stateChangingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function enforceOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.header("origin");
  const hasCookieAuth = Boolean(req.cookies?.accessToken);

  if (stateChangingMethods.has(req.method) && hasCookieAuth && origin !== env.CLIENT_ORIGIN) {
    next(new AppError(403, "ORIGIN_NOT_ALLOWED", "Request origin is not allowed"));
    return;
  }
  next();
}
