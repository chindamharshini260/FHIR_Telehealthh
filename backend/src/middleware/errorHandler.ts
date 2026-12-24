import type { NextFunction, Request, Response } from "express";
import { DatabaseNotConfiguredError } from "../config/db.js";
import { StorageNotConfiguredError } from "../utils/supabaseStorage.js";

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof DatabaseNotConfiguredError || err instanceof StorageNotConfiguredError) {
    res.status(503).json({
      message: err.message,
      code: err.name,
    });
    return;
  }
  console.error("Unhandled backend error:", err);
  res.status(500).json({
    message: "Internal server error",
    details: process.env.NODE_ENV === "development" ? err.message : undefined,
  });
}
