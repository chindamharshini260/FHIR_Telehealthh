import crypto from "crypto";
import type { Response } from "express";
import { getDb, normalizePatientIdForQuery, parseJsonColumn } from "../config/db.js";
import { type AuthenticatedRequest } from "../middleware/auth.js";
import type { HealthReading } from "../models/types.js";
import {
  MlValidationError,
  evaluateHealthReading,
  evaluateUnifiedLocal,
} from "../services/mlService.js";

function loadPatientDemographics(patientId: string): Record<string, any> {
  const db = getDb();
  const normalized = normalizePatientIdForQuery(patientId);
  const row = db
    .prepare(
      "SELECT demographics FROM patient_profiles WHERE patient_id = ? OR patient_id = ? LIMIT 1"
    )
    .get(patientId, normalized) as { demographics?: string } | undefined;
  return row ? parseJsonColumn<Record<string, any>>(row.demographics, {}) : {};
}

function hydrateReadingRow(row: any): HealthReading {
  return {
    ...row,
    readings: parseJsonColumn(row.readings, {}),
    missing_fields: parseJsonColumn(row.missing_fields, null),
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

    const db = getDb();
    const normPatient = normalizePatientIdForQuery(rawTargetId);
    const patientRow = db
      .prepare("SELECT id FROM users WHERE id = ? OR id = ? LIMIT 1")
      .get(rawTargetId, normPatient) as { id: string } | undefined;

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

    const demographics = loadPatientDemographics(targetPatientId);
    const condRow = db
      .prepare(
        `SELECT ml_profile, condition_details FROM patient_conditions
         WHERE patient_id = ? AND LOWER(condition) = LOWER(?) LIMIT 1`
      )
      .get(targetPatientId, String(condition)) as
      | { ml_profile?: string; condition_details?: string }
      | undefined;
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

    const id = `reading-${crypto.randomUUID().slice(0, 8)}`;
    const recordedAt = new Date().toISOString();
    const missingFieldsJson =
      "missingFields" in evaluated ? JSON.stringify(evaluated.missingFields) : null;

    db.prepare(
      `INSERT INTO health_readings (
        id, patient_id, condition, readings, risk_level, risk_summary, missing_fields, evaluation_source, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      targetPatientId,
      String(condition),
      JSON.stringify(cleanReadings),
      evaluated.risk,
      evaluated.message || null,
      missingFieldsJson,
      evaluated.source,
      recordedAt
    );

    const inserted = db.prepare("SELECT * FROM health_readings WHERE id = ? LIMIT 1").get(id);
    const reading = hydrateReadingRow(inserted);

    return res.status(201).json({
      message: "Health reading saved successfully",
      reading,
      evaluation: evaluated,
    });
  } catch (error: any) {
    if (error instanceof MlValidationError) {
      return res.status(400).json({
        message: error.message,
        missing: error.missing,
        invalid: error.invalid,
      });
    }
    console.error("Health reading save error:", error);
    return res.status(500).json({ message: "Failed to save health reading" });
  }
}

export async function getPatientReadings(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const db = getDb();
    const normalized = normalizePatientIdForQuery(patientId);
    const demographics = loadPatientDemographics(patientId);

    const rows = db
      .prepare(
        `SELECT * FROM health_readings
         WHERE patient_id = ? OR patient_id = ?
         ORDER BY recorded_at DESC`
      )
      .all(patientId, normalized);

    return res.json(rows.map((r) => enrichReadingRisk(hydrateReadingRow(r), demographics)));
  } catch (error) {
    console.error("Fetch health readings error:", error);
    return res.status(500).json({ message: "Failed to fetch health readings" });
  }
}

export async function getDoctorReadings(_req: AuthenticatedRequest, res: Response) {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT hr.id, hr.patient_id, u.name AS patient_name, hr.condition,
                hr.readings, hr.risk_level, hr.risk_summary, hr.missing_fields,
                hr.evaluation_source, hr.recorded_at,
                pc.ml_profile, pp.demographics
         FROM health_readings hr
         JOIN users u ON hr.patient_id = u.id
         LEFT JOIN patient_conditions pc ON pc.patient_id = hr.patient_id AND pc.condition = hr.condition
         LEFT JOIN patient_profiles pp ON pp.patient_id = hr.patient_id
         ORDER BY hr.recorded_at DESC`
      )
      .all() as any[];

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
    console.error("Doctor health readings error:", error);
    return res.status(500).json({ message: "Failed to fetch patient health records" });
  }
}
