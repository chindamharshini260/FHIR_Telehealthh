import type { Request, Response } from "express";
import { pool, useMockDb } from "../config/db.js";
import { mockClinicalNotes } from "../models/mockStore.js";
import type { ClinicalNote } from "../models/types.js";

export async function getClinicalNotes(req: Request, res: Response) {
  try {
    const patientId = req.query.patientId as string | undefined;
    if (!useMockDb && pool) {
      try {
        const result = patientId
          ? await pool.query(
              "SELECT * FROM clinical_notes WHERE patient_id = $1 ORDER BY created_at DESC",
              [patientId]
            )
          : await pool.query("SELECT * FROM clinical_notes ORDER BY created_at DESC");
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG clinical_notes fetch fallback:", err);
      }
    }
    const list = patientId
      ? mockClinicalNotes.filter((n) => n.patient_id === patientId)
      : mockClinicalNotes;
    return res.json(list);
  } catch (error) {
    console.error("Clinical notes fetch error:", error);
    return res.status(500).json({ message: "Failed to fetch clinical notes" });
  }
}

export async function createClinicalNote(req: Request, res: Response) {
  try {
    const { patientId, doctorId, doctorName, note, recommendation } = req.body;
    if (!patientId || !doctorId || !note) {
      return res.status(400).json({ message: "Patient, doctor, and clinical note are required" });
    }
    const newNote: ClinicalNote = {
      id: `note-${Date.now()}`,
      patient_id: patientId,
      doctor_id: doctorId,
      doctor_name: doctorName || "Attending Physician",
      note,
      recommendation: recommendation || "",
      created_at: new Date().toISOString(),
    };
    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `INSERT INTO clinical_notes (id, patient_id, doctor_id, doctor_name, note, recommendation, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [
            newNote.id,
            newNote.patient_id,
            newNote.doctor_id,
            newNote.doctor_name,
            newNote.note,
            newNote.recommendation,
            newNote.created_at,
          ]
        );
        return res.status(201).json(result.rows[0]);
      } catch (err) {
        console.warn("PG clinical_notes insert fallback:", err);
      }
    }
    mockClinicalNotes.unshift(newNote);
    return res.status(201).json(newNote);
  } catch (error) {
    console.error("Create clinical note error:", error);
    return res.status(500).json({ message: "Failed to save clinical note" });
  }
}
