import crypto from "crypto";
import type { Response } from "express";
import {
  DatabaseNotConfiguredError,
  normalizePatientIdForQuery,
  parseJsonColumn,
  queryAll,
  queryOne,
  toIsoString,
  withTransaction,
} from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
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

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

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
    updated_at: row.updated_at ? toIsoString(row.updated_at) : new Date().toISOString(),
  };
}

function hydrateConditionRow(row: any): PatientCondition {
  return {
    ...row,
    ml_profile: parseJsonColumn(row.ml_profile, null),
    condition_details: parseJsonColumn(row.condition_details, null),
    verified_at: row.verified_at ? toIsoString(row.verified_at) : null,
    created_at: row.created_at ? toIsoString(row.created_at) : row.created_at,
  };
}

async function fetchPatientConditions(patientId: string): Promise<PatientCondition[]> {
  const normalized = normalizePatientIdForQuery(patientId);
  const rows = await queryAll(
    `SELECT id, patient_id, condition, ml_profile, source, verification_status,
            condition_details, diagnosed_notes, verified_by, verified_at, created_at
     FROM public.patient_conditions
     WHERE patient_id::text = $1 OR patient_id::text = $2
     ORDER BY created_at ASC`,
    [patientId, normalized]
  );
  return rows.map(hydrateConditionRow);
}

async function fetchPatientProfileRow(patientId: string): Promise<PatientProfile> {
  const normalized = normalizePatientIdForQuery(patientId);
  const row = await queryOne(
    `SELECT patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
     FROM public.patient_profiles
     WHERE patient_id::text = $1 OR patient_id::text = $2
     LIMIT 1`,
    [patientId, normalized]
  );
  return hydrateProfileRow(row, normalized);
}

export async function getMyProfile(req: AuthenticatedRequest, res: Response) {
  try {
    const patientId = req.authUser!.id;
    const [profile, conditions] = await Promise.all([
      fetchPatientProfileRow(patientId),
      fetchPatientConditions(patientId),
    ]);
    return res.json({ profile, conditions });
  } catch (error) {
    return sendDbError(res, error, "Failed to load patient profile", "getMyProfile error:");
  }
}

export async function getPatientProfileById(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const normalized = normalizePatientIdForQuery(patientId);

    const [profile, conditions, patientInfo] = await Promise.all([
      fetchPatientProfileRow(patientId),
      fetchPatientConditions(patientId),
      queryOne<{ id: string; name: string; email: string }>(
        "SELECT id, name, email FROM public.users WHERE (id::text = $1 OR id::text = $2) AND role = 'patient' LIMIT 1",
        [patientId, normalized]
      ),
    ]);

    return res.json({
      patient: patientInfo,
      profile,
      conditions,
    });
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to load patient profile",
      "getPatientProfileById error:"
    );
  }
}

export async function savePatientProfile(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const rawTargetId =
      requester.role === "patient"
        ? requester.id
        : String(req.body.patientId || requester.id);

    const normalizedTarget = normalizePatientIdForQuery(rawTargetId);
    const patientUser = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE (id::text = $1 OR id::text = $2) AND role = 'patient' LIMIT 1",
      [rawTargetId, normalizedTarget]
    );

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

    const savedProfileRow = await withTransaction(async (client) => {
      const profRes = await client.query(
        `INSERT INTO public.patient_profiles (
          patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
        ) VALUES ($1, TRUE, $2, $3::jsonb, $4, $5)
        ON CONFLICT (patient_id) DO UPDATE SET
          onboarding_completed = TRUE,
          has_no_diagnosed_conditions = EXCLUDED.has_no_diagnosed_conditions,
          demographics = EXCLUDED.demographics,
          general_notes = EXCLUDED.general_notes,
          updated_at = EXCLUDED.updated_at
        RETURNING *`,
        [
          targetPatientId,
          hasNoDiagnosedConditions,
          JSON.stringify(demographics),
          generalNotes,
          now,
        ]
      );

      const existingCondsRes = await client.query<{
        id: string;
        condition: string;
        verification_status: string;
      }>(
        "SELECT id, condition, verification_status FROM public.patient_conditions WHERE patient_id = $1",
        [targetPatientId]
      );

      for (const existing of existingCondsRes.rows) {
        if (
          !desiredKeys.has(String(existing.condition).toLowerCase()) &&
          existing.verification_status !== "doctor_verified"
        ) {
          await client.query("DELETE FROM public.patient_conditions WHERE id = $1", [existing.id]);
        }
      }

      if (hasNoDiagnosedConditions) {
        await client.query(
          "DELETE FROM public.patient_conditions WHERE patient_id = $1 AND verification_status != 'doctor_verified'",
          [targetPatientId]
        );
      } else {
        for (const item of deduped.values()) {
          await client.query(
            `INSERT INTO public.patient_conditions (
              id, patient_id, condition, source, verification_status, condition_details, diagnosed_notes, created_at
            ) VALUES ($1, $2, $3, 'patient_reported', 'patient_reported', $4::jsonb, $5, $6)
            ON CONFLICT (patient_id, condition) DO UPDATE SET
              condition_details = EXCLUDED.condition_details,
              diagnosed_notes = COALESCE(EXCLUDED.diagnosed_notes, public.patient_conditions.diagnosed_notes)`,
            [
              crypto.randomUUID(),
              targetPatientId,
              item.condition,
              JSON.stringify(item.details || {}),
              item.notes,
              now,
            ]
          );
        }
      }

      for (const item of evaluatedInitials) {
        const missingFields =
          "missingFields" in item.evalRes ? JSON.stringify(item.evalRes.missingFields) : null;
        await client.query(
          `INSERT INTO public.health_readings (
            id, patient_id, condition, readings, risk_level, risk_summary, missing_fields, evaluation_source, recorded_at
          ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, $9)`,
          [
            crypto.randomUUID(),
            targetPatientId,
            item.condKey,
            JSON.stringify(item.cleanReadings),
            item.evalRes.risk,
            item.evalRes.message || null,
            missingFields,
            item.evalRes.source,
            now,
          ]
        );

        if (item.cleanReadings.systolic && item.cleanReadings.diastolic) {
          const bpObservation = {
            resourceType: "Observation",
            status: "final",
            category: [
              {
                coding: [
                  {
                    system: "http://terminology.hl7.org/CodeSystem/observation-category",
                    code: "vital-signs",
                    display: "Vital Signs",
                  },
                ],
              },
            ],
            code: {
              coding: [
                {
                  system: "http://loinc.org",
                  code: "85354-9",
                  display: "Blood pressure panel with all children optional",
                },
              ],
              text: "Blood Pressure",
            },
            subject: { reference: `Patient/${targetPatientId}` },
            effectiveDateTime: now,
            component: [
              {
                code: {
                  coding: [
                    {
                      system: "http://loinc.org",
                      code: "8480-6",
                      display: "Systolic blood pressure",
                    },
                  ],
                  text: "Systolic BP",
                },
                valueQuantity: {
                  value: Number(item.cleanReadings.systolic),
                  unit: "mmHg",
                  system: "http://unitsofmeasure.org",
                  code: "mm[Hg]",
                },
              },
              {
                code: {
                  coding: [
                    {
                      system: "http://loinc.org",
                      code: "8462-4",
                      display: "Diastolic blood pressure",
                    },
                  ],
                  text: "Diastolic BP",
                },
                valueQuantity: {
                  value: Number(item.cleanReadings.diastolic),
                  unit: "mmHg",
                  system: "http://unitsofmeasure.org",
                  code: "mm[Hg]",
                },
              },
            ],
          };
          await client.query(
            `INSERT INTO public.fhir_observations (id, patient_id, resource_type, fhir_resource, created_at)
             VALUES ($1, $2, 'Observation', $3::jsonb, $4)`,
            [crypto.randomUUID(), targetPatientId, JSON.stringify(bpObservation), now]
          );
        }
      }

      return profRes.rows[0];
    });

    const updatedConditions = await fetchPatientConditions(targetPatientId);
    return res.json({
      message: "Patient health profile saved successfully",
      onboardingCompleted: true,
      profile: hydrateProfileRow(savedProfileRow, targetPatientId),
      conditions: updatedConditions,
    });
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to save patient profile",
      "savePatientProfile error:"
    );
  }
}

export async function listDoctorPatients(_req: AuthenticatedRequest, res: Response) {
  try {
    const [usersRows, profilesRows, condsRows, readingsRows] = await Promise.all([
      queryAll<{ id: string; name: string; email: string }>(
        "SELECT id, name, email, created_at FROM public.users WHERE role = 'patient' ORDER BY created_at DESC"
      ),
      queryAll<any>("SELECT * FROM public.patient_profiles"),
      queryAll<any>("SELECT * FROM public.patient_conditions ORDER BY created_at ASC"),
      queryAll<any>("SELECT * FROM public.health_readings ORDER BY recorded_at DESC"),
    ]);

    const profileMap = new Map<string, any>();
    for (const p of profilesRows) {
      profileMap.set(normalizePatientIdForQuery(String(p.patient_id)), p);
    }

    const condMap = new Map<string, PatientCondition[]>();
    for (const c of condsRows) {
      const key = normalizePatientIdForQuery(String(c.patient_id));
      const list = condMap.get(key) || [];
      list.push(hydrateConditionRow(c));
      condMap.set(key, list);
    }

    const readingCountMap = new Map<string, number>();
    const latestReadingMap = new Map<string, any>();
    for (const r of readingsRows) {
      const key = normalizePatientIdForQuery(String(r.patient_id));
      readingCountMap.set(key, (readingCountMap.get(key) || 0) + 1);
      if (!latestReadingMap.has(key)) {
        latestReadingMap.set(key, {
          ...r,
          readings: parseJsonColumn(r.readings, {}),
          missing_fields: parseJsonColumn(r.missing_fields, null),
          recorded_at: r.recorded_at ? toIsoString(r.recorded_at) : r.recorded_at,
        });
      }
    }

    const patients = usersRows.map((u) => {
      const uid = String(u.id);
      const normKey = normalizePatientIdForQuery(uid);
      return {
        id: uid,
        name: u.name,
        email: u.email,
        profile: hydrateProfileRow(profileMap.get(normKey), uid),
        conditions: condMap.get(normKey) || [],
        readingCount: readingCountMap.get(normKey) || 0,
        latestReading: latestReadingMap.get(normKey) || null,
      };
    });

    return res.json(patients);
  } catch (error) {
    return sendDbError(res, error, "Failed to fetch patients", "listDoctorPatients error:");
  }
}
