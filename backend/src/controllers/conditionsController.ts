import type { Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { mockConditions, mockProfiles } from "../models/mockStore.js";
import type { PatientCondition } from "../models/types.js";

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

export async function getPatientConditions(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;

    if (!useMockDb && pool) {
      try {
        const normalized = normalizePatientIdForQuery(patientId);
        const result = await pool.query(
          `SELECT id, patient_id, condition, ml_profile, source, verification_status,
                  condition_details, diagnosed_notes, verified_by, verified_at, created_at
           FROM patient_conditions
           WHERE patient_id::text = $1 OR patient_id::text = $2
           ORDER BY created_at ASC`,
          [patientId, normalized]
        );
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG patient conditions fetch failed, using mock:", err);
      }
    }

    const list = mockConditions.filter((c) => c.patient_id === patientId);
    return res.json(list);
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
      return res.status(400).json({ message: "Please provide a name for the custom condition" });
    }

    const source = requester.role === "doctor" ? "doctor_verified" : "patient_reported";

    if (!useMockDb && pool) {
      try {
        const pgPatientId = normalizePatientIdForQuery(targetPatientId);
        await pool.query(
          `INSERT INTO patient_profiles (patient_id, onboarding_completed, has_no_diagnosed_conditions)
           VALUES ($1, TRUE, FALSE)
           ON CONFLICT (patient_id)
           DO UPDATE SET has_no_diagnosed_conditions = FALSE, updated_at = NOW()`,
          [pgPatientId]
        );

        const result = await pool.query(
          `INSERT INTO patient_conditions (patient_id, condition, ml_profile, source, verification_status, condition_details, diagnosed_notes, verified_by, verified_at)
           VALUES ($1::uuid, $2, $3::jsonb, $4, $4, $5::jsonb, $6, $7, $8)
           ON CONFLICT (patient_id, condition)
           DO UPDATE SET
             ml_profile = COALESCE(EXCLUDED.ml_profile, patient_conditions.ml_profile),
             condition_details = COALESCE(EXCLUDED.condition_details, patient_conditions.condition_details),
             diagnosed_notes = COALESCE(EXCLUDED.diagnosed_notes, patient_conditions.diagnosed_notes)
           RETURNING *`,
          [
            pgPatientId,
            condition,
            mlProfile ? JSON.stringify(mlProfile) : null,
            source,
            conditionDetails ? JSON.stringify(conditionDetails) : null,
            diagnosedNotes || null,
            requester.role === "doctor" ? requester.name : null,
            requester.role === "doctor" ? new Date().toISOString() : null,
          ]
        );
        return res.status(201).json({
          message: "Condition saved successfully",
          condition: result.rows[0],
        });
      } catch (err) {
        console.warn("PG condition insert failed, using mock:", err);
      }
    }

    const profile = mockProfiles.find((p) => p.patient_id === targetPatientId);
    if (profile) {
      profile.has_no_diagnosed_conditions = false;
      profile.updated_at = new Date().toISOString();
    }

    const existingIdx = mockConditions.findIndex(
      (c) => c.patient_id === targetPatientId && c.condition === condition
    );

    if (existingIdx >= 0) {
      if (mlProfile) mockConditions[existingIdx].ml_profile = mlProfile;
      if (conditionDetails) mockConditions[existingIdx].condition_details = conditionDetails;
      if (diagnosedNotes) mockConditions[existingIdx].diagnosed_notes = diagnosedNotes;
      return res.status(201).json({
        message: "Condition updated successfully",
        condition: mockConditions[existingIdx],
      });
    }

    const newCond: PatientCondition = {
      id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      patient_id: targetPatientId,
      condition,
      ml_profile: mlProfile || null,
      source,
      verification_status: source,
      condition_details: conditionDetails || null,
      diagnosed_notes: diagnosedNotes || null,
      verified_by: requester.role === "doctor" ? requester.name : null,
      verified_at: requester.role === "doctor" ? new Date().toISOString() : null,
      created_at: new Date().toISOString(),
    };
    mockConditions.push(newCond);

    return res.status(201).json({
      message: "Condition added successfully",
      condition: newCond,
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

    if (!useMockDb && pool) {
      try {
        const pgPatientId = normalizePatientIdForQuery(targetPatientId);
        await pool.query(
          "DELETE FROM patient_conditions WHERE patient_id::text = $1 AND LOWER(condition) = LOWER($2)",
          [pgPatientId, condition]
        );
        return res.json({ message: "Condition removed" });
      } catch (err) {
        console.warn("PG deletePatientCondition fallback:", err);
      }
    }

    const idx = mockConditions.findIndex(
      (c) =>
        c.patient_id === targetPatientId &&
        c.condition.toLowerCase() === condition.toLowerCase()
    );
    if (idx >= 0) {
      mockConditions.splice(idx, 1);
    }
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

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `UPDATE patient_conditions
           SET verification_status = $1,
               source = $1,
               verified_by = $2,
               verified_at = $3,
               diagnosed_notes = COALESCE($4, diagnosed_notes)
           WHERE id::text = $5
           RETURNING *`,
          [status, status === "doctor_verified" ? verifier : null, verifiedAt, clinicalNote || null, conditionId]
        );
        if (result.rows.length > 0) {
          return res.json({
            message: "Condition verification updated",
            condition: result.rows[0],
          });
        }
      } catch (err) {
        console.warn("PG verifyPatientCondition fallback:", err);
      }
    }

    const cond = mockConditions.find((c) => c.id === conditionId);
    if (!cond) {
      return res.status(404).json({ message: "Condition record not found" });
    }

    cond.verification_status = status;
    cond.source = status;
    cond.verified_by = status === "doctor_verified" ? verifier : null;
    cond.verified_at = verifiedAt;
    if (clinicalNote) cond.diagnosed_notes = clinicalNote;

    return res.json({
      message: "Condition verification updated",
      condition: cond,
    });
  } catch (error) {
    console.error("Verify condition error:", error);
    return res.status(500).json({ message: "Failed to update verification status" });
  }
}
