import bcrypt from "bcryptjs";
import crypto from "crypto";
import type { Request, Response } from "express";
import { getDb, normalizePatientIdForQuery, runInTransaction } from "../config/db.js";
import { getAdminEmail, getAdminPassword } from "../config/env.js";
import {
  clearSessionCookie,
  createAuthToken,
  setSessionCookie,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import type { UserRole } from "../models/types.js";
import { resolveEffectiveRole } from "../utils/roleUtils.js";

const BCRYPT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= 254 && EMAIL_REGEX.test(email);
}

function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length === 0) {
    return "Password is required";
  }
  if (password.length < 8) {
    return "Password must be at least 8 characters";
  }
  if (password.length > 128) {
    return "Password must be 128 characters or fewer";
  }
  return null;
}

function timingSafeSecretEqual(supplied: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(supplied, "utf8").digest();
  const b = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

function isUniqueConstraintError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code || "";
  return code.startsWith("SQLITE_CONSTRAINT_UNIQUE") || code === "SQLITE_CONSTRAINT";
}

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
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { name, email, password, role } = body;

    if (role !== undefined && role !== null && String(role).trim() !== "") {
      if (typeof role !== "string" || role.trim().toLowerCase() !== "patient") {
        return res.status(403).json({
          message:
            "Self-registration is restricted to patient accounts. Role cannot be selected or modified.",
        });
      }
    }

    if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({
        message: "Name, email, and password are required",
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({
        message: "Full name must be between 2 and 120 characters",
      });
    }

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({
        message: "Please enter a valid email address",
      });
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .get(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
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
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({ message: "Email already registered" });
    }
    console.error("Signup error:", error);
    return res.status(500).json({ message: "Server error during signup" });
  }
}

export async function doctorSignup(req: Request, res: Response) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { name, email, password, role, specialty, licenseNumber } = body;

    if (role !== undefined && role !== null && String(role).trim() !== "") {
      if (typeof role !== "string" || role.trim().toLowerCase() !== "doctor") {
        return res.status(403).json({
          message:
            "Doctor registration creates a doctor account only. Role cannot be modified.",
        });
      }
    }

    if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({
        message: "Name, email, and password are required",
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanSpecialty = typeof specialty === "string" ? specialty.trim() : "";
    const cleanLicense = typeof licenseNumber === "string" ? licenseNumber.trim() : "";

    if (cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({
        message: "Full name must be between 2 and 120 characters",
      });
    }

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({
        message: "Please enter a valid email address",
      });
    }

    if (cleanSpecialty.length > 100) {
      return res.status(400).json({
        message: "Specialty must be 100 characters or fewer",
      });
    }

    if (cleanLicense.length > 64) {
      return res.status(400).json({
        message: "Medical license number must be 64 characters or fewer",
      });
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .get(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: "Email already registered" });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();

    runInTransaction((txDb) => {
      txDb
        .prepare(
          "INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'doctor', ?)"
        )
        .run(userId, cleanName, cleanEmail, passwordHash, now);

      txDb
        .prepare(
          `INSERT INTO doctor_profiles (doctor_id, specialty, license_number, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT (doctor_id) DO UPDATE SET
             specialty = excluded.specialty,
             license_number = excluded.license_number,
             updated_at = excluded.updated_at`
        )
        .run(userId, cleanSpecialty || null, cleanLicense || null, now);
    });

    const token = createAuthToken({
      id: userId,
      name: cleanName,
      email: cleanEmail,
      role: "doctor",
    });
    setSessionCookie(req, res, token);

    return res.status(201).json({
      message: "Doctor account created successfully",
      user: {
        id: userId,
        name: cleanName,
        email: cleanEmail,
        role: "doctor",
        specialty: cleanSpecialty || null,
        license_number: cleanLicense || null,
        created_at: now,
      },
      onboardingCompleted: true,
      token,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({ message: "Email already registered" });
    }
    console.error("Doctor signup error:", error);
    return res.status(500).json({ message: "Server error during doctor registration" });
  }
}

export async function login(req: Request, res: Response) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { email, password, expectedRole } = body;

    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({
        message: "Email and password are required",
      });
    }

    const normalizedExpected =
      typeof expectedRole === "string" ? expectedRole.trim().toLowerCase() : "";
    if (
      normalizedExpected &&
      normalizedExpected !== "patient" &&
      normalizedExpected !== "doctor" &&
      normalizedExpected !== "admin"
    ) {
      return res.status(400).json({ message: "Invalid portal role specified" });
    }

    const cleanEmail = email.trim().toLowerCase();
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

    const role = resolveEffectiveRole(user.role);
    const configuredAdminPassword = getAdminPassword();
    let match = false;

    if (role === "admin" && configuredAdminPassword.length > 0) {
      match = timingSafeSecretEqual(password, configuredAdminPassword);
    } else {
      const isBcrypt =
        typeof user.password_hash === "string" && user.password_hash.startsWith("$2");
      match = isBcrypt ? await bcrypt.compare(password, user.password_hash) : false;
    }

    if (!match) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    if (normalizedExpected && role !== normalizedExpected) {
      const roleDisplay =
        role === "admin" ? "Administrator" : role === "doctor" ? "Doctor" : "Patient";
      return res.status(403).json({
        message: `This account is registered as ${role === "admin" ? "an" : "a"} ${roleDisplay}. Please sign in through the ${roleDisplay} portal.`,
        actualRole: role,
      });
    }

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

export async function getAdminSetupStatus(_req: Request, res: Response) {
  try {
    const envConfigured = getAdminPassword().length > 0;
    const db = getDb();
    const admin = db
      .prepare("SELECT id, password_hash FROM users WHERE role = 'admin' LIMIT 1")
      .get() as { id: string; password_hash: string } | undefined;

    const hasConfiguredHash = Boolean(
      admin && typeof admin.password_hash === "string" && admin.password_hash.startsWith("$2")
    );
    const setupRequired = !envConfigured && !hasConfiguredHash;

    return res.json({
      setupRequired,
      envConfigured,
      defaultEmail: setupRequired ? getAdminEmail() || "" : "",
    });
  } catch (error) {
    console.error("Admin setup status error:", error);
    return res.status(500).json({ message: "Unable to check administrator setup status" });
  }
}

export async function setupInitialAdmin(req: Request, res: Response) {
  try {
    if (getAdminPassword().length > 0) {
      return res.status(403).json({
        message: "Administrator credentials are managed via environment configuration.",
      });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { name, email, password } = body;

    if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({
        message: "Name, email, and password are required",
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({ message: "Full name must be between 2 and 120 characters" });
    }
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const now = new Date().toISOString();

    const outcome = runInTransaction((txDb) => {
      const existingAdmin = txDb
        .prepare("SELECT id, password_hash FROM users WHERE role = 'admin' LIMIT 1")
        .get() as { id: string; password_hash: string } | undefined;

      if (
        existingAdmin &&
        typeof existingAdmin.password_hash === "string" &&
        existingAdmin.password_hash.startsWith("$2")
      ) {
        return { status: "already_configured" as const };
      }

      const collision = txDb
        .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
        .get(cleanEmail) as { id: string } | undefined;

      if (collision && (!existingAdmin || collision.id !== existingAdmin.id)) {
        return { status: "email_taken" as const };
      }

      if (existingAdmin) {
        txDb
          .prepare("UPDATE users SET name = ?, email = ?, password_hash = ? WHERE id = ?")
          .run(cleanName, cleanEmail, passwordHash, existingAdmin.id);
        return { status: "ok" as const, id: existingAdmin.id };
      }

      const adminId = crypto.randomUUID();
      txDb
        .prepare(
          "INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'admin', ?)"
        )
        .run(adminId, cleanName, cleanEmail, passwordHash, now);
      return { status: "ok" as const, id: adminId };
    });

    if (outcome.status === "already_configured") {
      return res.status(409).json({
        message: "Administrator account is already configured. Please sign in.",
      });
    }
    if (outcome.status === "email_taken") {
      return res.status(409).json({ message: "Email is already registered to another account" });
    }

    const sessionUser = {
      id: outcome.id,
      name: cleanName,
      email: cleanEmail,
      role: "admin" as const,
    };
    const token = createAuthToken(sessionUser);
    setSessionCookie(req, res, token);

    return res.status(201).json({
      message: "Administrator account configured successfully",
      user: sessionUser,
      onboardingCompleted: true,
      token,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({
        message: "Administrator account is already configured or email is already in use.",
      });
    }
    console.error("Initial admin setup error:", error);
    return res.status(500).json({ message: "Unable to complete administrator setup" });
  }
}

export async function changePassword(req: AuthenticatedRequest, res: Response) {
  try {
    if (!req.authUser) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { currentPassword, newPassword } = body;

    if (typeof currentPassword !== "string" || !currentPassword) {
      return res.status(400).json({ message: "Current password is required" });
    }

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    if (req.authUser.role === "admin" && getAdminPassword().length > 0) {
      return res.status(409).json({
        message:
          "Administrator password is managed by the ADMIN_PASSWORD environment variable. Update it there and restart the server.",
      });
    }

    const db = getDb();
    const user = db
      .prepare("SELECT id, email, password_hash FROM users WHERE id = ? LIMIT 1")
      .get(req.authUser.id) as { id: string; email: string; password_hash: string } | undefined;

    if (!user) {
      return res.status(401).json({ message: "Account not found" });
    }

    const isBcrypt =
      typeof user.password_hash === "string" && user.password_hash.startsWith("$2");
    const valid = isBcrypt ? await bcrypt.compare(currentPassword, user.password_hash) : false;
    if (!valid) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }

    const nextHash = await bcrypt.hash(newPassword as string, BCRYPT_ROUNDS);
    runInTransaction((txDb) => {
      txDb.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(nextHash, user.id);
      txDb.prepare("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?)").run(user.email);
    });

    return res.json({ message: "Password updated successfully." });
  } catch (error) {
    console.error("Change password error:", error);
    return res.status(500).json({ message: "Unable to update password" });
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
    const rawEmail = req.body?.email;
    const cleanEmail = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }

    const db = getDb();
    const user = db
      .prepare("SELECT id, role FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .get(cleanEmail) as { id: string; role: string } | undefined;

    // Never issue self-service reset codes for administrator accounts, and never expose codes in HTTP responses.
    if (user && resolveEffectiveRole(user.role) !== "admin") {
      const code = String(crypto.randomInt(100000, 1000000));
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
    }

    return res.json({
      message:
        "If an eligible account matches that email and email delivery is configured, a verification code has been issued. Otherwise, contact an administrator to reset your password.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ message: "Unable to initiate password reset" });
  }
}

export async function resetPassword(req: Request, res: Response) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { email, resetCode, newPassword } = body;

    if (
      typeof email !== "string" ||
      typeof resetCode !== "string" ||
      typeof newPassword !== "string"
    ) {
      return res.status(400).json({
        message: "Email, verification code, and new password are required",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail) || !resetCode.trim()) {
      return res.status(400).json({
        message: "Email, verification code, and new password are required",
      });
    }

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    const db = getDb();
    const user = db
      .prepare("SELECT id, role FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .get(cleanEmail) as { id: string; role: string } | undefined;

    if (!user || resolveEffectiveRole(user.role) === "admin") {
      return res.status(400).json({ message: "Verification code is invalid or has expired" });
    }

    const entry = db
      .prepare("SELECT email, code_hash, expires_at FROM password_resets WHERE email = ? LIMIT 1")
      .get(cleanEmail) as { email: string; code_hash: string; expires_at: number } | undefined;

    if (!entry || Date.now() > entry.expires_at) {
      if (entry) {
        db.prepare("DELETE FROM password_resets WHERE email = ?").run(cleanEmail);
      }
      return res.status(400).json({ message: "Verification code is invalid or has expired" });
    }

    const supplied = Buffer.from(hashResetCode(resetCode));
    const expected = Buffer.from(entry.code_hash);
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
      // Invalidate the code on mismatch to prevent brute-force guessing
      db.prepare("DELETE FROM password_resets WHERE email = ?").run(cleanEmail);
      return res.status(400).json({ message: "Verification code is invalid or has expired" });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

    runInTransaction((txDb) => {
      txDb.prepare("DELETE FROM password_resets WHERE email = ?").run(cleanEmail);
      txDb.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, user.id);
    });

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
      .prepare(
        `SELECT u.id, u.name, u.email, dp.specialty
         FROM users u
         LEFT JOIN doctor_profiles dp ON dp.doctor_id = u.id
         WHERE u.role = 'doctor'
         ORDER BY u.name ASC`
      )
      .all();
    return res.json(doctors);
  } catch (error) {
    console.error("Error fetching doctors:", error);
    return res.status(500).json({ message: "Failed to fetch doctors" });
  }
}
