import type { Request, Response } from "express";
import { pool, useMockDb } from "../config/db.js";
import { mockConditions } from "../models/mockStore.js";
import type { PatientCondition } from "../models/types.js";

export async function getPatientConditions(req: Request, res: Response) {
  try {
    const { patientId } = req.params;

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `SELECT id, condition, ml_profile, created_at
           FROM patient_conditions WHERE patient_id = $1 ORDER BY created_at ASC`,
          [patientId]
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

export async function upsertPatientCondition(req: Request, res: Response) {
  try {
    const { patientId, condition, mlProfile } = req.body;

    if (!patientId || !condition) {
      return res.status(400).json({ message: "Patient ID and condition are required" });
    }

    const allowedConditions = [
      "hypertension",
      "diabetes",
      "COPD",
      "heart_disease",
      "asthma",
      "CKD",
      "obesity",
      "thyroid",
    ];

    if (!allowedConditions.includes(condition)) {
      return res.status(400).json({ message: "Invalid medical condition" });
    }

    if (condition === "hypertension") {
      if (!mlProfile) {
        return res.status(400).json({ message: "Hypertension profile is required" });
      }

      const requiredProfileFields = [
        "male",
        "age",
        "currentSmoker",
        "cigsPerDay",
        "BPMeds",
        "diabetes",
        "totChol",
        "BMI",
        "glucose",
      ];

      const missing = requiredProfileFields.filter(
        (f) => mlProfile[f] === undefined || mlProfile[f] === null
      );
      if (missing.length > 0) {
        return res.status(400).json({
          message: "Missing hypertension profile fields",
          missing,
        });
      }
    }

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `INSERT INTO patient_conditions (patient_id, condition, ml_profile)
           VALUES ($1, $2, $3)
           ON CONFLICT (patient_id, condition)
           DO UPDATE SET ml_profile = COALESCE(EXCLUDED.ml_profile, patient_conditions.ml_profile)
           RETURNING *`,
          [patientId, condition, mlProfile || null]
        );
        return res.status(201).json({
          message: "Condition added successfully",
          condition: result.rows[0],
        });
      } catch (err) {
        console.warn("PG condition insert failed, using mock:", err);
      }
    }

    const existingIdx = mockConditions.findIndex(
      (c) => c.patient_id === patientId && c.condition === condition
    );

    if (existingIdx >= 0) {
      mockConditions[existingIdx].ml_profile = mlProfile || mockConditions[existingIdx].ml_profile;
      return res.status(201).json({
        message: "Condition updated successfully",
        condition: mockConditions[existingIdx],
      });
    }

    const newCond: PatientCondition = {
      id: `cond-${Date.now()}`,
      patient_id: patientId,
      condition,
      ml_profile: mlProfile || null,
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
