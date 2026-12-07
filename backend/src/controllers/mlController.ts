import axios from "axios";
import type { Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import { env } from "../config/env.js";
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";
import { mockPredictions } from "../models/mockStore.js";
import type { MLPredictionRecord } from "../models/types.js";
import {
  predictDiabetesLocal,
  predictHeartDisease,
  predictHypertension,
} from "../services/mlService.js";

function resolveTargetPatientId(req: AuthenticatedRequest): string | null {
  const user = req.authUser;
  const rawPatientId = req.body?.patientId ? String(req.body.patientId) : null;
  if (!user) return rawPatientId;
  if (user.role === "patient") {
    if (rawPatientId && !idsMatch(user.id, rawPatientId)) {
      return "__FORBIDDEN__";
    }
    return user.id;
  }
  return rawPatientId;
}

async function persistPrediction(
  patientId: string | null,
  condition: string,
  modelName: string,
  inputs: Record<string, any>,
  result: { prediction: number; probability: number; risk: string; message?: string }
): Promise<MLPredictionRecord | null> {
  if (!patientId) return null;

  const record: MLPredictionRecord = {
    id: `ml-pred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    patient_id: patientId,
    condition,
    model_name: modelName,
    inputs,
    prediction: Number(result.prediction),
    probability: Number(result.probability),
    risk: String(result.risk),
    message: result.message || null,
    created_at: new Date().toISOString(),
  };

  if (!useMockDb && pool) {
    try {
      const normalized = normalizePatientIdForQuery(patientId);
      const dbRes = await pool.query(
        `INSERT INTO ml_predictions (id, patient_id, condition, model_name, inputs, prediction, probability, risk, message, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          record.id,
          normalized,
          record.condition,
          record.model_name,
          JSON.stringify(record.inputs),
          record.prediction,
          record.probability,
          record.risk,
          record.message,
          record.created_at,
        ]
      );
      return dbRes.rows[0];
    } catch (err) {
      console.warn("PG ml_predictions insert fallback:", err);
    }
  }

  mockPredictions.unshift(record);
  return record;
}

function validateNumericFields(data: Record<string, any>, fields: string[]): string[] {
  return fields.filter((k) => {
    const val = data[k];
    if (val === undefined || val === null || val === "") return true;
    return Number.isNaN(Number(val));
  });
}

export async function heartDiseasePrediction(req: AuthenticatedRequest, res: Response) {
  try {
    const patientId = resolveTargetPatientId(req);
    if (patientId === "__FORBIDDEN__") {
      return res.status(403).json({ message: "Access denied for target patient" });
    }

    const data = req.body;
    const required = [
      "age",
      "sex",
      "cp",
      "trestbps",
      "chol",
      "fbs",
      "restecg",
      "thalach",
      "exang",
      "oldpeak",
      "slope",
      "ca",
      "thal",
    ];

    const invalid = validateNumericFields(data, required);
    if (invalid.length > 0) {
      return res.status(400).json({ message: "Missing or invalid heart disease ML features", missing: invalid });
    }

    let prediction: any = null;
    if (env.flaskUrl) {
      try {
        const mlResponse = await axios.post(`${env.flaskUrl}/predict/heart-disease`, data, {
          timeout: 1500,
        });
        prediction = mlResponse.data;
      } catch {
        // Fallback to calibrated local scoring
      }
    }

    if (!prediction) {
      prediction = predictHeartDisease(data);
    }

    const savedRecord = await persistPrediction(
      patientId,
      "heart_disease",
      "Heart Disease Risk Classifier",
      {
        age: Number(data.age),
        trestbps: Number(data.trestbps),
        chol: Number(data.chol),
        thalach: Number(data.thalach),
      },
      prediction
    );

    return res.json({
      message: "ML prediction successful",
      prediction,
      savedRecord,
    });
  } catch (error) {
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

    const data = req.body;
    const required = [
      "male",
      "age",
      "currentSmoker",
      "cigsPerDay",
      "BPMeds",
      "diabetes",
      "totChol",
      "sysBP",
      "diaBP",
      "BMI",
      "heartRate",
      "glucose",
    ];

    const invalid = validateNumericFields(data, required);
    if (invalid.length > 0) {
      return res.status(400).json({
        message: "Missing or invalid hypertension ML features",
        missing: invalid,
      });
    }

    let prediction: any = null;
    if (env.flaskUrl) {
      try {
        const mlResponse = await axios.post(`${env.flaskUrl}/predict/hypertension`, data, {
          timeout: 1500,
        });
        prediction = mlResponse.data;
      } catch {
        // Fallback to calibrated local scoring
      }
    }

    if (!prediction) {
      prediction = predictHypertension(data);
    }

    const savedRecord = await persistPrediction(
      patientId,
      "hypertension",
      "Hypertension Risk Classifier",
      {
        sysBP: Number(data.sysBP),
        diaBP: Number(data.diaBP),
        heartRate: Number(data.heartRate),
        age: Number(data.age),
        BMI: Number(data.BMI),
      },
      prediction
    );

    return res.json({
      message: "Hypertension ML prediction successful",
      prediction,
      savedRecord,
    });
  } catch (error) {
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

    const data = req.body;
    const required = [
      "gender",
      "age",
      "hypertension",
      "heart_disease",
      "smoking_history",
      "bmi",
      "HbA1c_level",
      "blood_glucose_level",
    ];

    const missing = required.filter(
      (k) => data[k] === undefined || data[k] === null || data[k] === ""
    );
    const numericInvalid = validateNumericFields(data, [
      "age",
      "hypertension",
      "heart_disease",
      "bmi",
      "HbA1c_level",
      "blood_glucose_level",
    ]);
    const invalid = Array.from(new Set([...missing, ...numericInvalid]));
    if (invalid.length > 0) {
      return res.status(400).json({ message: "Missing or invalid diabetes features", missing: invalid });
    }

    let prediction: any = null;
    if (env.flaskUrl) {
      try {
        const mlResponse = await axios.post(`${env.flaskUrl}/predict/diabetes`, data, {
          timeout: 1500,
        });
        prediction = mlResponse.data;
      } catch {
        // Graceful fallback to dataset-trained model weights in Node
      }
    }

    if (!prediction) {
      prediction = predictDiabetesLocal(data);
    }

    const savedRecord = await persistPrediction(
      patientId,
      "diabetes",
      "Diabetes Risk Classifier",
      {
        age: Number(data.age),
        bmi: Number(data.bmi),
        HbA1c_level: Number(data.HbA1c_level),
        blood_glucose_level: Number(data.blood_glucose_level),
      },
      prediction
    );

    return res.json({
      message: "Diabetes ML prediction successful",
      prediction,
      savedRecord,
    });
  } catch (error: any) {
    console.error("Diabetes ML prediction error:", error?.message || error);
    return res.status(500).json({
      message: "Failed to get diabetes ML prediction",
      details: error?.message,
    });
  }
}

export async function getMlPredictionHistory(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;

    if (!useMockDb && pool) {
      try {
        const normalized = normalizePatientIdForQuery(patientId);
        const result = await pool.query(
          `SELECT * FROM ml_predictions
           WHERE patient_id = $1 OR patient_id = $2
           ORDER BY created_at DESC`,
          [patientId, normalized]
        );
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG ml_predictions fetch fallback:", err);
      }
    }

    const list = mockPredictions.filter((p) => p.patient_id === patientId);
    return res.json(list);
  } catch (error) {
    console.error("ML history fetch error:", error);
    return res.status(500).json({ message: "Failed to fetch ML prediction history" });
  }
}
