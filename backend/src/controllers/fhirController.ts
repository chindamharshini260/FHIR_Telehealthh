import type { Request, Response } from "express";
import { pool, useMockDb } from "../config/db.js";
import { mockObservations } from "../models/mockStore.js";
import type { FHIRObservation } from "../models/types.js";

export async function createObservation(req: Request, res: Response) {
  try {
    const observation = req.body;

    if (!observation || !observation.resourceType) {
      return res.status(400).json({ message: "Invalid FHIR resource" });
    }

    let patientId: string | null = null;
    if (observation.resourceType === "Observation" || observation.resourceType === "Condition") {
      patientId = observation.subject?.reference?.replace("Patient/", "") || null;
    } else if (observation.resourceType === "Bundle") {
      const first = observation.entry?.[0]?.resource;
      patientId = first?.subject?.reference?.replace("Patient/", "") || null;
    }

    if (!patientId) {
      return res.status(400).json({ message: "Patient reference missing from FHIR resource" });
    }

    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `INSERT INTO fhir_observations (patient_id, resource_type, fhir_resource)
           VALUES ($1, $2, $3) RETURNING *`,
          [patientId, observation.resourceType, observation]
        );
        return res.status(201).json({
          message: "FHIR resource stored successfully",
          observation: result.rows[0],
        });
      } catch (err) {
        console.warn("PG observation insert failed, fallback to mock:", err);
      }
    }

    const newRecord: FHIRObservation = {
      id: `obs-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      patient_id: patientId,
      resource_type: observation.resourceType,
      fhir_resource: observation,
      created_at: new Date().toISOString(),
    };
    mockObservations.unshift(newRecord);

    return res.status(201).json({
      message: "FHIR resource stored successfully",
      observation: newRecord,
    });
  } catch (error) {
    console.error("FHIR observation storage error:", error);
    return res.status(500).json({ message: "Failed to store FHIR resource" });
  }
}

export async function getObservations(_req: Request, res: Response) {
  try {
    if (!useMockDb && pool) {
      try {
        const result = await pool.query(
          `SELECT id, patient_id, resource_type, fhir_resource, created_at
           FROM fhir_observations ORDER BY created_at DESC`
        );
        return res.json(result.rows);
      } catch (err) {
        console.warn("PG observation fetch failed, using mock:", err);
      }
    }

    return res.json(mockObservations);
  } catch (error) {
    console.error("FHIR observations fetch error:", error);
    return res.status(500).json({ message: "Failed to fetch FHIR observations" });
  }
}
