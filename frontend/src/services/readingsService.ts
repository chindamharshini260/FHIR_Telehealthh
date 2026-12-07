import { apiFetch } from "./api";

export interface HealthReadingRecord {
  id: string;
  patient_id: string;
  condition: string;
  readings: Record<string, string | number>;
  recorded_at: string;
}

export async function fetchPatientReadings(patientId: string): Promise<HealthReadingRecord[]> {
  const res = await apiFetch(`/api/health-readings/${encodeURIComponent(patientId)}`);
  if (!res.ok) throw new Error("Failed to load health readings");
  return res.json();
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
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to save reading");
  return data;
}
