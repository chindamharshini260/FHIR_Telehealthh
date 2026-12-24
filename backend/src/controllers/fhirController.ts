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
import { idsMatch, type AuthenticatedRequest } from "../middleware/auth.js";

const VALID_OBSERVATION_STATUSES = new Set([
  "registered",
  "preliminary",
  "final",
  "amended",
  "corrected",
  "cancelled",
  "entered-in-error",
  "unknown",
]);

function sendDbError(res: Response, error: unknown, fallbackMessage: string, logLabel: string) {
  if (error instanceof DatabaseNotConfiguredError) {
    return res.status(503).json({ message: error.message, code: error.name });
  }
  console.error(logLabel, error);
  return res.status(500).json({ message: fallbackMessage });
}

function hydrateObservation(row: any) {
  if (!row) return row;
  return {
    ...row,
    fhir_resource: parseJsonColumn(row.fhir_resource, {}),
    created_at: row.created_at ? toIsoString(row.created_at) : row.created_at,
  };
}

export async function createObservation(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const observation = req.body;

    if (!observation || typeof observation !== "object" || typeof observation.resourceType !== "string") {
      return res.status(400).json({ message: "Invalid FHIR resource: resourceType is required" });
    }

    const resourceType = observation.resourceType.trim();
    if (!resourceType) {
      return res.status(400).json({ message: "Invalid FHIR resource: resourceType is empty" });
    }

    if (
      resourceType === "Observation" &&
      observation.status !== undefined &&
      !VALID_OBSERVATION_STATUSES.has(String(observation.status))
    ) {
      return res.status(400).json({
        message: "Invalid FHIR Observation.status value",
      });
    }

    if (resourceType === "Bundle" && !Array.isArray(observation.entry)) {
      return res.status(400).json({
        message: "Invalid FHIR Bundle: entry array is required",
      });
    }

    let patientId: string | null = null;
    if (resourceType === "Patient") {
      patientId = observation.id ? String(observation.id).replace(/^Patient\//, "") : null;
    } else if (resourceType === "Bundle") {
      const entries = observation.entry as any[];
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

    const normPatient = normalizePatientIdForQuery(patientId);
    const patientRow = await queryOne<{ id: string }>(
      "SELECT id FROM public.users WHERE (id::text = $1 OR id::text = $2) AND role = 'patient' LIMIT 1",
      [patientId, normPatient]
    );

    if (!patientRow) {
      return res.status(404).json({ message: "Referenced patient account not found" });
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    const inserted = await queryOne(
      `INSERT INTO public.fhir_observations (id, patient_id, resource_type, fhir_resource, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING id, patient_id, resource_type, fhir_resource, created_at`,
      [id, patientRow.id, resourceType, JSON.stringify(observation), createdAt]
    );

    return res.status(201).json({
      message: "FHIR resource stored successfully",
      observation: hydrateObservation(inserted),
    });
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to store FHIR resource",
      "FHIR observation storage error:"
    );
  }
}

export async function getObservations(req: AuthenticatedRequest, res: Response) {
  try {
    const requester = req.authUser!;
    const requestedPatientId =
      typeof req.query.patientId === "string" && req.query.patientId.trim()
        ? req.query.patientId.trim()
        : null;
    const requestedType =
      typeof req.query.resourceType === "string" && req.query.resourceType.trim()
        ? req.query.resourceType.trim()
        : null;

    if (requester.role === "patient") {
      const normalized = normalizePatientIdForQuery(requester.id);
      const rows = requestedType
        ? await queryAll(
            `SELECT id, patient_id, resource_type, fhir_resource, created_at
             FROM public.fhir_observations
             WHERE (patient_id::text = $1 OR patient_id::text = $2) AND resource_type = $3
             ORDER BY created_at DESC`,
            [requester.id, normalized, requestedType]
          )
        : await queryAll(
            `SELECT id, patient_id, resource_type, fhir_resource, created_at
             FROM public.fhir_observations
             WHERE patient_id::text = $1 OR patient_id::text = $2
             ORDER BY created_at DESC`,
            [requester.id, normalized]
          );
      return res.json(rows.map(hydrateObservation));
    }

    if (requestedPatientId) {
      const normalized = normalizePatientIdForQuery(requestedPatientId);
      const rows = requestedType
        ? await queryAll(
            `SELECT id, patient_id, resource_type, fhir_resource, created_at
             FROM public.fhir_observations
             WHERE (patient_id::text = $1 OR patient_id::text = $2) AND resource_type = $3
             ORDER BY created_at DESC`,
            [requestedPatientId, normalized, requestedType]
          )
        : await queryAll(
            `SELECT id, patient_id, resource_type, fhir_resource, created_at
             FROM public.fhir_observations
             WHERE patient_id::text = $1 OR patient_id::text = $2
             ORDER BY created_at DESC`,
            [requestedPatientId, normalized]
          );
      return res.json(rows.map(hydrateObservation));
    }

    const rows = requestedType
      ? await queryAll(
          `SELECT id, patient_id, resource_type, fhir_resource, created_at
           FROM public.fhir_observations
           WHERE resource_type = $1
           ORDER BY created_at DESC`,
          [requestedType]
        )
      : await queryAll(
          `SELECT id, patient_id, resource_type, fhir_resource, created_at
           FROM public.fhir_observations
           ORDER BY created_at DESC`
        );

    return res.json(rows.map(hydrateObservation));
  } catch (error) {
    return sendDbError(
      res,
      error,
      "Failed to fetch FHIR observations",
      "FHIR observations fetch error:"
    );
  }
}
