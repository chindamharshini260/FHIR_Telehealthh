import bcrypt from "bcryptjs";
import type { Request, Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { mockAppointments, mockLabReports, mockProfiles, mockUsers } from "../models/mockStore.js";
import type { NotificationItem, User } from "../models/types.js";

export function getHealth(_req: Request, res: Response) {
  return res.json({
    status: "ok",
    database: useMockDb ? "mock-in-memory" : "postgresql",
    message: "FHIR Telehealth Backend is running",
  });
}

export async function testDb(_req: Request, res: Response) {
  if (!useMockDb && pool) {
    try {
      const result = await pool.query("SELECT NOW()");
      return res.json({
        message: "PostgreSQL connected successfully",
        time: result.rows[0].now,
      });
    } catch (error) {
      console.warn("DB connection failed, using mock", error);
    }
  }

  return res.json({
    message: "In-memory database mock active",
    time: new Date().toISOString(),
  });
}

export async function getAdminUsers(_req: AuthenticatedRequest, res: Response) {
  try {
    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          "SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC"
        );
        if (result.rows.length > 0) return res.json(result.rows);
      } catch (err) {
        console.warn("PG admin users fetch fallback:", err);
      }
    }
    return res.json(
      mockUsers.map(({ id, name, email, role, created_at }) => ({
        id,
        name,
        email,
        role,
        created_at,
      }))
    );
  } catch (error) {
    console.error("Admin users error:", error);
    return res.status(500).json({ message: "Failed to fetch users" });
  }
}

export async function createAdminUser(req: AuthenticatedRequest, res: Response) {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !role) {
      return res.status(400).json({ message: "Name, email, and role are required" });
    }
    const validRoles = ["patient", "doctor", "admin", "lab_technician"];
    if (!validRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid user role" });
    }
    const passwordHash = await bcrypt.hash(password || "password", 10);

    if (!useMockDb && pool) {
      try {
        const existing = await pool.query("SELECT id FROM users WHERE LOWER(email) = LOWER($1)", [
          email,
        ]);
        if (existing.rows.length > 0) {
          return res.status(409).json({ message: "Email already exists" });
        }
        const result = await pool.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
           RETURNING id, name, email, role, created_at`,
          [name, email, passwordHash, role]
        );
        const created = result.rows[0];
        if (role === "patient") {
          await pool.query(
            `INSERT INTO patient_profiles (patient_id, onboarding_completed, has_no_diagnosed_conditions)
             VALUES ($1, FALSE, FALSE) ON CONFLICT (patient_id) DO NOTHING`,
            [String(created.id)]
          );
        }
        return res.status(201).json(created);
      } catch (err) {
        console.warn("PG admin add user fallback:", err);
      }
    }

    if (mockUsers.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
      return res.status(409).json({ message: "Email already exists" });
    }
    const newUser: User = {
      id: `${role}-${Date.now()}`,
      name,
      email,
      password_hash: passwordHash,
      role,
      created_at: new Date().toISOString(),
    };
    mockUsers.push(newUser);
    if (role === "patient") {
      mockProfiles.push({
        patient_id: newUser.id,
        onboarding_completed: false,
        has_no_diagnosed_conditions: false,
        demographics: {},
        general_notes: null,
        updated_at: new Date().toISOString(),
      });
    }
    return res.status(201).json({
      id: newUser.id,
      name: newUser.name,
      email: newUser.email,
      role: newUser.role,
      created_at: newUser.created_at,
    });
  } catch (error) {
    console.error("Admin create user error:", error);
    return res.status(500).json({ message: "Failed to create user" });
  }
}

export async function getNotifications(req: AuthenticatedRequest, res: Response) {
  try {
    const authUser = req.authUser!;
    const userId = authUser.id;
    const role = authUser.role;
    const notifications: NotificationItem[] = [];

    if (!useMockDb && pool) {
      try {
        const normalizedId = normalizePatientIdForQuery(userId);
        if (role === "patient") {
          const aptRes = await pool.query(
            "SELECT id, status, reason, appointment_date FROM appointments WHERE patient_id::text = $1 OR patient_id::text = $2 ORDER BY appointment_date DESC LIMIT 3",
            [userId, normalizedId]
          );
          aptRes.rows.forEach((a: any) => {
            notifications.push({
              id: `notif-apt-${a.id}`,
              title: `Appointment ${a.status}`,
              description: a.reason || "Scheduled telehealth visit",
              time: new Date(a.appointment_date).toLocaleDateString(),
              severity: a.status === "approved" ? "success" : "info",
              path: "/appointments",
            });
          });
          const labRes = await pool.query(
            "SELECT id, test_name, result_summary, completed_at FROM lab_reports WHERE (patient_id::text = $1 OR patient_id::text = $2) AND status = 'completed' ORDER BY completed_at DESC LIMIT 2",
            [userId, normalizedId]
          );
          labRes.rows.forEach((l: any) => {
            notifications.push({
              id: `notif-lab-${l.id}`,
              title: `Lab Result Ready: ${l.test_name}`,
              description: l.result_summary || "Report uploaded by laboratory.",
              time: l.completed_at ? new Date(l.completed_at).toLocaleDateString() : "Recent",
              severity: "success",
              path: "/history",
            });
          });
          return res.json(notifications);
        } else if (role === "doctor") {
          const aptRes = await pool.query(
            `SELECT a.id, a.reason, a.appointment_date, u.name AS patient_name
             FROM appointments a
             LEFT JOIN users u ON a.patient_id = u.id
             WHERE a.status = 'pending'
             ORDER BY a.appointment_date DESC LIMIT 4`
          );
          aptRes.rows.forEach((a: any) => {
            notifications.push({
              id: `notif-doc-apt-${a.id}`,
              title: `Appointment Request: ${a.patient_name || "Patient"}`,
              description: a.reason || "Pending clinician approval",
              time: new Date(a.appointment_date).toLocaleDateString(),
              severity: "warning",
              path: "/doctor/appointments",
            });
          });
          const labRes = await pool.query(
            "SELECT id, patient_name, test_name, completed_at FROM lab_reports WHERE status = 'completed' ORDER BY completed_at DESC LIMIT 3"
          );
          labRes.rows.forEach((l: any) => {
            notifications.push({
              id: `notif-doc-lab-${l.id}`,
              title: `Lab Completed: ${l.patient_name}`,
              description: l.test_name,
              time: l.completed_at ? new Date(l.completed_at).toLocaleDateString() : "Recent",
              severity: "info",
              path: "/doctor",
            });
          });
          return res.json(notifications);
        } else if (role === "lab_technician") {
          const labRes = await pool.query(
            "SELECT id, patient_name, test_name, doctor_name, priority, requested_at FROM lab_reports WHERE status != 'completed' ORDER BY requested_at DESC LIMIT 6"
          );
          labRes.rows.forEach((l: any) => {
            notifications.push({
              id: `notif-labreq-${l.id}`,
              title: `${l.priority === "urgent" ? "Urgent " : ""}Lab Request: ${l.patient_name}`,
              description: `${l.test_name} · Ordered by ${l.doctor_name}`,
              time: new Date(l.requested_at).toLocaleDateString(),
              severity: l.priority === "urgent" ? "warning" : "info",
              path: "/lab",
            });
          });
          return res.json(notifications);
        } else if (role === "admin") {
          const uRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM users");
          notifications.push({
            id: "notif-admin-1",
            title: "FHIR R4 Gateway Active",
            description: `${uRes.rows[0]?.cnt ?? 0} registered platform accounts`,
            time: "Today",
            severity: "success",
            path: "/admin",
          });
          return res.json(notifications);
        }
      } catch (err) {
        console.warn("PG notifications fallback:", err);
      }
    }

    if (role === "patient") {
      const apts = mockAppointments.filter((a) => a.patient_id === userId);
      apts.slice(0, 3).forEach((a) => {
        notifications.push({
          id: `notif-apt-${a.id}`,
          title: `Appointment ${a.status}`,
          description: a.reason || "Scheduled telehealth visit",
          time: new Date(a.appointment_date).toLocaleDateString(),
          severity: a.status === "approved" ? "success" : "info",
          path: "/appointments",
        });
      });
      const completedLabs = mockLabReports.filter(
        (l) => l.patient_id === userId && l.status === "completed"
      );
      completedLabs.slice(0, 2).forEach((l) => {
        notifications.push({
          id: `notif-lab-${l.id}`,
          title: `Lab Result Ready: ${l.test_name}`,
          description: l.result_summary || "Report uploaded by laboratory.",
          time: l.completed_at ? new Date(l.completed_at).toLocaleDateString() : "Recent",
          severity: "success",
          path: "/history",
        });
      });
    } else if (role === "doctor") {
      const pendingApts = mockAppointments.filter((a) => a.status === "pending");
      pendingApts.forEach((a) => {
        const pat = mockUsers.find((u) => u.id === a.patient_id);
        notifications.push({
          id: `notif-doc-apt-${a.id}`,
          title: `Appointment Request: ${pat?.name || "Patient"}`,
          description: a.reason || "Pending clinician approval",
          time: new Date(a.appointment_date).toLocaleDateString(),
          severity: "warning",
          path: "/doctor/appointments",
        });
      });
      const doneLabs = mockLabReports.filter((l) => l.status === "completed");
      doneLabs.slice(0, 2).forEach((l) => {
        notifications.push({
          id: `notif-doc-lab-${l.id}`,
          title: `Lab Completed: ${l.patient_name}`,
          description: l.test_name,
          time: l.completed_at ? new Date(l.completed_at).toLocaleDateString() : "Recent",
          severity: "info",
          path: "/doctor",
        });
      });
    } else if (role === "lab_technician") {
      const activeLabs = mockLabReports.filter((l) => l.status !== "completed");
      activeLabs.forEach((l) => {
        notifications.push({
          id: `notif-labreq-${l.id}`,
          title: `${l.priority === "urgent" ? "Urgent " : ""}Lab Request: ${l.patient_name}`,
          description: `${l.test_name} · Ordered by ${l.doctor_name}`,
          time: new Date(l.requested_at).toLocaleDateString(),
          severity: l.priority === "urgent" ? "warning" : "info",
          path: "/lab",
        });
      });
    } else if (role === "admin") {
      notifications.push({
        id: "notif-admin-1",
        title: "FHIR R4 Gateway Active",
        description: `${mockUsers.length} registered platform accounts`,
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
