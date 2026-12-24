import bcrypt from "bcryptjs";
import crypto from "crypto";
import type { Request, Response } from "express";
import {
  DatabaseNotConfiguredError,
  getDatabaseStatus,
  isUniqueViolation,
  normalizePatientIdForQuery,
  query,
  queryAll,
  queryOne,
  toIsoString,
  withTransaction,
} from "../config/db.js";
import { isStorageConfigured } from "../config/env.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import type { NotificationItem } from "../models/types.js";
import { resolveEffectiveRole } from "../utils/roleUtils.js";

const BCRYPT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

export async function getHealth(_req: Request, res: Response) {
  const status = getDatabaseStatus();
  const storageConfigured = isStorageConfigured();

  if (!status.configured) {
    return res.status(200).json({
      status: "degraded",
      database: status.engine,
      configured: false,
      ready: false,
      storageConfigured,
      message:
        "FHIR Telehealth backend is running, but DATABASE_URL (Supabase PostgreSQL) is not configured yet.",
    });
  }

  try {
    await query("SELECT 1");
    return res.json({
      status: "ok",
      database: status.engine,
      configured: true,
      ready: true,
      storageConfigured,
      message: "FHIR Telehealth Backend is running and connected to Supabase PostgreSQL",
    });
  } catch (error) {
    console.error("Health check DB error:", error);
    return res.status(503).json({
      status: "error",
      database: status.engine,
      configured: true,
      ready: false,
      storageConfigured,
      message: "Supabase PostgreSQL health check failed",
    });
  }
}

export async function testDb(_req: Request, res: Response) {
  try {
    const row = await queryOne<{ now: Date | string }>("SELECT NOW() AS now");
    return res.json({
      message: "Supabase PostgreSQL connected successfully",
      time: row ? toIsoString(row.now) : new Date().toISOString(),
    });
  } catch (error) {
    return sendDbError(res, error, "Supabase PostgreSQL query failed", "DB test error:");
  }
}

export async function getAdminUsers(_req: AuthenticatedRequest, res: Response) {
  try {
    const rows = await queryAll<{
      id: string;
      name: string;
      email: string;
      role: string;
      created_at: Date | string;
    }>("SELECT id, name, email, role, created_at FROM public.users ORDER BY created_at DESC");
    return res.json(
      rows.map((r) => ({
        ...r,
        created_at: toIsoString(r.created_at),
      }))
    );
  } catch (error) {
    return sendDbError(res, error, "Failed to fetch users", "Admin users error:");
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

    const existing = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE LOWER(email) = LOWER($1) LIMIT 1",
      [cleanEmail]
    );
    if (existing) {
      return res.status(409).json({ message: "Email already exists" });
    }

    if (normalizedRole === "admin") {
      const existingAdmin = await queryOne<{ id: string }>(
        "SELECT id FROM public.users WHERE role = 'admin' LIMIT 1"
      );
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

    const conflict = await withTransaction(async (client) => {
      if (normalizedRole === "admin") {
        const adminRow = await client.query(
          "SELECT id FROM public.users WHERE role = 'admin' LIMIT 1"
        );
        if ((adminRow.rowCount || 0) > 0) {
          return "admin_exists" as const;
        }
      }

      await client.query(
        "INSERT INTO public.users (id, name, email, password_hash, role, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
        [userId, cleanName, cleanEmail, passwordHash, normalizedRole, now]
      );

      if (normalizedRole === "patient") {
        await client.query(
          `INSERT INTO public.patient_profiles (
            patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, updated_at
          ) VALUES ($1, FALSE, FALSE, '{}'::jsonb, $2)
          ON CONFLICT (patient_id) DO NOTHING`,
          [userId, now]
        );
      } else if (normalizedRole === "doctor") {
        await client.query(
          `INSERT INTO public.doctor_profiles (doctor_id, specialty, license_number, updated_at)
           VALUES ($1, NULL, NULL, $2)
           ON CONFLICT (doctor_id) DO NOTHING`,
          [userId, now]
        );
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
    if (isUniqueViolation(error)) {
      return res.status(409).json({
        message: "Email already exists or an administrator account is already configured.",
      });
    }
    return sendDbError(res, error, "Failed to create user", "Admin create user error:");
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

    const target = await queryOne<{ id: string; email: string; role: string }>(
      "SELECT id, email, role FROM public.users WHERE id = $1 LIMIT 1",
      [targetId]
    );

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
    await withTransaction(async (client) => {
      await client.query("UPDATE public.users SET password_hash = $1 WHERE id = $2", [
        passwordHash,
        target.id,
      ]);
      await client.query("DELETE FROM public.password_resets WHERE LOWER(email) = LOWER($1)", [
        target.email,
      ]);
    });

    return res.json({ message: "Password updated successfully." });
  } catch (error) {
    return sendDbError(res, error, "Failed to reset password", "Admin reset user password error:");
  }
}

export async function getNotifications(req: AuthenticatedRequest, res: Response) {
  try {
    const authUser = req.authUser!;
    const userId = authUser.id;
    const normalizedId = normalizePatientIdForQuery(userId);
    const role = authUser.role;
    const notifications: NotificationItem[] = [];

    if (role === "patient") {
      const aptRows = await queryAll<any>(
        `SELECT id, status, reason, appointment_date
         FROM public.appointments
         WHERE patient_id::text = $1 OR patient_id::text = $2
         ORDER BY appointment_date DESC LIMIT 3`,
        [userId, normalizedId]
      );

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

      const labRows = await queryAll<any>(
        `SELECT id, test_name, result_summary, completed_at
         FROM public.lab_reports
         WHERE (patient_id::text = $1 OR patient_id::text = $2) AND status = 'completed'
         ORDER BY completed_at DESC LIMIT 2`,
        [userId, normalizedId]
      );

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
      const aptRows = await queryAll<any>(
        `SELECT a.id, a.reason, a.appointment_date, u.name AS patient_name
         FROM public.appointments a
         LEFT JOIN public.users u ON a.patient_id = u.id
         WHERE a.status = 'pending' AND (a.doctor_id::text = $1 OR a.doctor_id::text = $2)
         ORDER BY a.appointment_date DESC LIMIT 4`,
        [userId, normalizedId]
      );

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

      const labRows = await queryAll<any>(
        `SELECT id, patient_name, test_name, completed_at
         FROM public.lab_reports
         WHERE status = 'completed' AND (doctor_id::text = $1 OR doctor_id::text = $2)
         ORDER BY completed_at DESC LIMIT 3`,
        [userId, normalizedId]
      );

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
      const uRow = await queryOne<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM public.users");
      notifications.push({
        id: "notif-admin-1",
        title: "FHIR R4 Gateway Active",
        description: `${Number(uRow?.cnt || 0)} registered platform accounts`,
        time: "Today",
        severity: "success",
        path: "/admin",
      });
    }

    return res.json(notifications);
  } catch (error) {
    if (error instanceof DatabaseNotConfiguredError) {
      return res.status(503).json({ message: error.message });
    }
    console.error("Notifications error:", error);
    return res.status(500).json([]);
  }
}
