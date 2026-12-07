import type { Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import {
  mockConditions,
  mockObservations,
  mockProfiles,
  mockReadings,
  mockUsers,
} from "../models/mockStore.js";
import type {
  PatientCondition,
  PatientDemographics,
  PatientProfile,
} from "../models/types.js";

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

async function fetchPatientConditions(patientId: string): Promise<PatientCondition[]> {
  if (!useMockDb && pool) {
    try {
      const normalized = normalizePatientIdForQuery(patientId);
      const res = await pool.query(
        `SELECT id, patient_id, condition, ml_profile, source, verification_status,
                condition_details, diagnosed_notes, verified_by, verified_at, created_at
         FROM patient_conditions
         WHERE patient_id::text = $1 OR patient_id::text = $2
         ORDER BY created_at ASC`,
        [patientId, normalized]
      );
      return res.rows;
    } catch (err) {
      console.warn("PG fetchPatientConditions fallback:", err);
    }
  }
  return mockConditions.filter((c) => c.patient_id === patientId);
}

async function fetchPatientProfileRow(patientId: string): Promise<PatientProfile> {
  if (!useMockDb && pool) {
    try {
      const normalized = normalizePatientIdForQuery(patientId);
      const res = await pool.query(
        `SELECT patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
         FROM patient_profiles
         WHERE patient_id = $1 OR patient_id = $2
         LIMIT 1`,
        [patientId, normalized]
      );
      if (res.rows.length > 0) {
        return res.rows[0];
      }
      return defaultProfile(patientId);
    } catch (err) {
      console.warn("PG fetchPatientProfileRow fallback:", err);
    }
  }
  return (
    mockProfiles.find((p) => p.patient_id === patientId) || defaultProfile(patientId)
  );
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
    console.error("getMyProfile error:", error);
    return res.status(500).json({ message: "Failed to load patient profile" });
  }
}

export async function getPatientProfileById(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const [profile, conditions] = await Promise.all([
      fetchPatientProfileRow(patientId),
      fetchPatientConditions(patientId),
    ]);

    let patientInfo: { id: string; name: string; email: string } | null = null;
    if (!useMockDb && pool) {
      try {
        const normalized = normalizePatientIdForQuery(patientId);
        const uRes = await pool.query(
          "SELECT id, name, email FROM users WHERE id::text = $1 OR id::text = $2 LIMIT 1",
          [patientId, normalized]
        );
        if (uRes.rows[0]) {
          patientInfo = uRes.rows[0];
        }
      } catch {
        // Fallback to mockUsers below
      }
    }
    if (!patientInfo) {
      const u = mockUsers.find((m) => m.id === patientId);
      if (u) patientInfo = { id: u.id, name: u.name, email: u.email };
    }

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
    const targetPatientId =
      requester.role === "patient"
        ? requester.id
        : String(req.body.patientId || requester.id);

    const hasNoDiagnosedConditions = Boolean(req.body.hasNoDiagnosedConditions);
    const rawConditions: Array<{
      condition: string;
      details?: Record<string, any>;
      notes?: string;
    }> = Array.isArray(req.body.selectedConditions) ? req.body.selectedConditions : [];

    // Enforce mutual exclusivity between "No diagnosed condition" and diagnosed conditions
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

    // Deduplicate and validate conditions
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

    const now = new Date().toISOString();

    if (!useMockDb && pool) {
      try {
        const pgPatientId = normalizePatientIdForQuery(targetPatientId);

        const profRes = await pool.query(
          `INSERT INTO patient_profiles (patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at)
           VALUES ($1, TRUE, $2, $3::jsonb, $4, NOW())
           ON CONFLICT (patient_id)
           DO UPDATE SET
             onboarding_completed = TRUE,
             has_no_diagnosed_conditions = EXCLUDED.has_no_diagnosed_conditions,
             demographics = EXCLUDED.demographics,
             general_notes = EXCLUDED.general_notes,
             updated_at = NOW()
           RETURNING *`,
          [
            pgPatientId,
            hasNoDiagnosedConditions,
            JSON.stringify(demographics),
            generalNotes,
          ]
        );

        const existingCondsRes = await pool.query(
          "SELECT id, condition, verification_status, ml_profile FROM patient_conditions WHERE patient_id::text = $1",
          [pgPatientId]
        );

        const desiredKeys = new Set(Array.from(deduped.keys()));

        // Remove unchecked patient-reported conditions (keep doctor_verified unless explicitly replaced)
        for (const existing of existingCondsRes.rows) {
          if (
            !desiredKeys.has(String(existing.condition).toLowerCase()) &&
            existing.verification_status !== "doctor_verified"
          ) {
            await pool.query("DELETE FROM patient_conditions WHERE id = $1", [existing.id]);
          }
        }

        if (hasNoDiagnosedConditions) {
          await pool.query(
            "DELETE FROM patient_conditions WHERE patient_id::text = $1 AND verification_status != 'doctor_verified'",
            [pgPatientId]
          );
        } else {
          for (const item of deduped.values()) {
            await pool.query(
              `INSERT INTO patient_conditions (patient_id, condition, source, verification_status, condition_details, diagnosed_notes, created_at)
               VALUES ($1::uuid, $2, 'patient_reported', 'patient_reported', $3::jsonb, $4, NOW())
               ON CONFLICT (patient_id, condition)
               DO UPDATE SET
                 condition_details = EXCLUDED.condition_details,
                 diagnosed_notes = COALESCE(EXCLUDED.diagnosed_notes, patient_conditions.diagnosed_notes)`,
              [
                pgPatientId,
                item.condition,
                JSON.stringify(item.details || {}),
                item.notes,
              ]
            );
          }
        }

        // Persist optional baseline readings ONLY when patient actually entered measurements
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

          await pool.query(
            `INSERT INTO health_readings (patient_id, condition, readings)
             VALUES ($1::uuid, $2, $3::jsonb)`,
            [pgPatientId, condKey, JSON.stringify(cleanReadings)]
          );
        }

        const updatedConditions = await fetchPatientConditions(targetPatientId);
        return res.json({
          message: "Patient health profile saved successfully",
          onboardingCompleted: true,
          profile: profRes.rows[0],
          conditions: updatedConditions,
        });
      } catch (err) {
        console.warn("PG savePatientProfile fallback:", err);
      }
    }

    // Mock store persistence
    const existingIdx = mockProfiles.findIndex((p) => p.patient_id === targetPatientId);
    const savedProfile: PatientProfile = {
      patient_id: targetPatientId,
      onboarding_completed: true,
      has_no_diagnosed_conditions: hasNoDiagnosedConditions,
      demographics,
      general_notes: generalNotes,
      updated_at: now,
    };
    if (existingIdx >= 0) {
      mockProfiles[existingIdx] = savedProfile;
    } else {
      mockProfiles.push(savedProfile);
    }

    const desiredKeys = new Set(Array.from(deduped.keys()));
    for (let i = mockConditions.length - 1; i >= 0; i--) {
      const c = mockConditions[i];
      if (
        c.patient_id === targetPatientId &&
        (hasNoDiagnosedConditions || !desiredKeys.has(c.condition.toLowerCase())) &&
        c.verification_status !== "doctor_verified"
      ) {
        mockConditions.splice(i, 1);
      }
    }

    if (!hasNoDiagnosedConditions) {
      for (const item of deduped.values()) {
        const idx = mockConditions.findIndex(
          (c) =>
            c.patient_id === targetPatientId &&
            c.condition.toLowerCase() === item.condition.toLowerCase()
        );
        if (idx >= 0) {
          mockConditions[idx].condition_details = item.details;
          if (item.notes) mockConditions[idx].diagnosed_notes = item.notes;
        } else {
          mockConditions.push({
            id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            patient_id: targetPatientId,
            condition: item.condition,
            ml_profile: null,
            source: "patient_reported",
            verification_status: "patient_reported",
            condition_details: item.details,
            diagnosed_notes: item.notes,
            verified_by: null,
            verified_at: null,
            created_at: now,
          });
        }
      }
    }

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

      mockReadings.unshift({
        id: `reading-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        patient_id: targetPatientId,
        condition: condKey,
        readings: cleanReadings,
        recorded_at: now,
      });

      if (cleanReadings.systolic && cleanReadings.diastolic) {
        mockObservations.unshift({
          id: `obs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          patient_id: targetPatientId,
          resource_type: "Observation",
          fhir_resource: {
            resourceType: "Observation",
            status: "final",
            code: { text: "Blood Pressure" },
            subject: { reference: `Patient/${targetPatientId}` },
            component: [
              { code: { text: "Systolic BP" }, valueQuantity: { value: Number(cleanReadings.systolic), unit: "mmHg" } },
              { code: { text: "Diastolic BP" }, valueQuantity: { value: Number(cleanReadings.diastolic), unit: "mmHg" } },
            ],
            effectiveDateTime: now,
          },
          created_at: now,
        });
      }
    }

    const updatedConditions = mockConditions.filter((c) => c.patient_id === targetPatientId);
    return res.json({
      message: "Patient health profile saved successfully",
      onboardingCompleted: true,
      profile: savedProfile,
      conditions: updatedConditions,
    });
  } catch (error) {
    console.error("savePatientProfile error:", error);
    return res.status(500).json({ message: "Failed to save patient profile" });
  }
}

export async function listDoctorPatients(_req: AuthenticatedRequest, res: Response) {
  try {
    if (!useMockDb && pool) {
      try {
        const usersRes = await pool.query(
          "SELECT id, name, email, created_at FROM users WHERE role = 'patient' ORDER BY created_at DESC"
        );
        const profilesRes = await pool.query("SELECT * FROM patient_profiles");
        const condsRes = await pool.query("SELECT * FROM patient_conditions ORDER BY created_at ASC");
        const readingsRes = await pool.query(
          "SELECT * FROM health_readings ORDER BY recorded_at DESC"
        );

        const patients = usersRes.rows.map((u: any) => {
          const uid = String(u.id);
          const profile =
            profilesRes.rows.find((p: any) => String(p.patient_id) === uid) || defaultProfile(uid);
          const conditions = condsRes.rows.filter((c: any) => String(c.patient_id) === uid);
          const patReadings = readingsRes.rows.filter((r: any) => String(r.patient_id) === uid);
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
      } catch (err) {
        console.warn("PG listDoctorPatients fallback:", err);
      }
    }

    const patients = mockUsers
      .filter((u) => u.role === "patient")
      .map((u) => {
        const profile =
          mockProfiles.find((p) => p.patient_id === u.id) || defaultProfile(u.id);
        const conditions = mockConditions.filter((c) => c.patient_id === u.id);
        const patReadings = mockReadings.filter((r) => r.patient_id === u.id);
        return {
          id: u.id,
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
