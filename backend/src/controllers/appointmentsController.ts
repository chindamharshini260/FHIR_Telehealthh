import type { Request, Response } from "express";
import { pool, useMockDb } from "../config/db.js";
import { mockAppointments, mockUsers } from "../models/mockStore.js";
import type { Appointment } from "../models/types.js";

export async function createAppointment(req: Request, res: Response) {
  try {
    const { patientId, doctorId, appointmentDate, reason } = req.body;
    if (!patientId || !doctorId || !appointmentDate) {
      return res.status(400).json({
        message: "Patient, doctor and appointment date are required",
      });
    }

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `INSERT INTO appointments (patient_id, doctor_id, appointment_date, reason)
           VALUES ($1, $2, $3, $4) RETURNING *`,
          [patientId, doctorId, appointmentDate, reason || null]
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
      patient_id: patientId,
      doctor_id: doctorId,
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

export async function getPatientAppointments(req: Request, res: Response) {
  try {
    const { patientId } = req.params;

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `SELECT a.id, a.appointment_date, a.reason, a.status, a.created_at,
                  u.name AS doctor_name, u.email AS doctor_email
           FROM appointments a
           JOIN users u ON a.doctor_id = u.id
           WHERE a.patient_id = $1
           ORDER BY a.appointment_date DESC`,
          [patientId]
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

export async function getDoctorAppointments(req: Request, res: Response) {
  try {
    const { doctorId } = req.params;

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `SELECT a.id, a.appointment_date, a.reason, a.status, a.created_at,
                  u.name AS patient_name, u.email AS patient_email
           FROM appointments a
           JOIN users u ON a.patient_id = u.id
           WHERE a.doctor_id = $1
           ORDER BY a.appointment_date DESC`,
          [doctorId]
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

export async function updateAppointmentStatus(req: Request, res: Response) {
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
          `UPDATE appointments SET status = $1 WHERE id = $2 RETURNING *`,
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
