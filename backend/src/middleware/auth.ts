import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { NextFunction, Request, Response } from "express";
import { LEGACY_ID_MAP, toValidUuid } from "../config/db.js";
import type { UserRole } from "../models/types.js";

const SESSION_COOKIE_NAME = "fhir_session";
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24;
const SECRET_FILE = path.resolve(process.cwd(), ".auth_secret");

function loadOrCreateDevSecret(): string {
  if (process.env.AUTH_SECRET) {
    return process.env.AUTH_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString("hex");
  }
}

const RUNTIME_SECRET = loadOrCreateDevSecret();

export interface AuthSessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthSessionUser;
  authViaCookieOnly?: boolean;
}

function getSigningSecret(): string {
  return process.env.AUTH_SECRET || RUNTIME_SECRET;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64").toString("utf8");
}

export function createAuthToken(user: {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}): string {
  const payload: AuthSessionUser = {
    id: String(user.id),
    email: user.email,
    name: user.name,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${base64UrlEncode(sig)}`;
}

export function verifyAuthToken(token: string): AuthSessionUser | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encodedPayload, encodedSig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", getSigningSecret()).update(encodedPayload).digest()
    );
    const sigBuf = Buffer.from(encodedSig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as AuthSessionUser;
    if (
      !payload.id ||
      (payload.role !== "patient" && payload.role !== "doctor" && payload.role !== "admin") ||
      !payload.exp ||
      Date.now() > payload.exp
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  cookieHeader.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  });
  return map;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers["x-forwarded-proto"];
  return req.secure || (typeof proto === "string" && proto.includes("https"));
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
  ];
  if (https) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, "Path=/", "HttpOnly", "Max-Age=0"];
  if (https) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function attachRequestRole(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const verified = verifyAuthToken(token);
    if (verified) {
      req.authUser = verified;
      req.authViaCookieOnly = false;
      next();
      return;
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const verified = verifyAuthToken(cookieToken);
    if (verified) {
      req.authUser = verified;
      req.authViaCookieOnly = true;
    }
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ message: "Authentication required. Please sign in." });
    return;
  }

  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase());
  if (isMutation && req.authViaCookieOnly) {
    const customHeader = req.headers["x-requested-with"];
    const origin = req.headers.origin || "";
    const host = req.headers.host || "";
    const sameOrigin = origin && host && origin.includes(host);
    if (!customHeader && !sameOrigin) {
      res.status(403).json({ message: "CSRF verification failed" });
      return;
    }
  }

  next();
}

export function requireRoles(allowed: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }
    if (!allowed.includes(req.authUser.role)) {
      res.status(403).json({ message: "Access denied for current role" });
      return;
    }
    next();
  };
}

export function idsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const normA = toValidUuid(a) || LEGACY_ID_MAP[a] || a;
  const normB = toValidUuid(b) || LEGACY_ID_MAP[b] || b;
  return normA === normB;
}

export function requirePatientAccess(
  source: "params" | "query" | "body" | "auto" = "auto",
  field = "patientId"
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    if (req.authUser.role !== "patient") {
      next();
      return;
    }

    let targetId: unknown;
    if (source === "params") {
      targetId = req.params[field];
    } else if (source === "query") {
      targetId = req.query[field];
    } else if (source === "body") {
      targetId = req.body?.[field];
    } else {
      targetId = req.params[field] ?? req.query[field] ?? req.body?.[field];
    }

    if (targetId && typeof targetId === "string" && !idsMatch(req.authUser.id, targetId)) {
      res.status(403).json({ message: "Access denied: cannot access another patient's records" });
      return;
    }

    next();
  };
}
