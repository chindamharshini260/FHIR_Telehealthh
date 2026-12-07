import type { Response } from "express";
import { normalizePatientIdForQuery, pool, useMockDb } from "../config/db.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { mockConditions, mockReadings, mockUsers } from "../models/mockStore.js";
import type { HealthReading } from "../models/types.js";

export async function createReading(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const targetPatientId =
      requester.role === "patient"
        ? requester.id
        : String(req.body.patientId || requester.id);
    const { condition, readings } = req.body;

    if (!targetPatientId || !condition || !readings || typeof readings !== "object") {
      return res.status(400).json({ message: "Patient ID, condition and readings are required" });
    }

    const cleanReadings: Record<string, string | number> = {};
    Object.entries(readings).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        cleanReadings[k] = typeof v === "number" ? v : String(v).trim();
      }
    });

    if (Object.keys(cleanReadings).length === 0) {
      return res.status(400).json({ message: "At least one valid vital measurement is required" });
    }

    if (!useMockDb && pool) {
      try {
        const pgPatientId = normalizePatientIdForQuery(targetPatientId);
        const result = await pool.query(
          `INSERT INTO health_readings (patient_id, condition, readings)
           VALUES ($1::uuid, $2, $3::jsonb) RETURNING *`,
          [pgPatientId, condition, JSON.stringify(cleanReadings)]
        );
        return res.status(201).json({
          message: "Health reading saved successfully",
          reading: result.rows[0],
        });
      } catch (err) {
        console.warn("PG health reading insert failed, using mock:", err);
      }
    }

    const newReading: HealthReading = {
      id: `reading-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      patient_id: targetPatientId,
      condition,
      readings: cleanReadings,
      recorded_at: new Date().toISOString(),
    };
    mockReadings.unshift(newReading);

    return res.status(201).json({
      message: "Health reading saved successfully",
      reading: newReading,
    });
  } catch (error) {
    console.error("Health reading save error:", error);
    return res.status(500).json({ message: "Failed to save health reading" });
  }
}

export async function getPatientReadings(req: AuthenticatedRequest, res: Response) {
  try {
    const { patientId } = req.params;

    if (!useMockDb && pool) {
      try {
        const normalized = normalizePatientIdForQuery(patientId);
        const result = await pool.query(
          `SELECT * FROM health_readings
           WHERE patient_id::text = $1 OR patient_id::text = $2
           ORDER BY recorded_at DESC`,
          [patientId, normalized]
        );
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG health reading fetch failed, using mock:", err);
      }
    }

    const list = mockReadings.filter((r) => r.patient_id === patientId);
    return res.json(list);
  } catch (error) {
    console.error("Fetch health readings error:", error);
    return res.status(500).json({ message: "Failed to fetch health readings" });
  }
}

export async function getDoctorReadings(_req: AuthenticatedRequest, res: Response) {
  try {
    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `SELECT hr.id, hr.patient_id, u.name AS patient_name, hr.condition,
                  hr.readings, hr.recorded_at, pc.ml_profile
           FROM health_readings hr
           JOIN users u ON hr.patient_id = u.id
           LEFT JOIN patient_conditions pc ON pc.patient_id = hr.patient_id AND pc.condition = hr.condition
           ORDER BY hr.recorded_at DESC`
        );
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG doctor readings fetch failed, using mock:", err);
      }
    }

    const joined = mockReadings.map((hr) => {
      const user = mockUsers.find((u) => u.id === hr.patient_id);
      const condition = mockConditions.find(
        (c) => c.patient_id === hr.patient_id && c.condition === hr.condition
      );
      return {
        id: hr.id,
        patient_id: hr.patient_id,
        patient_name: user ? user.name : "Patient " + hr.patient_id,
        condition: hr.condition,
        readings: hr.readings,
        recorded_at: hr.recorded_at,
        ml_profile: condition ? condition.ml_profile : null,
      };
    });

    return res.json(joined);
  } catch (error) {
    console.error("Doctor health readings error:", error);
    return res.status(500).json({ message: "Failed to fetch patient health records" });
  }
}
