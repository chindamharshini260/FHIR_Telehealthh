import crypto from "crypto";
import type { Response } from "express";
import {
  getDb,
  normalizePatientIdForQuery,
  parseJsonColumn,
  runInTransaction,
} from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

const ALLOWED_CONDITIONS = [
  "hypertension",
  "diabetes",
  "COPD",
  "heart_disease",
  "asthma",
  "CKD",
  "obesity",
  "thyroid",
  "other",
];

function hydrateConditionRow(row: any) {
  if (!row) return row;
  return {
    ...row,
    ml_profile: parseJsonColumn(row.ml_profile, null),
    condition_details: parseJsonColumn(row.condition_details, null),
  };
}

export async function getPatientConditions(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const normalized = normalizePatientIdForQuery(patientId);
    const db = getDb();

    const rows = db
      .prepare(
        `SELECT id, patient_id, condition, ml_profile, source, verification_status,
                condition_details, diagnosed_notes, verified_by, verified_at, created_at
         FROM patient_conditions
         WHERE patient_id = ? OR patient_id = ?
         ORDER BY created_at ASC`
      )
      .all(patientId, normalized);

    return res.json(rows.map(hydrateConditionRow));
  } catch (error) {
    console.error("Fetch patient conditions error:", error);
    return res.status(500).json({ message: "Failed to fetch patient conditions" });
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

    if (!ALLOWED_CONDITIONS.includes(condition)) {
      return res.status(400).json({ message: "Invalid medical condition" });
    }

    if (condition === "other" && !String(conditionDetails?.custom_name || "").trim()) {
      return res
        .status(400)
        .json({ message: "Please provide a name for the custom condition" });
    }

    const source = requester.role === "doctor" ? "doctor_verified" : "patient_reported";
    const normPatient = normalizePatientIdForQuery(targetPatientId);
    const now = new Date().toISOString();

    const saved = runInTransaction((txDb) => {
      txDb
        .prepare(
          `INSERT INTO patient_profiles (
            patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, updated_at
          ) VALUES (?, 1, 0, '{}', ?)
          ON CONFLICT (patient_id) DO UPDATE SET
            has_no_diagnosed_conditions = 0,
            updated_at = excluded.updated_at`
        )
        .run(normPatient, now);

      const newId = crypto.randomUUID();
      txDb
        .prepare(
          `INSERT INTO patient_conditions (
            id, patient_id, condition, ml_profile, source, verification_status,
            condition_details, diagnosed_notes, verified_by, verified_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (patient_id, condition) DO UPDATE SET
            ml_profile = COALESCE(excluded.ml_profile, patient_conditions.ml_profile),
            condition_details = COALESCE(excluded.condition_details, patient_conditions.condition_details),
            diagnosed_notes = COALESCE(excluded.diagnosed_notes, patient_conditions.diagnosed_notes)`
        )
        .run(
          newId,
          normPatient,
          condition,
          mlProfile ? JSON.stringify(mlProfile) : null,
          source,
          source,
          conditionDetails ? JSON.stringify(conditionDetails) : null,
          diagnosedNotes || null,
          requester.role === "doctor" ? requester.name : null,
          requester.role === "doctor" ? now : null,
          now
        );

      return txDb
        .prepare(
          "SELECT * FROM patient_conditions WHERE patient_id = ? AND condition = ? LIMIT 1"
        )
        .get(normPatient, condition);
    });

    return res.status(201).json({
      message: "Condition saved successfully",
      condition: hydrateConditionRow(saved),
    });
  } catch (error) {
    console.error("Add patient condition error:", error);
    return res.status(500).json({ message: "Failed to add patient condition" });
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
    const db = getDb();
    if (requester.role === "patient") {
      const existing = db
        .prepare(
          "SELECT verification_status FROM patient_conditions WHERE (patient_id = ? OR patient_id = ?) AND LOWER(condition) = LOWER(?) LIMIT 1"
        )
        .get(targetPatientId, normPatient, condition) as
        | { verification_status?: string }
        | undefined;
      if (existing?.verification_status === "doctor_verified") {
        return res.status(403).json({
          message: "Doctor-verified conditions cannot be removed by a patient.",
        });
      }
    }

    db.prepare(
      "DELETE FROM patient_conditions WHERE (patient_id = ? OR patient_id = ?) AND LOWER(condition) = LOWER(?)"
    ).run(targetPatientId, normPatient, condition);

    return res.json({ message: "Condition removed" });
  } catch (error) {
    console.error("Delete condition error:", error);
    return res.status(500).json({ message: "Failed to remove condition" });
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
    const db = getDb();

    const result = db
      .prepare(
        `UPDATE patient_conditions
         SET verification_status = ?,
             source = ?,
             verified_by = ?,
             verified_at = ?,
             diagnosed_notes = COALESCE(?, diagnosed_notes)
         WHERE id = ?`
      )
      .run(
        status,
        status,
        status === "doctor_verified" ? verifier : null,
        verifiedAt,
        clinicalNote || null,
        conditionId
      );

    if (result.changes === 0) {
      return res.status(404).json({ message: "Condition record not found" });
    }

    const updated = db
      .prepare("SELECT * FROM patient_conditions WHERE id = ? LIMIT 1")
      .get(conditionId);

    return res.json({
      message: "Condition verification updated",
      condition: hydrateConditionRow(updated),
    });
  } catch (error) {
    console.error("Verify condition error:", error);
    return res.status(500).json({ message: "Failed to update verification status" });
  }
}
