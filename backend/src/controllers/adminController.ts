import bcrypt from "bcryptjs";
import crypto from "crypto";
import type { Request, Response } from "express";
import { getDb, normalizePatientIdForQuery, runInTransaction } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import type { NotificationItem } from "../models/types.js";
import { resolveEffectiveRole } from "../utils/roleUtils.js";

const BCRYPT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isUniqueConstraintError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code || "";
  return code.startsWith("SQLITE_CONSTRAINT_UNIQUE") || code === "SQLITE_CONSTRAINT";
}

export function getHealth(_req: Request, res: Response) {
  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    return res.json({
      status: "ok",
      database: "sqlite",
      message: "FHIR Telehealth Backend is running",
    });
  } catch (error) {
    console.error("Health check DB error:", error);
    return res.status(500).json({
      status: "error",
      database: "sqlite",
      message: "SQLite database check failed",
    });
  }
}

export async function testDb(_req: Request, res: Response) {
  try {
    const db = getDb();
    const row = db.prepare("SELECT datetime('now') AS now").get() as { now: string };
    return res.json({
      message: "SQLite connected successfully",
      time: row.now,
    });
  } catch (error) {
    console.error("DB test error:", error);
    return res.status(500).json({ message: "SQLite database query failed" });
  }
}

export async function getAdminUsers(_req: AuthenticatedRequest, res: Response) {
  try {
    const db = getDb();
    const rows = db
      .prepare("SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC")
      .all();
    return res.json(rows);
  } catch (error) {
    console.error("Admin users error:", error);
    return res.status(500).json({ message: "Failed to fetch users" });
  }
}

export async function createAdminUser(req: AuthenticatedRequest, res: Response) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { name, email, password, role } = body;

    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof role !== "string"
    ) {
      return res
        .status(400)
        .json({ message: "Name, email, password, and role are required" });
    }

    const normalizedRole = role.trim().toLowerCase();
    const validRoles = ["patient", "doctor", "admin"];
    if (!validRoles.includes(normalizedRole)) {
      return res
        .status(400)
        .json({ message: "Invalid user role. Allowed roles: patient, doctor, admin." });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({ message: "Full name must be between 2 and 120 characters" });
    }
    if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters" });
    }
    if (password.length > 128) {
      return res.status(400).json({ message: "Password must be 128 characters or fewer" });
    }

    const db = getDb();
    const existing = db
      .prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .get(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: "Email already exists" });
    }

    if (normalizedRole === "admin") {
      const existingAdmin = db
        .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
        .get();
      if (existingAdmin) {
        return res.status(409).json({
          message:
            "An administrator account already exists. Duplicate administrator accounts are not allowed.",
        });
      }
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const userId = crypto.randomUUID();
    const now = new Date().toISOString();

    const conflict = runInTransaction((txDb) => {
      if (normalizedRole === "admin") {
        const adminRow = txDb
          .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
          .get();
        if (adminRow) {
          return "admin_exists" as const;
        }
      }

      txDb
        .prepare(
          "INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .run(userId, cleanName, cleanEmail, passwordHash, normalizedRole, now);

      if (normalizedRole === "patient") {
        txDb
          .prepare(
            `INSERT INTO patient_profiles (
              patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, updated_at
            ) VALUES (?, 0, 0, '{}', ?)
            ON CONFLICT (patient_id) DO NOTHING`
          )
          .run(userId, now);
      }

      return null;
    });

    if (conflict === "admin_exists") {
      return res.status(409).json({
        message:
          "An administrator account already exists. Duplicate administrator accounts are not allowed.",
      });
    }

    return res.status(201).json({
      id: userId,
      name: cleanName,
      email: cleanEmail,
      role: normalizedRole,
      created_at: now,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return res.status(409).json({
        message: "Email already exists or an administrator account is already configured.",
      });
    }
    console.error("Admin create user error:", error);
    return res.status(500).json({ message: "Failed to create user" });
  }
}

export async function resetUserPasswordByAdmin(req: AuthenticatedRequest, res: Response) {
  try {
    const targetId = typeof req.params.id === "string" ? req.params.id.trim() : "";
    const newPassword = req.body?.newPassword;

    if (!targetId) {
      return res.status(400).json({ message: "User ID is required" });
    }
    if (typeof newPassword !== "string" || newPassword.length < 8) {
      return res.status(400).json({ message: "New password must be at least 8 characters" });
    }
    if (newPassword.length > 128) {
      return res.status(400).json({ message: "New password must be 128 characters or fewer" });
    }

    const db = getDb();
    const target = db
      .prepare("SELECT id, email, role FROM users WHERE id = ? LIMIT 1")
      .get(targetId) as { id: string; email: string; role: string } | undefined;

    if (!target) {
      return res.status(404).json({ message: "User account not found" });
    }

    if (resolveEffectiveRole(target.role) === "admin") {
      return res.status(403).json({
        message:
          "Administrator passwords cannot be reset via this endpoint. Use Change Password, ADMIN_PASSWORD, or the admin:reset-password script.",
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    runInTransaction((txDb) => {
      txDb.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, target.id);
      txDb.prepare("DELETE FROM password_resets WHERE LOWER(email) = LOWER(?)").run(target.email);
    });

    return res.json({ message: "Password updated successfully." });
  } catch (error) {
    console.error("Admin reset user password error:", error);
    return res.status(500).json({ message: "Failed to reset password" });
  }
}

export async function getNotifications(req: AuthenticatedRequest, res: Response) {
  try {
    const authUser = req.authUser!;
    const userId = authUser.id;
    const normalizedId = normalizePatientIdForQuery(userId);
    const role = authUser.role;
    const notifications: NotificationItem[] = [];
    const db = getDb();

    if (role === "patient") {
      const aptRows = db
        .prepare(
          `SELECT id, status, reason, appointment_date
           FROM appointments
           WHERE patient_id = ? OR patient_id = ?
           ORDER BY appointment_date DESC LIMIT 3`
        )
        .all(userId, normalizedId) as any[];

      aptRows.forEach((a) => {
        notifications.push({
          id: `notif-apt-${a.id}`,
          title: `Appointment ${a.status}`,
          description: a.reason || "Scheduled telehealth visit",
          time: new Date(a.appointment_date).toLocaleDateString(),
          severity: a.status === "approved" ? "success" : "info",
          path: "/appointments",
        });
      });

      const labRows = db
        .prepare(
          `SELECT id, test_name, result_summary, completed_at
           FROM lab_reports
           WHERE (patient_id = ? OR patient_id = ?) AND status = 'completed'
           ORDER BY completed_at DESC LIMIT 2`
        )
        .all(userId, normalizedId) as any[];

      labRows.forEach((l) => {
        notifications.push({
          id: `notif-lab-${l.id}`,
          title: `Lab Result Ready: ${l.test_name}`,
          description: l.result_summary || "Report uploaded by care team.",
          time: l.completed_at ? new Date(l.completed_at).toLocaleDateString() : "Recent",
          severity: "success",
          path: "/history",
        });
      });
    } else if (role === "doctor") {
      const aptRows = db
        .prepare(
          `SELECT a.id, a.reason, a.appointment_date, u.name AS patient_name
           FROM appointments a
           LEFT JOIN users u ON a.patient_id = u.id
           WHERE a.status = 'pending'
           ORDER BY a.appointment_date DESC LIMIT 4`
        )
        .all() as any[];

      aptRows.forEach((a) => {
        notifications.push({
          id: `notif-doc-apt-${a.id}`,
          title: `Appointment Request: ${a.patient_name || "Patient"}`,
          description: a.reason || "Pending clinician approval",
          time: new Date(a.appointment_date).toLocaleDateString(),
          severity: "warning",
          path: "/doctor/appointments",
        });
      });

      const labRows = db
        .prepare(
          `SELECT id, patient_name, test_name, completed_at
           FROM lab_reports
           WHERE status = 'completed'
           ORDER BY completed_at DESC LIMIT 3`
        )
        .all() as any[];

      labRows.forEach((l) => {
        notifications.push({
          id: `notif-doc-lab-${l.id}`,
          title: `Lab Completed: ${l.patient_name}`,
          description: l.test_name,
          time: l.completed_at ? new Date(l.completed_at).toLocaleDateString() : "Recent",
          severity: "info",
          path: "/doctor",
        });
      });
    } else if (role === "admin") {
      const uRow = db.prepare("SELECT COUNT(*) AS cnt FROM users").get() as { cnt: number };
      notifications.push({
        id: "notif-admin-1",
        title: "FHIR R4 Gateway Active",
        description: `${uRow?.cnt ?? 0} registered platform accounts`,
        time: "Today",
        severity: "success",
        path: "/admin",
      });
    }

    return res.json(notifications);
  } catch (error) {
    console.error("Notifications error:", error);
    return res.status(500).json([]);
  }
}
