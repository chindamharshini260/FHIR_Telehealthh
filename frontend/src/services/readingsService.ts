import { apiFetch, parseJsonResponse } from "./api";
import type { RiskLevel } from "../utils/clinical";

export interface HealthReadingRecord {
  id: string;
  patient_id: string;
  condition: string;
  readings: Record<string, string | number>;
  recorded_at: string;
  risk_level?: RiskLevel | null;
  risk_summary?: string | null;
  missing_fields?: string[] | null;
  evaluation_source?: string | null;
}

export async function fetchPatientReadings(patientId: string): Promise<HealthReadingRecord[]> {
  const res = await apiFetch(`/api/health-readings/${encodeURIComponent(patientId)}`);
  if (!res.ok) throw new Error("Failed to load health readings");
  return parseJsonResponse<HealthReadingRecord[]>(res);
}

export async function saveHealthReading(
  patientId: string,
  condition: string,
  readings: Record<string, string | number>
) {
  const res = await apiFetch("/api/health-readings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ patientId, condition, readings }),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to save reading");
  return data;
}
