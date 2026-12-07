import crypto from "crypto";
import type { Response } from "express";
import { getDb, normalizePatientIdForQuery } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

export async function createAppointment(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const targetPatientId =
      requester.role === "patient"
        ? requester.id
        : String(req.body.patientId || requester.id);
    const { doctorId, appointmentDate, reason } = req.body;

    if (!targetPatientId || !doctorId || !appointmentDate) {
      return res.status(400).json({
        message: "Patient, doctor and appointment date are required",
      });
    }

    const db = getDb();
    const normPatient = normalizePatientIdForQuery(targetPatientId);
    const normDoctor = normalizePatientIdForQuery(String(doctorId));

    const patientRow = db.prepare("SELECT id FROM users WHERE id = ? LIMIT 1").get(normPatient);
    const doctorRow = db.prepare("SELECT id FROM users WHERE id = ? LIMIT 1").get(normDoctor);
    if (!patientRow || !doctorRow) {
      return res.status(404).json({ message: "Referenced patient or doctor account not found" });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO appointments (id, patient_id, doctor_id, appointment_date, reason, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?)`
    ).run(id, normPatient, normDoctor, String(appointmentDate), reason || null, now);

    const created = db.prepare("SELECT * FROM appointments WHERE id = ?").get(id);

    return res.status(201).json({
      message: "Appointment requested successfully",
      appointment: created,
    });
  } catch (error) {
    console.error("Create appointment error:", error);
    return res.status(500).json({ message: "Failed to create appointment" });
  }
}

export async function getPatientAppointments(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const normalized = normalizePatientIdForQuery(patientId);
    const db = getDb();

    const rows = db
      .prepare(
        `SELECT a.id, a.appointment_date, a.reason, a.status, a.created_at,
                u.name AS doctor_name, u.email AS doctor_email
         FROM appointments a
         JOIN users u ON a.doctor_id = u.id
         WHERE a.patient_id = ? OR a.patient_id = ?
         ORDER BY a.appointment_date DESC`
      )
      .all(patientId, normalized);

    return res.json(rows);
  } catch (error) {
    console.error("Patient appointments error:", error);
    return res.status(500).json({ message: "Failed to fetch appointments" });
  }
}

export async function getDoctorAppointments(req: AuthenticatedRequest, res: Response) {
  try {
    const { doctorId } = req.params;
    const normalized = normalizePatientIdForQuery(doctorId);
    const db = getDb();

    const rows = db
      .prepare(
        `SELECT a.id, a.appointment_date, a.reason, a.status, a.created_at,
                u.name AS patient_name, u.email AS patient_email
         FROM appointments a
         JOIN users u ON a.patient_id = u.id
         WHERE a.doctor_id = ? OR a.doctor_id = ?
         ORDER BY a.appointment_date DESC`
      )
      .all(doctorId, normalized);

    return res.json(rows);
  } catch (error) {
    console.error("Doctor appointments error:", error);
    return res.status(500).json({ message: "Failed to fetch appointments" });
  }
}

export async function updateAppointmentStatus(req: AuthenticatedRequest, res: Response) {
  try {
    const { appointmentId } = req.params;
    const { status } = req.body;

    const allowed = ["approved", "cancelled", "completed", "pending"];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: "Invalid appointment status" });
    }

    const db = getDb();
    const result = db
      .prepare("UPDATE appointments SET status = ? WHERE id = ?")
      .run(status, appointmentId);

    if (result.changes === 0) {
      return res.status(404).json({ message: "Appointment not found" });
    }

    const updated = db.prepare("SELECT * FROM appointments WHERE id = ?").get(appointmentId);
    return res.json({
      message: "Appointment status updated",
      appointment: updated,
    });
  } catch (error) {
    console.error("Appointment status update error:", error);
    return res.status(500).json({ message: "Failed to update appointment" });
  }
}
