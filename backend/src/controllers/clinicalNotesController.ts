import crypto from "crypto";
import type { Response } from "express";
import {
  DatabaseNotConfiguredError,
  normalizePatientIdForQuery,
  queryAll,
  queryOne,
  toIsoString,
} from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

function hydrateNote(row: any) {
  if (!row) return row;
  return {
    ...row,
    created_at: row.created_at ? toIsoString(row.created_at) : row.created_at,
  };
}

export async function getClinicalNotes(req: AuthenticatedRequest, res: Response) {
  try {
    const user = req.authUser!;
    const requestedPatientId = req.query.patientId as string | undefined;
    const patientId = user.role === "patient" ? user.id : requestedPatientId;

    if (patientId) {
      const normalized = normalizePatientIdForQuery(patientId);
      const rows = await queryAll(
        `SELECT * FROM public.clinical_notes
         WHERE patient_id::text = $1 OR patient_id::text = $2
         ORDER BY created_at DESC`,
        [patientId, normalized]
      );
      return res.json(rows.map(hydrateNote));
    }

    if (user.role === "doctor") {
      const normDoc = normalizePatientIdForQuery(user.id);
      const rows = await queryAll(
        `SELECT * FROM public.clinical_notes
         WHERE doctor_id::text = $1 OR doctor_id::text = $2
         ORDER BY created_at DESC`,
        [user.id, normDoc]
      );
      return res.json(rows.map(hydrateNote));
    }

    const rows = await queryAll("SELECT * FROM public.clinical_notes ORDER BY created_at DESC");
    return res.json(rows.map(hydrateNote));
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to fetch clinical notes",
      "Clinical notes fetch error:"
    );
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

    const patientRow = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE (id::text = $1 OR id::text = $2) AND role = 'patient' LIMIT 1",
      [String(patientId), normPatient]
    );
    if (!patientRow) {
      return res.status(404).json({ message: "Patient account not found" });
    }

    const id = `note-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const created = await queryOne(
      `INSERT INTO public.clinical_notes (id, patient_id, doctor_id, doctor_name, note, recommendation, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        id,
        patientRow.id,
        normDoctor,
        doctor.name || "Attending Physician",
        String(note).trim(),
        String(recommendation || "").trim(),
        now,
      ]
    );

    return res.status(201).json(hydrateNote(created));
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to save clinical note",
      "Create clinical note error:"
    );
  }
}
