import crypto from "crypto";
import type { Response } from "express";
import {
  DatabaseNotConfiguredError,
  normalizePatientIdForQuery,
  parseJsonColumn,
  query,
  queryAll,
  queryOne,
  toIsoString,
  withTransaction,
} from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

const CANONICAL_CONDITIONS: Record<string, string> = {
  hypertension: "hypertension",
  diabetes: "diabetes",
  copd: "COPD",
  heart_disease: "heart_disease",
  "heart disease": "heart_disease",
  asthma: "asthma",
  ckd: "CKD",
  obesity: "obesity",
  thyroid: "thyroid",
  other: "other",
};

function normalizeCondition(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return CANONICAL_CONDITIONS[raw.trim().toLowerCase()] || null;
}

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

function hydrateConditionRow(row: any) {
  if (!row) return row;
  return {
    ...row,
    ml_profile: parseJsonColumn(row.ml_profile, null),
    condition_details: parseJsonColumn(row.condition_details, null),
    verified_at: row.verified_at ? toIsoString(row.verified_at) : null,
    created_at: row.created_at ? toIsoString(row.created_at) : row.created_at,
  };
}

export async function getPatientConditions(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const normalized = normalizePatientIdForQuery(patientId);

    const rows = await queryAll(
      `SELECT id, patient_id, condition, ml_profile, source, verification_status,
              condition_details, diagnosed_notes, verified_by, verified_at, created_at
       FROM public.patient_conditions
       WHERE patient_id::text = $1 OR patient_id::text = $2
       ORDER BY created_at ASC`,
      [patientId, normalized]
    );

    return res.json(rows.map(hydrateConditionRow));
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to fetch patient conditions",
      "Fetch patient conditions error:"
    );
  }
}

export async function upsertPatientCondition(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const targetPatientId =
      requester.role === "patient"
        ? requester.id
        : String(req.body.patientId || requester.id);
    const { condition, mlProfile, conditionDetails, diagnosedNotes } = req.body;

    if (!targetPatientId || !condition) {
      return res.status(400).json({ message: "Patient ID and condition are required" });
    }

    const canonicalCondition = normalizeCondition(condition);
    if (!canonicalCondition) {
      return res.status(400).json({ message: "Invalid medical condition" });
    }

    if (canonicalCondition === "other" && !String(conditionDetails?.custom_name || "").trim()) {
      return res
        .status(400)
        .json({ message: "Please provide a name for the custom condition" });
    }

    const normPatient = normalizePatientIdForQuery(targetPatientId);
    const patientRow = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE (id::text = $1 OR id::text = $2) AND role = 'patient' LIMIT 1",
      [targetPatientId, normPatient]
    );
    if (!patientRow) {
      return res.status(404).json({ message: "Target patient account not found" });
    }

    const source = requester.role === "doctor" ? "doctor_verified" : "patient_reported";
    const now = new Date().toISOString();

    const saved = await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO public.patient_profiles (
          patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, updated_at
        ) VALUES ($1, TRUE, FALSE, '{}'::jsonb, $2)
        ON CONFLICT (patient_id) DO UPDATE SET
          has_no_diagnosed_conditions = FALSE,
          updated_at = EXCLUDED.updated_at`,
        [patientRow.id, now]
      );

      const newId = crypto.randomUUID();
      const upsertRes = await client.query(
        `INSERT INTO public.patient_conditions (
          id, patient_id, condition, ml_profile, source, verification_status,
          condition_details, diagnosed_notes, verified_by, verified_at, created_at
        ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, $9, $10, $11)
        ON CONFLICT (patient_id, condition) DO UPDATE SET
          ml_profile = COALESCE(EXCLUDED.ml_profile, public.patient_conditions.ml_profile),
          condition_details = COALESCE(EXCLUDED.condition_details, public.patient_conditions.condition_details),
          diagnosed_notes = COALESCE(EXCLUDED.diagnosed_notes, public.patient_conditions.diagnosed_notes)
        RETURNING *`,
        [
          newId,
          patientRow.id,
          canonicalCondition,
          mlProfile ? JSON.stringify(mlProfile) : null,
          source,
          source,
          conditionDetails ? JSON.stringify(conditionDetails) : null,
          diagnosedNotes || null,
          requester.role === "doctor" ? requester.name : null,
          requester.role === "doctor" ? now : null,
          now,
        ]
      );

      return upsertRes.rows[0];
    });

    return res.status(201).json({
      message: "Condition saved successfully",
      condition: hydrateConditionRow(saved),
    });
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to add patient condition",
      "Add patient condition error:"
    );
  }
}

export async function deletePatientCondition(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const targetPatientId =
      requester.role === "patient"
        ? requester.id
        : String(req.query.patientId || requester.id);
    const { condition } = req.params;
    const normPatient = normalizePatientIdForQuery(targetPatientId);

    if (requester.role === "patient") {
      const existing = await queryOne<{ verification_status: string }>(
        "SELECT verification_status FROM public.patient_conditions WHERE (patient_id::text = $1 OR patient_id::text = $2) AND LOWER(condition) = LOWER($3) LIMIT 1",
        [targetPatientId, normPatient, condition]
      );
      if (existing?.verification_status === "doctor_verified") {
        return res.status(403).json({
          message: "Doctor-verified conditions cannot be removed by a patient.",
        });
      }
    }

    await query(
      "DELETE FROM public.patient_conditions WHERE (patient_id::text = $1 OR patient_id::text = $2) AND LOWER(condition) = LOWER($3)",
      [targetPatientId, normPatient, condition]
    );

    return res.json({ message: "Condition removed" });
  } catch (error) {
    return sendDbError(res, error, "Failed to remove condition", "Delete condition error:");
  }
}

export async function verifyPatientCondition(req: AuthenticatedRequest, res: Response) {
  try {
    const { conditionId } = req.params;
    const { verificationStatus, clinicalNote } = req.body;
    const status =
      verificationStatus === "patient_reported" ? "patient_reported" : "doctor_verified";
    const verifier = req.authUser!.name;
    const verifiedAt = status === "doctor_verified" ? new Date().toISOString() : null;

    const updated = await queryOne(
      `UPDATE public.patient_conditions
       SET verification_status = $1,
           source = $2,
           verified_by = $3,
           verified_at = $4,
           diagnosed_notes = COALESCE($5, diagnosed_notes)
       WHERE id = $6
       RETURNING *`,
      [
        status,
        status,
        status === "doctor_verified" ? verifier : null,
        verifiedAt,
        clinicalNote || null,
        conditionId,
      ]
    );

    if (!updated) {
      return res.status(404).json({ message: "Condition record not found" });
    }

    return res.json({
      message: "Condition verification updated",
      condition: hydrateConditionRow(updated),
    });
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to update verification status",
      "Verify condition error:"
    );
  }
}
