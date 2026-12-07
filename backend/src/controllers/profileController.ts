import crypto from "crypto";
import type { Response } from "express";
import {
  getDb,
  normalizePatientIdForQuery,
  parseJsonColumn,
  runInTransaction,
} from "../config/db.js";
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";
import type {
  PatientCondition,
  PatientDemographics,
  PatientProfile,
} from "../models/types.js";
import { evaluateHealthReading } from "../services/mlService.js";

const CANONICAL_CONDITIONS: Record<string, string> = {
  diabetes: "diabetes",
  hypertension: "hypertension",
  heart_disease: "heart_disease",
  "heart disease": "heart_disease",
  asthma: "asthma",
  copd: "COPD",
  ckd: "CKD",
  obesity: "obesity",
  thyroid: "thyroid",
  other: "other",
};

function normalizeConditionKey(raw: string): string | null {
  const key = raw.trim().toLowerCase();
  return CANONICAL_CONDITIONS[key] || null;
}

function defaultProfile(patientId: string): PatientProfile {
  return {
    patient_id: patientId,
    onboarding_completed: false,
    has_no_diagnosed_conditions: false,
    demographics: {},
    general_notes: null,
    updated_at: new Date().toISOString(),
  };
}

function hydrateProfileRow(row: any, fallbackPatientId: string): PatientProfile {
  if (!row) return defaultProfile(fallbackPatientId);
  return {
    patient_id: String(row.patient_id),
    onboarding_completed: Boolean(row.onboarding_completed),
    has_no_diagnosed_conditions: Boolean(row.has_no_diagnosed_conditions),
    demographics: parseJsonColumn<PatientDemographics>(row.demographics, {}),
    general_notes: row.general_notes ?? null,
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
}

function hydrateConditionRow(row: any): PatientCondition {
  return {
    ...row,
    ml_profile: parseJsonColumn(row.ml_profile, null),
    condition_details: parseJsonColumn(row.condition_details, null),
  };
}

function fetchPatientConditions(patientId: string): PatientCondition[] {
  const db = getDb();
  const normalized = normalizePatientIdForQuery(patientId);
  const rows = db
    .prepare(
      `SELECT id, patient_id, condition, ml_profile, source, verification_status,
              condition_details, diagnosed_notes, verified_by, verified_at, created_at
       FROM patient_conditions
       WHERE patient_id = ? OR patient_id = ?
       ORDER BY created_at ASC`
    )
    .all(patientId, normalized);
  return rows.map(hydrateConditionRow);
}

function fetchPatientProfileRow(patientId: string): PatientProfile {
  const db = getDb();
  const normalized = normalizePatientIdForQuery(patientId);
  const row = db
    .prepare(
      `SELECT patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
       FROM patient_profiles
       WHERE patient_id = ? OR patient_id = ?
       LIMIT 1`
    )
    .get(patientId, normalized);
  return hydrateProfileRow(row, normalized);
}

export async function getMyProfile(req: AuthenticatedRequest, res: Response) {
  try {
    const patientId = req.authUser!.id;
    const profile = fetchPatientProfileRow(patientId);
    const conditions = fetchPatientConditions(patientId);
    return res.json({ profile, conditions });
  } catch (error) {
    console.error("getMyProfile error:", error);
    return res.status(500).json({ message: "Failed to load patient profile" });
  }
}

export async function getPatientProfileById(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const db = getDb();
    const normalized = normalizePatientIdForQuery(patientId);

    const profile = fetchPatientProfileRow(patientId);
    const conditions = fetchPatientConditions(patientId);
    const patientInfo =
      (db
        .prepare("SELECT id, name, email FROM users WHERE id = ? OR id = ? LIMIT 1")
        .get(patientId, normalized) as { id: string; name: string; email: string } | undefined) ||
      null;

    return res.json({
      patient: patientInfo,
      profile,
      conditions,
    });
  } catch (error) {
    console.error("getPatientProfileById error:", error);
    return res.status(500).json({ message: "Failed to load patient profile" });
  }
}

export async function savePatientProfile(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const rawTargetId =
      requester.role === "patient"
        ? requester.id
        : String(req.body.patientId || requester.id);

    const db = getDb();
    const normalizedTarget = normalizePatientIdForQuery(rawTargetId);
    const patientUser = db
      .prepare("SELECT id FROM users WHERE id = ? OR id = ? LIMIT 1")
      .get(rawTargetId, normalizedTarget) as { id: string } | undefined;

    if (!patientUser) {
      return res.status(404).json({ message: "Target patient account not found" });
    }
    const targetPatientId = patientUser.id;

    const hasNoDiagnosedConditions = Boolean(req.body.hasNoDiagnosedConditions);
    const rawConditions: Array<{
      condition: string;
      details?: Record<string, any>;
      notes?: string;
    }> = Array.isArray(req.body.selectedConditions) ? req.body.selectedConditions : [];

    if (hasNoDiagnosedConditions && rawConditions.length > 0) {
      return res.status(400).json({
        message:
          "Mutual exclusivity violation: clear diagnosed conditions when selecting 'No diagnosed condition'.",
      });
    }

    if (!hasNoDiagnosedConditions && rawConditions.length === 0) {
      return res.status(400).json({
        message:
          "Select at least one diagnosed condition or choose 'No diagnosed condition'.",
      });
    }

    const deduped = new Map<
      string,
      { condition: string; details: Record<string, any>; notes: string | null }
    >();
    for (const entry of rawConditions) {
      const rawName = typeof entry === "string" ? entry : entry?.condition;
      if (!rawName) continue;
      const canonical = normalizeConditionKey(rawName);
      if (!canonical) {
        return res.status(400).json({ message: `Unsupported condition: ${rawName}` });
      }
      const details = typeof entry === "object" && entry?.details ? entry.details : {};
      const notes =
        typeof entry === "object" && entry?.notes ? String(entry.notes).trim() : null;
      if (canonical === "other" && !String(details.custom_name || "").trim()) {
        return res.status(400).json({
          message: "Please specify the name of your 'Other' diagnosed condition.",
        });
      }
      deduped.set(canonical.toLowerCase(), { condition: canonical, details, notes });
    }

    const rawDemo = (req.body.demographics || {}) as Record<string, any>;
    const demographics: PatientDemographics = {
      age:
        rawDemo.age !== undefined && rawDemo.age !== "" && !Number.isNaN(Number(rawDemo.age))
          ? Number(rawDemo.age)
          : null,
      biological_sex:
        rawDemo.biological_sex === "Male" ||
        rawDemo.biological_sex === "Female" ||
        rawDemo.biological_sex === "Other"
          ? rawDemo.biological_sex
          : "",
      smoking_history:
        rawDemo.smoking_history === "never" ||
        rawDemo.smoking_history === "former" ||
        rawDemo.smoking_history === "current" ||
        rawDemo.smoking_history === "No Info"
          ? rawDemo.smoking_history
          : "",
      height_cm:
        rawDemo.height_cm !== undefined &&
        rawDemo.height_cm !== "" &&
        !Number.isNaN(Number(rawDemo.height_cm))
          ? Number(rawDemo.height_cm)
          : null,
      weight_kg:
        rawDemo.weight_kg !== undefined &&
        rawDemo.weight_kg !== "" &&
        !Number.isNaN(Number(rawDemo.weight_kg))
          ? Number(rawDemo.weight_kg)
          : null,
    };

    const generalNotes = req.body.generalNotes
      ? String(req.body.generalNotes).trim()
      : null;

    const initialReadings: Array<{
      condition: string;
      readings: Record<string, string | number>;
    }> = Array.isArray(req.body.initialReadings) ? req.body.initialReadings : [];

    // Evaluate all initial readings asynchronously before opening the synchronous SQLite transaction
    const evaluatedInitials: Array<{
      condKey: string;
      cleanReadings: Record<string, string>;
      evalRes: Awaited<ReturnType<typeof evaluateHealthReading>>;
    }> = [];

    for (const entry of initialReadings) {
      const cleanReadings: Record<string, string> = {};
      Object.entries(entry.readings || {}).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          cleanReadings[k] = String(v).trim();
        }
      });
      if (Object.keys(cleanReadings).length === 0) continue;

      const condKey =
        entry.condition === "general"
          ? "general"
          : normalizeConditionKey(entry.condition) || entry.condition;

      const evalRes = await evaluateHealthReading(condKey, cleanReadings, demographics);
      evaluatedInitials.push({ condKey, cleanReadings, evalRes });
    }

    const now = new Date().toISOString();
    const desiredKeys = new Set(Array.from(deduped.keys()));

    const savedProfileRow = runInTransaction((txDb) => {
      txDb
        .prepare(
          `INSERT INTO patient_profiles (
            patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
          ) VALUES (?, 1, ?, ?, ?, ?)
          ON CONFLICT (patient_id) DO UPDATE SET
            onboarding_completed = 1,
            has_no_diagnosed_conditions = excluded.has_no_diagnosed_conditions,
            demographics = excluded.demographics,
            general_notes = excluded.general_notes,
            updated_at = excluded.updated_at`
        )
        .run(
          targetPatientId,
          hasNoDiagnosedConditions ? 1 : 0,
          JSON.stringify(demographics),
          generalNotes,
          now
        );

      const existingConds = txDb
        .prepare(
          "SELECT id, condition, verification_status FROM patient_conditions WHERE patient_id = ?"
        )
        .all(targetPatientId) as Array<{
        id: string;
        condition: string;
        verification_status: string;
      }>;

      for (const existing of existingConds) {
        if (
          !desiredKeys.has(String(existing.condition).toLowerCase()) &&
          existing.verification_status !== "doctor_verified"
        ) {
          txDb.prepare("DELETE FROM patient_conditions WHERE id = ?").run(existing.id);
        }
      }

      if (hasNoDiagnosedConditions) {
        txDb
          .prepare(
            "DELETE FROM patient_conditions WHERE patient_id = ? AND verification_status != 'doctor_verified'"
          )
          .run(targetPatientId);
      } else {
        const upsertCond = txDb.prepare(
          `INSERT INTO patient_conditions (
            id, patient_id, condition, source, verification_status, condition_details, diagnosed_notes, created_at
          ) VALUES (?, ?, ?, 'patient_reported', 'patient_reported', ?, ?, ?)
          ON CONFLICT (patient_id, condition) DO UPDATE SET
            condition_details = excluded.condition_details,
            diagnosed_notes = COALESCE(excluded.diagnosed_notes, patient_conditions.diagnosed_notes)`
        );
        for (const item of deduped.values()) {
          upsertCond.run(
            crypto.randomUUID(),
            targetPatientId,
            item.condition,
            JSON.stringify(item.details || {}),
            item.notes,
            now
          );
        }
      }

      const insertReading = txDb.prepare(
        `INSERT INTO health_readings (
          id, patient_id, condition, readings, risk_level, risk_summary, missing_fields, evaluation_source, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertObs = txDb.prepare(
        `INSERT INTO fhir_observations (id, patient_id, resource_type, fhir_resource, created_at)
         VALUES (?, ?, ?, ?, ?)`
      );

      for (const item of evaluatedInitials) {
        const missingFields =
          "missingFields" in item.evalRes ? JSON.stringify(item.evalRes.missingFields) : null;
        insertReading.run(
          `reading-${crypto.randomUUID().slice(0, 8)}`,
          targetPatientId,
          item.condKey,
          JSON.stringify(item.cleanReadings),
          item.evalRes.risk,
          item.evalRes.message || null,
          missingFields,
          item.evalRes.source,
          now
        );

        if (item.cleanReadings.systolic && item.cleanReadings.diastolic) {
          const bpObservation = {
            resourceType: "Observation",
            status: "final",
            code: { text: "Blood Pressure" },
            subject: { reference: `Patient/${targetPatientId}` },
            component: [
              {
                code: { text: "Systolic BP" },
                valueQuantity: { value: Number(item.cleanReadings.systolic), unit: "mmHg" },
              },
              {
                code: { text: "Diastolic BP" },
                valueQuantity: { value: Number(item.cleanReadings.diastolic), unit: "mmHg" },
              },
            ],
            effectiveDateTime: now,
          };
          insertObs.run(
            crypto.randomUUID(),
            targetPatientId,
            "Observation",
            JSON.stringify(bpObservation),
            now
          );
        }
      }

      return txDb
        .prepare("SELECT * FROM patient_profiles WHERE patient_id = ? LIMIT 1")
        .get(targetPatientId);
    });

    const updatedConditions = fetchPatientConditions(targetPatientId);
    return res.json({
      message: "Patient health profile saved successfully",
      onboardingCompleted: true,
      profile: hydrateProfileRow(savedProfileRow, targetPatientId),
      conditions: updatedConditions,
    });
  } catch (error) {
    console.error("savePatientProfile error:", error);
    return res.status(500).json({ message: "Failed to save patient profile" });
  }
}

export async function listDoctorPatients(_req: AuthenticatedRequest, res: Response) {
  try {
    const db = getDb();
    const usersRows = db
      .prepare("SELECT id, name, email, created_at FROM users WHERE role = 'patient' ORDER BY created_at DESC")
      .all() as Array<{ id: string; name: string; email: string }>;
    const profilesRows = db.prepare("SELECT * FROM patient_profiles").all();
    const condsRows = db.prepare("SELECT * FROM patient_conditions ORDER BY created_at ASC").all();
    const readingsRows = db
      .prepare("SELECT * FROM health_readings ORDER BY recorded_at DESC")
      .all();

    const patients = usersRows.map((u) => {
      const uid = String(u.id);
      const profRow = profilesRows.find((p: any) => idsMatch(String(p.patient_id), uid));
      const profile = hydrateProfileRow(profRow, uid);
      const conditions = condsRows
        .filter((c: any) => idsMatch(String(c.patient_id), uid))
        .map(hydrateConditionRow);
      const patReadings = readingsRows
        .filter((r: any) => idsMatch(String(r.patient_id), uid))
        .map((r: any) => ({
          ...r,
          readings: parseJsonColumn(r.readings, {}),
          missing_fields: parseJsonColumn(r.missing_fields, null),
        }));

      return {
        id: uid,
        name: u.name,
        email: u.email,
        profile,
        conditions,
        readingCount: patReadings.length,
        latestReading: patReadings[0] || null,
      };
    });

    return res.json(patients);
  } catch (error) {
    console.error("listDoctorPatients error:", error);
    return res.status(500).json({ message: "Failed to fetch patients" });
  }
}
