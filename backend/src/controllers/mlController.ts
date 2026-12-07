import crypto from "crypto";
import type { Response } from "express";
import { getDb, normalizePatientIdForQuery, parseJsonColumn } from "../config/db.js";
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";
import type { MLPredictionRecord } from "../models/types.js";
import {
  MlValidationError,
  callPythonMlWithFallback,
  evaluateAsthmaLocal,
  evaluateCkdLocal,
  evaluateCopdLocal,
  evaluateHealthReading,
  evaluateObesityLocal,
  evaluateThyroidLocal,
  predictDiabetesLocal,
  predictHeartDiseaseLocal,
  predictHypertensionLocal,
} from "../services/mlService.js";

function hydratePredictionRow(row: any): MLPredictionRecord {
  return {
    ...row,
    inputs: parseJsonColumn(row.inputs, {}),
    prediction: Number(row.prediction),
    probability:
      row.probability !== null && row.probability !== undefined ? Number(row.probability) : null,
  };
}

function resolveTargetPatientId(req: AuthenticatedRequest): string | null {
  const user = req.authUser;
  const rawPatientId = req.body?.patientId ? String(req.body.patientId).trim() : null;
  if (!user) return rawPatientId;
  if (user.role === "patient") {
    if (rawPatientId && !idsMatch(user.id, rawPatientId)) {
      return "__FORBIDDEN__";
    }
    return user.id;
  }
  return rawPatientId;
}

function resolveExistingPatientId(patientId: string): string | null {
  const db = getDb();
  const normalized = normalizePatientIdForQuery(patientId);
  const row = db
    .prepare("SELECT id FROM users WHERE (id = ? OR id = ?) AND role = 'patient' LIMIT 1")
    .get(patientId, normalized) as { id: string } | undefined;
  return row ? row.id : null;
}

function persistPrediction(
  patientId: string | null,
  condition: string,
  modelName: string,
  inputs: Record<string, any>,
  result: {
    prediction: number | null;
    probability: number | null;
    risk: string;
    message?: string;
    source?: string;
  }
): MLPredictionRecord | null {
  if (!patientId || result.prediction === null) return null;

  const db = getDb();
  const canonicalPatientId = resolveExistingPatientId(patientId);
  if (!canonicalPatientId) return null;

  const id = `ml-pred-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  const prob =
    result.probability !== null && result.probability !== undefined
      ? Number(result.probability)
      : null;

  db.prepare(
    `INSERT INTO ml_predictions (
      id, patient_id, condition, model_name, inputs, prediction, probability, risk, message, source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    canonicalPatientId,
    condition,
    modelName,
    JSON.stringify(inputs || {}),
    Number(result.prediction),
    prob,
    String(result.risk),
    result.message || null,
    result.source || "python_ml_service",
    createdAt
  );

  const inserted = db.prepare("SELECT * FROM ml_predictions WHERE id = ? LIMIT 1").get(id);
  return inserted ? hydratePredictionRow(inserted) : null;
}

function validateNumericFields(data: Record<string, any>, fields: string[]): string[] {
  return fields.filter((k) => {
    const val = data?.[k];
    if (val === undefined || val === null || (typeof val === "string" && val.trim() === "")) {
      return true;
    }
    if (typeof val === "boolean") return true;
    const num = Number(val);
    return !Number.isFinite(num);
  });
}

function stripPatientId(body: Record<string, any>): Record<string, any> {
  const { patientId: _ignored, ...rest } = body || {};
  return rest;
}

export async function heartDiseasePrediction(req: AuthenticatedRequest, res: Response) {
  try {
    const patientId = resolveTargetPatientId(req);
    if (patientId === "__FORBIDDEN__") {
      return res.status(403).json({ message: "Access denied for target patient" });
    }
    if (patientId && req.authUser?.role !== "patient" && !resolveExistingPatientId(patientId)) {
      return res.status(404).json({ message: "Target patient account not found" });
    }

    const data = req.body;
    const required = [
      "age", "sex", "cp", "trestbps", "chol", "fbs", "restecg",
      "thalach", "exang", "oldpeak", "slope", "ca", "thal",
    ];
    const invalid = validateNumericFields(data, required);
    if (invalid.length > 0) {
      return res.status(400).json({
        message: "Missing or invalid heart disease ML features",
        missing: invalid,
      });
    }

    const featurePayload = stripPatientId(data);
    const prediction = await callPythonMlWithFallback(
      "/predict/heart-disease",
      featurePayload,
      () => predictHeartDiseaseLocal(featurePayload)
    );

    const savedRecord = persistPrediction(
      patientId,
      "heart_disease",
      "Heart Disease Risk Classifier",
      featurePayload,
      prediction
    );

    return res.json({
      message: "ML prediction successful",
      prediction,
      savedRecord,
    });
  } catch (error: any) {
    if (error instanceof MlValidationError) {
      return res.status(400).json({
        message: error.message,
        missing: error.missing,
        invalid: error.invalid,
      });
    }
    console.error("Heart disease prediction error:", error);
    return res.status(500).json({ message: "Failed to get ML prediction" });
  }
}

export async function hypertensionPrediction(req: AuthenticatedRequest, res: Response) {
  try {
    const patientId = resolveTargetPatientId(req);
    if (patientId === "__FORBIDDEN__") {
      return res.status(403).json({ message: "Access denied for target patient" });
    }
    if (patientId && req.authUser?.role !== "patient" && !resolveExistingPatientId(patientId)) {
      return res.status(404).json({ message: "Target patient account not found" });
    }

    const data = req.body;
    const required = [
      "male", "age", "currentSmoker", "cigsPerDay", "BPMeds", "diabetes",
      "totChol", "sysBP", "diaBP", "BMI", "heartRate", "glucose",
    ];
    const invalid = validateNumericFields(data, required);
    if (invalid.length > 0) {
      return res.status(400).json({
        message: "Missing or invalid hypertension ML features",
        missing: invalid,
      });
    }

    const featurePayload = stripPatientId(data);
    const prediction = await callPythonMlWithFallback(
      "/predict/hypertension",
      featurePayload,
      () => predictHypertensionLocal(featurePayload)
    );

    const savedRecord = persistPrediction(
      patientId,
      "hypertension",
      "Hypertension Risk Classifier",
      featurePayload,
      prediction
    );

    return res.json({
      message: "Hypertension ML prediction successful",
      prediction,
      savedRecord,
    });
  } catch (error: any) {
    if (error instanceof MlValidationError) {
      return res.status(400).json({
        message: error.message,
        missing: error.missing,
        invalid: error.invalid,
      });
    }
    console.error("Hypertension prediction error:", error);
    return res.status(500).json({ message: "Failed to get hypertension ML prediction" });
  }
}

export async function diabetesPrediction(req: AuthenticatedRequest, res: Response) {
  try {
    const patientId = resolveTargetPatientId(req);
    if (patientId === "__FORBIDDEN__") {
      return res.status(403).json({ message: "Access denied for target patient" });
    }
    if (patientId && req.authUser?.role !== "patient" && !resolveExistingPatientId(patientId)) {
      return res.status(404).json({ message: "Target patient account not found" });
    }

    const data = req.body;
    const required = [
      "gender", "age", "hypertension", "heart_disease", "smoking_history",
      "bmi", "HbA1c_level", "blood_glucose_level",
    ];
    const missing = required.filter(
      (k) => data?.[k] === undefined || data[k] === null || String(data[k]).trim() === ""
    );
    const numericInvalid = validateNumericFields(data, [
      "age", "hypertension", "heart_disease", "bmi", "HbA1c_level", "blood_glucose_level",
    ]);
    const invalid = Array.from(new Set([...missing, ...numericInvalid]));
    if (invalid.length > 0) {
      return res.status(400).json({
        message: "Missing or invalid diabetes features",
        missing: invalid,
      });
    }

    const featurePayload = stripPatientId(data);
    const prediction = await callPythonMlWithFallback(
      "/predict/diabetes",
      featurePayload,
      () => predictDiabetesLocal(featurePayload)
    );

    const savedRecord = persistPrediction(
      patientId,
      "diabetes",
      "Diabetes Risk Classifier",
      featurePayload,
      prediction
    );

    return res.json({
      message: "Diabetes ML prediction successful",
      prediction,
      savedRecord,
    });
  } catch (error: any) {
    if (error instanceof MlValidationError) {
      return res.status(400).json({
        message: error.message,
        missing: error.missing,
        invalid: error.invalid,
      });
    }
    console.error("Diabetes ML prediction error:", error?.message || error);
    return res.status(500).json({
      message: "Failed to get diabetes ML prediction",
      details: error?.message,
    });
  }
}

function makeClinicalConditionHandler(
  conditionKey: string,
  modelName: string,
  endpoint: string,
  localFn: (d: Record<string, any>) => any
) {
  return async function handleConditionRisk(req: AuthenticatedRequest, res: Response) {
    try {
      const patientId = resolveTargetPatientId(req);
      if (patientId === "__FORBIDDEN__") {
        return res.status(403).json({ message: "Access denied for target patient" });
      }
      if (patientId && req.authUser?.role !== "patient" && !resolveExistingPatientId(patientId)) {
        return res.status(404).json({ message: "Target patient account not found" });
      }

      const featurePayload = stripPatientId(req.body || {});
      const prediction = await callPythonMlWithFallback(
        endpoint,
        featurePayload,
        () => localFn(featurePayload)
      );

      if (prediction.risk === "Incomplete") {
        return res.status(400).json({
          message: prediction.message || "Incomplete clinical parameters",
          missing: prediction.missingFields || [],
          prediction,
        });
      }

      const savedRecord = persistPrediction(
        patientId,
        conditionKey,
        modelName,
        featurePayload,
        prediction
      );

      return res.json({
        message: `${modelName} evaluation successful`,
        prediction,
        savedRecord,
      });
    } catch (error: any) {
      if (error instanceof MlValidationError) {
        return res.status(400).json({
          message: error.message,
          missing: error.missing,
          invalid: error.invalid,
        });
      }
      console.error(`${conditionKey} evaluation error:`, error);
      return res.status(500).json({ message: `Failed to evaluate ${conditionKey} risk` });
    }
  };
}

export const copdPrediction = makeClinicalConditionHandler(
  "COPD",
  "COPD GOLD Clinical Engine",
  "/predict/copd",
  evaluateCopdLocal
);
export const asthmaPrediction = makeClinicalConditionHandler(
  "asthma",
  "Asthma GINA Clinical Engine",
  "/predict/asthma",
  evaluateAsthmaLocal
);
export const ckdPrediction = makeClinicalConditionHandler(
  "CKD",
  "CKD KDIGO Staging Engine",
  "/predict/ckd",
  evaluateCkdLocal
);
export const obesityPrediction = makeClinicalConditionHandler(
  "obesity",
  "Obesity WHO BMI Engine",
  "/predict/obesity",
  evaluateObesityLocal
);
export const thyroidPrediction = makeClinicalConditionHandler(
  "thyroid",
  "Thyroid ATA Clinical Engine",
  "/predict/thyroid",
  evaluateThyroidLocal
);

export async function evaluateRiskEndpoint(req: AuthenticatedRequest, res: Response) {
  try {
    const patientId = resolveTargetPatientId(req);
    if (patientId === "__FORBIDDEN__") {
      return res.status(403).json({ message: "Access denied for target patient" });
    }
    if (patientId && req.authUser?.role !== "patient" && !resolveExistingPatientId(patientId)) {
      return res.status(404).json({ message: "Target patient account not found" });
    }

    const { condition = "general", readings = {}, demographics: reqDemo, save = false } = req.body || {};
    let demographics = reqDemo;
    if (!demographics && patientId) {
      const db = getDb();
      const normPatient = normalizePatientIdForQuery(patientId);
      const profRow = db
        .prepare("SELECT demographics FROM patient_profiles WHERE patient_id = ? OR patient_id = ? LIMIT 1")
        .get(patientId, normPatient) as { demographics?: string } | undefined;
      if (profRow?.demographics) {
        demographics = parseJsonColumn(profRow.demographics, {});
      }
    }

    const evaluation = await evaluateHealthReading(
      String(condition),
      readings,
      demographics || {}
    );

    const savedRecord =
      save && patientId && evaluation.risk !== "Incomplete"
        ? persistPrediction(
            patientId,
            String(condition),
            `${String(condition)} Clinical Evaluation`,
            readings,
            evaluation
          )
        : null;

    return res.json({
      prediction: evaluation,
      evaluation,
      savedRecord,
    });
  } catch (error: any) {
    if (error instanceof MlValidationError) {
      return res.status(400).json({
        message: error.message,
        missing: error.missing,
        invalid: error.invalid,
      });
    }
    console.error("Unified risk evaluation error:", error);
    return res.status(500).json({ message: "Failed to evaluate clinical risk" });
  }
}

export async function getMlPredictionHistory(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;
    const db = getDb();
    const normalized = normalizePatientIdForQuery(patientId);

    const rows = db
      .prepare(
        `SELECT * FROM ml_predictions
         WHERE patient_id = ? OR patient_id = ?
         ORDER BY created_at DESC`
      )
      .all(patientId, normalized);

    return res.json(rows.map(hydratePredictionRow));
  } catch (error) {
    console.error("ML history fetch error:", error);
    return res.status(500).json({ message: "Failed to fetch ML prediction history" });
  }
}
