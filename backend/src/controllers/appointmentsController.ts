import crypto from "crypto";
import type { Response } from "express";
import {
  DatabaseNotConfiguredError,
  normalizePatientIdForQuery,
  query,
  queryAll,
  queryOne,
  toIsoString,
} from "../config/db.js";
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

function hydrateAppointmentRow(row: any) {
  if (!row) return row;
  return {
    ...row,
    appointment_date: row.appointment_date ? toIsoString(row.appointment_date) : row.appointment_date,
    created_at: row.created_at ? toIsoString(row.created_at) : row.created_at,
  };
}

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

    const parsedDate = new Date(String(appointmentDate));
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        message: "Please provide a valid appointment date and time",
      });
    }

    const normPatient = normalizePatientIdForQuery(targetPatientId);
    const normDoctor = normalizePatientIdForQuery(String(doctorId));

    const patientRow = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE id = $1 AND role = 'patient' LIMIT 1",
      [normPatient]
    );
    const doctorRow = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE id = $1 AND role = 'doctor' LIMIT 1",
      [normDoctor]
    );
    if (!patientRow || !doctorRow) {
      return res.status(404).json({ message: "Referenced patient or doctor account not found" });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    const created = await queryOne(
      `INSERT INTO public.appointments (id, patient_id, doctor_id, appointment_date, reason, status, created_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6)
       RETURNING *`,
      [id, patientRow.id, doctorRow.id, parsedDate.toISOString(), reason ? String(reason).trim() : null, now]
    );

    return res.status(201).json({
      message: "Appointment requested successfully",
      appointment: hydrateAppointmentRow(created),
    });
  } catch (error) {
    return sendDbError(res, error, "Failed to create appointment", "Create appointment error:");
  }
}

export async function getPatientAppointments(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const normalized = normalizePatientIdForQuery(patientId);

    const rows = await queryAll(
      `SELECT a.id, a.patient_id, a.doctor_id, a.appointment_date, a.reason, a.status, a.created_at,
              u.name AS doctor_name, u.email AS doctor_email
       FROM public.appointments a
       JOIN public.users u ON a.doctor_id = u.id
       WHERE a.patient_id::text = $1 OR a.patient_id::text = $2
       ORDER BY a.appointment_date DESC`,
      [patientId, normalized]
    );

    return res.json(rows.map(hydrateAppointmentRow));
  } catch (error) {
    return sendDbError(res, error, "Failed to fetch appointments", "Patient appointments error:");
  }
}

export async function getDoctorAppointments(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const { doctorId } = req.params;
    if (requester.role === "doctor" && !idsMatch(requester.id, doctorId)) {
      return res.status(403).json({
        message: "Access denied: cannot view another doctor's appointments",
      });
    }
    const normalized = normalizePatientIdForQuery(doctorId);

    const rows = await queryAll(
      `SELECT a.id, a.patient_id, a.doctor_id, a.appointment_date, a.reason, a.status, a.created_at,
              u.name AS patient_name, u.email AS patient_email
       FROM public.appointments a
       JOIN public.users u ON a.patient_id = u.id
       WHERE a.doctor_id::text = $1 OR a.doctor_id::text = $2
       ORDER BY a.appointment_date DESC`,
      [doctorId, normalized]
    );

    return res.json(rows.map(hydrateAppointmentRow));
  } catch (error) {
    return sendDbError(res, error, "Failed to fetch appointments", "Doctor appointments error:");
  }
}

export async function updateAppointmentStatus(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const { appointmentId } = req.params;
    const { status } = req.body;

    const allowed = ["approved", "cancelled", "completed", "pending"];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: "Invalid appointment status" });
    }

    const existing = await queryOne<{ id: string; doctor_id: string }>(
      "SELECT id, doctor_id FROM public.appointments WHERE id = $1 LIMIT 1",
      [appointmentId]
    );

    if (!existing) {
      return res.status(404).json({ message: "Appointment not found" });
    }

    if (requester.role === "doctor" && !idsMatch(requester.id, existing.doctor_id)) {
      return res.status(403).json({
        message: "Access denied: cannot modify another doctor's appointment",
      });
    }

    const updated = await queryOne(
      "UPDATE public.appointments SET status = $1 WHERE id = $2 RETURNING *",
      [status, appointmentId]
    );

    return res.json({
      message: "Appointment status updated",
      appointment: hydrateAppointmentRow(updated),
    });
  } catch (error) {
    return sendDbError(res, error, "Failed to update appointment", "Appointment status update error:");
  }
}
