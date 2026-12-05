import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../models/types.js";

export function attachRequestRole(req: Request, _res: Response, next: NextFunction): void {
  const headerRole = (req.headers["x-user-role"] as string | undefined) || "";
  if (headerRole) {
    (req as Request & { userRole?: string }).userRole = headerRole.toLowerCase().trim();
  }
  next();
}

export function requireRoles(allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const headerRole = ((req.headers["x-user-role"] as string | undefined) || "").toLowerCase().trim();
    if (!headerRole) {
      // Preserve backward compatibility for existing UI requests that don't send custom headers
      next();
      return;
    }
    if (!allowed.includes(headerRole as UserRole)) {
      res.status(403).json({ message: "Access denied for current role" });
      return;
    }
    next();
  };
}
