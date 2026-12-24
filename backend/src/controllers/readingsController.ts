import crypto from "crypto";
import type { Response } from "express";
import {
  DatabaseNotConfiguredError,
  normalizePatientIdForQuery,
  parseJsonColumn,
  queryAll,
  queryOne,
  toIsoString,
} from "../config/db.js";
import { type AuthenticatedRequest } from "../middleware/auth.js";
import type { HealthReading } from "../models/types.js";
import {
  MlValidationError,
  evaluateHealthReading,
  evaluateUnifiedLocal,
} from "../services/mlService.js";

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  if (error instanceof MlValidationError) {
    return res.status(400).json({
      message: error.message,
      missing: error.missing,
      invalid: error.invalid,
    });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

async function loadPatientDemographics(patientId: string): Promise<Record<string, any>> {
  const normalized = normalizePatientIdForQuery(patientId);
  const row = await queryOne<{ demographics?: unknown }>(
    "SELECT demographics FROM public.patient_profiles WHERE patient_id::text = $1 OR patient_id::text = $2 LIMIT 1",
    [patientId, normalized]
  );
  return row ? parseJsonColumn<Record<string, any>>(row.demographics, {}) : {};
}

function hydrateReadingRow(row: any): HealthReading {
  return {
    ...row,
    readings: parseJsonColumn(row.readings, {}),
    missing_fields: parseJsonColumn(row.missing_fields, null),
    recorded_at: row.recorded_at ? toIsoString(row.recorded_at) : row.recorded_at,
  };
}

function enrichReadingRisk(
  hr: HealthReading,
  demographics: Record<string, any> = {}
): HealthReading {
  if (hr.risk_level && hr.risk_summary) {
    return hr;
  }
  const evalRes = evaluateUnifiedLocal({
    condition: hr.condition,
    readings: hr.readings || {},
    demographics,
  });
  return {
    ...hr,
    risk_level: evalRes.risk,
    risk_summary: evalRes.message,
    missing_fields: "missingFields" in evalRes ? evalRes.missingFields : null,
  };
}

export async function createReading(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const rawTargetId =
      requester.role === "patient"
        ? requester.id
        : String(req.body.patientId || requester.id);
    const { condition, readings } = req.body;

    if (!rawTargetId || !condition || !readings || typeof readings !== "object") {
      return res.status(400).json({ message: "Patient ID, condition and readings are required" });
    }

    const normPatient = normalizePatientIdForQuery(rawTargetId);
    const patientRow = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE (id::text = $1 OR id::text = $2) AND role = 'patient' LIMIT 1",
      [rawTargetId, normPatient]
    );

    if (!patientRow) {
      return res.status(404).json({ message: "Patient account not found" });
    }
    const targetPatientId = patientRow.id;

    const cleanReadings: Record<string, string | number> = {};
    Object.entries(readings).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        cleanReadings[k] = typeof v === "number" ? v : String(v).trim();
      }
    });

    if (Object.keys(cleanReadings).length === 0) {
      return res.status(400).json({ message: "At least one valid vital measurement is required" });
    }

    const [demographics, condRow] = await Promise.all([
      loadPatientDemographics(targetPatientId),
      queryOne<{ ml_profile?: unknown; condition_details?: unknown }>(
        `SELECT ml_profile, condition_details FROM public.patient_conditions
         WHERE patient_id = $1 AND LOWER(condition) = LOWER($2) LIMIT 1`,
        [targetPatientId, String(condition)]
      ),
    ]);

    const mlProfile = condRow
      ? {
          ...parseJsonColumn<Record<string, any>>(condRow.condition_details, {}),
          ...parseJsonColumn<Record<string, any>>(condRow.ml_profile, {}),
        }
      : {};

    const evaluated = await evaluateHealthReading(
      String(condition),
      cleanReadings,
      demographics,
      mlProfile
    );

    const id = crypto.randomUUID();
    const recordedAt = new Date().toISOString();
    const missingFieldsJson =
      "missingFields" in evaluated ? JSON.stringify(evaluated.missingFields) : null;

    const inserted = await queryOne(
      `INSERT INTO public.health_readings (
        id, patient_id, condition, readings, risk_level, risk_summary, missing_fields, evaluation_source, recorded_at
      ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, $9)
      RETURNING *`,
      [
        id,
        targetPatientId,
        String(condition),
        JSON.stringify(cleanReadings),
        evaluated.risk,
        evaluated.message || null,
        missingFieldsJson,
        evaluated.source,
        recordedAt,
      ]
    );

    const reading = hydrateReadingRow(inserted);

    return res.status(201).json({
      message: "Health reading saved successfully",
      reading,
      evaluation: evaluated,
    });
  } catch (error) {
    return sendDbError(res, error, "Failed to save health reading", "Health reading save error:");
  }
}

export async function getPatientReadings(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const normalized = normalizePatientIdForQuery(patientId);
    const [demographics, rows] = await Promise.all([
      loadPatientDemographics(patientId),
      queryAll(
        `SELECT * FROM public.health_readings
         WHERE patient_id::text = $1 OR patient_id::text = $2
         ORDER BY recorded_at DESC`,
        [patientId, normalized]
      ),
    ]);

    return res.json(rows.map((r) => enrichReadingRisk(hydrateReadingRow(r), demographics)));
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to fetch health readings",
      "Fetch health readings error:"
    );
  }
}

export async function getDoctorReadings(_req: AuthenticatedRequest, res: Response) {
  try {
    const rows = await queryAll<any>(
      `SELECT hr.id, hr.patient_id, u.name AS patient_name, hr.condition,
              hr.readings, hr.risk_level, hr.risk_summary, hr.missing_fields,
              hr.evaluation_source, hr.recorded_at,
              pc.ml_profile, pp.demographics
       FROM public.health_readings hr
       JOIN public.users u ON hr.patient_id = u.id
       LEFT JOIN public.patient_conditions pc ON pc.patient_id = hr.patient_id AND LOWER(pc.condition) = LOWER(hr.condition)
       LEFT JOIN public.patient_profiles pp ON pp.patient_id = hr.patient_id
       ORDER BY hr.recorded_at DESC`
    );

    const hydrated = rows.map((row) => {
      const demographics = parseJsonColumn(row.demographics, {});
      const reading = hydrateReadingRow(row);
      const enriched = enrichReadingRisk(reading, demographics);
      return {
        ...enriched,
        patient_name: row.patient_name,
        ml_profile: parseJsonColumn(row.ml_profile, null),
        demographics,
      };
    });

    return res.json(hydrated);
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to fetch patient health records",
      "Doctor health readings error:"
    );
  }
}
