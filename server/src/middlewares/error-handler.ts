import type { ErrorRequestHandler } from "express";
import { AppError } from "../shared/errors";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (!(error instanceof AppError) || error.status >= 500) {
    console.error("[api] Request failed:", error);
  }

  if (error instanceof AppError) {
    res.status(error.status).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    });
    return;
  }

  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status: unknown }).status)
      : 500;
  const safeStatus = status >= 400 && status < 600 ? status : 500;

  res.status(safeStatus).json({
    success: false,
    error: {
      code: safeStatus === 413 ? "PAYLOAD_TOO_LARGE" : "INTERNAL_SERVER_ERROR",
      message: safeStatus === 413 ? "Request body is too large" : "An unexpected error occurred",
    },
  });
};
