import type { Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { mockAppointments, mockUsers } from "../models/mockStore.js";
import type { Appointment } from "../models/types.js";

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

    if (!useMockDb && pool) {
      try {
        const pgPatient = normalizePatientIdForQuery(targetPatientId);
        const pgDoctor = normalizePatientIdForQuery(String(doctorId));
        const result = await pool.query(
          `INSERT INTO appointments (patient_id, doctor_id, appointment_date, reason)
           VALUES ($1::uuid, $2::uuid, $3, $4) RETURNING *`,
          [pgPatient, pgDoctor, appointmentDate, reason || null]
        );
        return res.status(201).json({
          message: "Appointment requested successfully",
          appointment: result.rows[0],
        });
      } catch (err) {
        console.warn("PG appointment create failed, using mock:", err);
      }
    }

    const newApt: Appointment = {
      id: `apt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      patient_id: targetPatientId,
      doctor_id: String(doctorId),
      appointment_date: appointmentDate,
      reason: reason || null,
      status: "pending",
      created_at: new Date().toISOString(),
    };
    mockAppointments.unshift(newApt);

    return res.status(201).json({
      message: "Appointment requested successfully",
      appointment: newApt,
    });
  } catch (error) {
    console.error("Create appointment error:", error);
    return res.status(500).json({ message: "Failed to create appointment" });
  }
}

export async function getPatientAppointments(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;

    if (!useMockDb && pool) {
      try {
        const normalized = normalizePatientIdForQuery(patientId);
        const result = await pool.query(
          `SELECT a.id, a.appointment_date, a.reason, a.status, a.created_at,
                  u.name AS doctor_name, u.email AS doctor_email
           FROM appointments a
           JOIN users u ON a.doctor_id = u.id
           WHERE a.patient_id::text = $1 OR a.patient_id::text = $2
           ORDER BY a.appointment_date DESC`,
          [patientId, normalized]
        );
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG patient appointments fetch failed, using mock:", err);
      }
    }

    const list = mockAppointments
      .filter((a) => a.patient_id === patientId)
      .map((a) => {
        const doc = mockUsers.find((u) => u.id === a.doctor_id);
        return {
          id: a.id,
          appointment_date: a.appointment_date,
          reason: a.reason,
          status: a.status,
          created_at: a.created_at,
          doctor_name: doc ? doc.name : "Dr. Smith",
          doctor_email: doc ? doc.email : "doctor@example.com",
        };
      });

    return res.json(list);
  } catch (error) {
    console.error("Patient appointments error:", error);
    return res.status(500).json({ message: "Failed to fetch appointments" });
  }
}

export async function getDoctorAppointments(req: AuthenticatedRequest, res: Response) {
  try {
    const { doctorId } = req.params;

    if (!useMockDb && pool) {
      try {
        const normalized = normalizePatientIdForQuery(doctorId);
        const result = await pool.query(
          `SELECT a.id, a.appointment_date, a.reason, a.status, a.created_at,
                  u.name AS patient_name, u.email AS patient_email
           FROM appointments a
           JOIN users u ON a.patient_id = u.id
           WHERE a.doctor_id::text = $1 OR a.doctor_id::text = $2
           ORDER BY a.appointment_date DESC`,
          [doctorId, normalized]
        );
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG doctor appointments fetch failed, using mock:", err);
      }
    }

    const list = mockAppointments
      .filter((a) => a.doctor_id === doctorId)
      .map((a) => {
        const pat = mockUsers.find((u) => u.id === a.patient_id);
        return {
          id: a.id,
          appointment_date: a.appointment_date,
          reason: a.reason,
          status: a.status,
          created_at: a.created_at,
          patient_name: pat ? pat.name : "Patient",
          patient_email: pat ? pat.email : "patient@example.com",
        };
      });

    return res.json(list);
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

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `UPDATE appointments SET status = $1 WHERE id::text = $2 RETURNING *`,
          [status, appointmentId]
        );
        if (result.rows.length === 0) {
          return res.status(404).json({ message: "Appointment not found" });
        }
        return res.json({
          message: "Appointment status updated",
          appointment: result.rows[0],
        });
      } catch (err) {
        console.warn("PG appointment status update failed, using mock:", err);
      }
    }

    const apt = mockAppointments.find((a) => a.id === appointmentId);
    if (!apt) {
      return res.status(404).json({ message: "Appointment not found" });
    }

    apt.status = status;
    return res.json({
      message: "Appointment status updated",
      appointment: apt,
    });
  } catch (error) {
    console.error("Appointment status update error:", error);
    return res.status(500).json({ message: "Failed to update appointment" });
  }
}
