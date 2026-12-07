import crypto from "crypto";
import type { Response } from "express";
import { getDb, normalizePatientIdForQuery } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

export async function getClinicalNotes(req: AuthenticatedRequest, res: Response) {
  try {
    const user = req.authUser!;
    const requestedPatientId = req.query.patientId as string | undefined;
    const patientId = user.role === "patient" ? user.id : requestedPatientId;
    const db = getDb();

    if (patientId) {
      const normalized = normalizePatientIdForQuery(patientId);
      const rows = db
        .prepare(
          `SELECT * FROM clinical_notes
           WHERE patient_id = ? OR patient_id = ?
           ORDER BY created_at DESC`
        )
        .all(patientId, normalized);
      return res.json(rows);
    }

    const rows = db.prepare("SELECT * FROM clinical_notes ORDER BY created_at DESC").all();
    return res.json(rows);
  } catch (error) {
    console.error("Clinical notes fetch error:", error);
    return res.status(500).json({ message: "Failed to fetch clinical notes" });
  }
}

export async function createClinicalNote(req: AuthenticatedRequest, res: Response) {
  try {
    const doctor = req.authUser!;
    const { patientId, note, recommendation } = req.body;
    if (!patientId || !note) {
      return res.status(400).json({ message: "Patient and clinical note are required" });
    }

    const normPatient = normalizePatientIdForQuery(String(patientId));
    const normDoctor = normalizePatientIdForQuery(doctor.id);
    const db = getDb();

    const id = `note-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO clinical_notes (id, patient_id, doctor_id, doctor_name, note, recommendation, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      normPatient,
      normDoctor,
      doctor.name || "Attending Physician",
      String(note).trim(),
      String(recommendation || "").trim(),
      now
    );

    const created = db.prepare("SELECT * FROM clinical_notes WHERE id = ?").get(id);
    return res.status(201).json(created);
  } catch (error) {
    console.error("Create clinical note error:", error);
    return res.status(500).json({ message: "Failed to save clinical note" });
  }
}
