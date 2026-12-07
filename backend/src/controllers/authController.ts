import bcrypt from "bcryptjs";
import crypto from "crypto";
import type { Request, Response } from "express";
import { getDb, normalizePatientIdForQuery, runInTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import {
  clearSessionCookie,
  createAuthToken,
  setSessionCookie,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import type { UserRole } from "../models/types.js";
import { resolveEffectiveRole } from "../utils/roleUtils.js";

function hashResetCode(code: string): string {
  return crypto.createHash("sha256").update(code.trim()).digest("hex");
}

function getOnboardingCompleted(userId: string, role: UserRole): boolean {
  if (role !== "patient") return true;
  const db = getDb();
  const normalizedId = normalizePatientIdForQuery(userId);

  const prof = db
    .prepare(
      "SELECT onboarding_completed FROM patient_profiles WHERE patient_id = ? OR patient_id = ? LIMIT 1"
    )
    .get(userId, normalizedId) as { onboarding_completed?: number } | undefined;

  if (prof !== undefined) {
    return Boolean(prof.onboarding_completed);
  }

  const cond = db
    .prepare(
      "SELECT 1 AS ok FROM patient_conditions WHERE patient_id = ? OR patient_id = ? LIMIT 1"
    )
    .get(userId, normalizedId);

  return Boolean(cond);
}

export async function signup(req: Request, res: Response) {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        message: "Name, email and password are required",
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        message: "Password must be at least 6 characters",
      });
    }

    const cleanName = String(name).trim();
    const cleanEmail = String(email).trim().toLowerCase();
    const db = getDb();

    const existing = db
      .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .get(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();

    runInTransaction((txDb) => {
      txDb
        .prepare(
          "INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'patient', ?)"
        )
        .run(userId, cleanName, cleanEmail, passwordHash, now);

      txDb
        .prepare(
          `INSERT INTO patient_profiles (
            patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, updated_at
          ) VALUES (?, 0, 0, '{}', ?)
          ON CONFLICT (patient_id) DO NOTHING`
        )
        .run(userId, now);
    });

    const token = createAuthToken({
      id: userId,
      name: cleanName,
      email: cleanEmail,
      role: "patient",
    });
    setSessionCookie(req, res, token);

    return res.status(201).json({
      message: "Patient account created successfully",
      user: {
        id: userId,
        name: cleanName,
        email: cleanEmail,
        role: "patient",
        created_at: now,
      },
      onboardingCompleted: false,
      token,
    });
  } catch (error) {
    console.error("Signup error:", error);
    return res.status(500).json({ message: "Server error during signup" });
  }
}

export async function login(req: Request, res: Response) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required",
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const db = getDb();
    const user = db
      .prepare(
        "SELECT id, name, email, password_hash, role FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1"
      )
      .get(cleanEmail) as
      | { id: string; name: string; email: string; password_hash: string; role: string }
      | undefined;

    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isBcrypt =
      typeof user.password_hash === "string" && user.password_hash.startsWith("$2");
    const match = isBcrypt ? await bcrypt.compare(String(password), user.password_hash) : false;

    if (!match) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const role = resolveEffectiveRole(user.role);
    const onboardingCompleted = getOnboardingCompleted(user.id, role);
    const sessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role,
    };
    const token = createAuthToken(sessionUser);
    setSessionCookie(req, res, token);

    return res.json({
      message: "Login successful",
      user: sessionUser,
      onboardingCompleted,
      token,
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Server error during login" });
  }
}

export async function getMe(req: AuthenticatedRequest, res: Response) {
  if (!req.authUser) {
    return res.status(401).json({ message: "Not authenticated" });
  }

  const onboardingCompleted = getOnboardingCompleted(req.authUser.id, req.authUser.role);

  return res.json({
    user: {
      id: req.authUser.id,
      name: req.authUser.name,
      email: req.authUser.email,
      role: req.authUser.role,
    },
    onboardingCompleted,
  });
}

export function logout(req: Request, res: Response) {
  clearSessionCookie(req, res);
  return res.json({ message: "Signed out successfully" });
}

export async function requestPasswordReset(req: Request, res: Response) {
  try {
    const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ message: "Email address is required" });
    }

    const db = getDb();
    const user = db
      .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .get(cleanEmail);
    if (!user) {
      return res.status(404).json({ message: "No account found with that email address" });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = hashResetCode(code);
    const expiresAt = Date.now() + 15 * 60 * 1000;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO password_resets (email, code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (email) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         created_at = excluded.created_at`
    ).run(cleanEmail, codeHash, expiresAt, now);

    const response: Record<string, any> = {
      message: "Verification code issued. Enter the 6-digit code to set a new password.",
    };
    if (env.nodeEnv !== "production") {
      // Exposed only in non-production preview since no external SMTP relay is configured
      response.devResetCode = code;
    }
    return res.json(response);
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ message: "Unable to initiate password reset" });
  }
}

export async function resetPassword(req: Request, res: Response) {
  try {
    const { email, resetCode, newPassword } = req.body;
    const cleanEmail = String(email || "").trim().toLowerCase();

    if (!cleanEmail || !resetCode || !newPassword) {
      return res.status(400).json({
        message: "Email, verification code, and new password are required",
      });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters" });
    }

    const db = getDb();
    const entry = db
      .prepare("SELECT email, code_hash, expires_at FROM password_resets WHERE email = ? LIMIT 1")
      .get(cleanEmail) as { email: string; code_hash: string; expires_at: number } | undefined;

    if (!entry || Date.now() > entry.expires_at) {
      if (entry) {
        db.prepare("DELETE FROM password_resets WHERE email = ?").run(cleanEmail);
      }
      return res.status(400).json({ message: "Verification code is invalid or has expired" });
    }

    const supplied = Buffer.from(hashResetCode(String(resetCode)));
    const expected = Buffer.from(entry.code_hash);
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
      return res.status(403).json({ message: "Invalid verification code" });
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);

    const updated = runInTransaction((txDb) => {
      txDb.prepare("DELETE FROM password_resets WHERE email = ?").run(cleanEmail);
      return txDb
        .prepare("UPDATE users SET password_hash = ? WHERE LOWER(email) = LOWER(?)")
        .run(passwordHash, cleanEmail);
    });

    if (updated.changes === 0) {
      return res.status(404).json({ message: "No account found with that email address" });
    }

    return res.json({ message: "Password updated successfully. You can now sign in." });
  } catch (error) {
    console.error("Password reset error:", error);
    return res.status(500).json({ message: "Unable to reset password" });
  }
}

export async function listDoctors(_req: Request, res: Response) {
  try {
    const db = getDb();
    const doctors = db
      .prepare("SELECT id, name, email FROM users WHERE role = 'doctor' ORDER BY name ASC")
      .all();
    return res.json(doctors);
  } catch (error) {
    console.error("Error fetching doctors:", error);
    return res.status(500).json({ message: "Failed to fetch doctors" });
  }
}
