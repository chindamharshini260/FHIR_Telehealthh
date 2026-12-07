import crypto from "crypto";
import type { Response } from "express";
import { getDb, normalizePatientIdForQuery, parseJsonColumn } from "../config/db.js";
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";

function hydrateObservation(row: any) {
  if (!row) return row;
  return {
    ...row,
    fhir_resource: parseJsonColumn(row.fhir_resource, {}),
  };
}

export async function createObservation(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const observation = req.body;

    if (!observation || !observation.resourceType) {
      return res.status(400).json({ message: "Invalid FHIR resource" });
    }

    let patientId: string | null = null;
    if (observation.resourceType === "Patient") {
      patientId = observation.id ? String(observation.id).replace(/^Patient\//, "") : null;
    } else if (observation.resourceType === "Bundle") {
      const entries = Array.isArray(observation.entry) ? observation.entry : [];
      for (const entry of entries) {
        const resObj = entry?.resource;
        if (!resObj) continue;
        if (resObj.resourceType === "Patient" && resObj.id) {
          patientId = String(resObj.id).replace(/^Patient\//, "");
          break;
        }
        const ref = resObj.subject?.reference || resObj.patient?.reference;
        if (typeof ref === "string" && ref.trim()) {
          patientId = ref.replace(/^Patient\//, "");
          break;
        }
      }
    } else if (
      observation.resourceType === "Observation" ||
      observation.resourceType === "Condition" ||
      observation.resourceType === "DiagnosticReport" ||
      observation.resourceType === "MedicationRequest"
    ) {
      const ref = observation.subject?.reference || observation.patient?.reference;
      patientId = typeof ref === "string" && ref.trim() ? ref.replace(/^Patient\//, "") : null;
    } else {
      const ref = observation.subject?.reference || observation.patient?.reference;
      patientId = typeof ref === "string" && ref.trim() ? ref.replace(/^Patient\//, "") : null;
    }

    if (!patientId) {
      return res.status(400).json({ message: "Patient reference missing from FHIR resource" });
    }

    if (requester.role === "patient" && !idsMatch(requester.id, patientId)) {
      return res.status(403).json({ message: "Access denied: patient reference mismatch" });
    }

    const db = getDb();
    const normPatient = normalizePatientIdForQuery(patientId);
    const patientRow = db
      .prepare("SELECT id FROM users WHERE (id = ? OR id = ?) AND role = 'patient' LIMIT 1")
      .get(patientId, normPatient) as { id: string } | undefined;

    if (!patientRow) {
      return res.status(404).json({ message: "Referenced patient account not found" });
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const serialized = JSON.stringify(observation);

    db.prepare(
      `INSERT INTO fhir_observations (id, patient_id, resource_type, fhir_resource, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, patientRow.id, String(observation.resourceType), serialized, createdAt);

    const inserted = db
      .prepare("SELECT id, patient_id, resource_type, fhir_resource, created_at FROM fhir_observations WHERE id = ?")
      .get(id);

    return res.status(201).json({
      message: "FHIR resource stored successfully",
      observation: hydrateObservation(inserted),
    });
  } catch (error) {
    console.error("FHIR observation storage error:", error);
    return res.status(500).json({ message: "Failed to store FHIR resource" });
  }
}

export async function getObservations(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const db = getDb();

    if (requester.role === "patient") {
      const normalized = normalizePatientIdForQuery(requester.id);
      const rows = db
        .prepare(
          `SELECT id, patient_id, resource_type, fhir_resource, created_at
           FROM fhir_observations
           WHERE patient_id = ? OR patient_id = ?
           ORDER BY created_at DESC`
        )
        .all(requester.id, normalized);
      return res.json(rows.map(hydrateObservation));
    }

    const rows = db
      .prepare(
        `SELECT id, patient_id, resource_type, fhir_resource, created_at
         FROM fhir_observations
         ORDER BY created_at DESC`
      )
      .all();

    return res.json(rows.map(hydrateObservation));
  } catch (error) {
    console.error("FHIR observations fetch error:", error);
    return res.status(500).json({ message: "Failed to fetch FHIR observations" });
  }
}
