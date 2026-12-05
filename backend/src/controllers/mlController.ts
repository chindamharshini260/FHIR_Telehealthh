import axios from "axios";
import type { Request, Response } from "express";
import { env } from "../config/env.js";
import {
  predictDiabetesLocal,
  predictHeartDisease,
  predictHypertension,
} from "../services/mlService.js";

export function heartDiseasePrediction(req: Request, res: Response) {
  try {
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

    const missing = required.filter((k) => data[k] === undefined || data[k] === null);
    if (missing.length > 0) {
      return res.status(400).json({ message: "Missing ML features", missing });
    }

    const prediction = predictHeartDisease(data);
    return res.json({
      message: "ML prediction successful",
      prediction,
    });
  } catch (error) {
    console.error("Heart disease prediction error:", error);
    return res.status(500).json({ message: "Failed to get ML prediction" });
  }
}

export function hypertensionPrediction(req: Request, res: Response) {
  try {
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

    const missing = required.filter((k) => data[k] === undefined || data[k] === null);
    if (missing.length > 0) {
      return res.status(400).json({ message: "Missing hypertension ML features", missing });
    }

    const prediction = predictHypertension(data);
    return res.json({
      message: "Hypertension ML prediction successful",
      prediction,
    });
  } catch (error) {
    console.error("Hypertension prediction error:", error);
    return res.status(500).json({ message: "Failed to get hypertension ML prediction" });
  }
}

export async function diabetesPrediction(req: Request, res: Response) {
  try {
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

    const missing = required.filter((k) => data[k] === undefined || data[k] === null);
    if (missing.length > 0) {
      return res.status(400).json({ message: "Missing diabetes features", missing });
    }

    if (env.flaskUrl) {
      try {
        const mlResponse = await axios.post(`${env.flaskUrl}/predict/diabetes`, data, {
          timeout: 1500,
        });
        return res.json({
          message: "Diabetes ML prediction successful",
          prediction: mlResponse.data,
        });
      } catch {
        // Graceful fallback to dataset-trained model weights in Node
      }
    }

    const prediction = predictDiabetesLocal(data);
    return res.json({
      message: "Diabetes ML prediction successful",
      prediction,
    });
  } catch (error: any) {
    console.error("Diabetes ML prediction error:", error?.message || error);
    return res.status(500).json({
      message: "Failed to get diabetes ML prediction",
      details: error?.message,
    });
  }
}
