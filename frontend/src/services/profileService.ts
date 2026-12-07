import { apiFetch, parseJsonResponse } from "./api";

export interface PatientDemographics {
  age?: number | null;
  biological_sex?: "Male" | "Female" | "Other" | "";
  smoking_history?: "never" | "former" | "current" | "No Info" | "";
  height_cm?: number | null;
  weight_kg?: number | null;
}

export interface PatientProfile {
  patient_id: string;
  onboarding_completed: boolean;
  has_no_diagnosed_conditions: boolean;
  demographics: PatientDemographics;
  general_notes: string | null;
  updated_at: string;
}

export interface PatientConditionRecord {
  id: string;
  patient_id: string;
  condition: string;
  ml_profile: Record<string, any> | null;
  source: "patient_reported" | "doctor_verified";
  verification_status: "patient_reported" | "doctor_verified";
  condition_details?: Record<string, any> | null;
  diagnosed_notes?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  created_at: string;
}

export interface PatientProfileBundle {
  patient?: { id: string; name: string; email: string } | null;
  profile: PatientProfile;
  conditions: PatientConditionRecord[];
}

export interface OnboardingPayload {
  hasNoDiagnosedConditions: boolean;
  selectedConditions: Array<{
    condition: string;
    details?: Record<string, any>;
    notes?: string;
  }>;
  demographics: PatientDemographics;
  generalNotes?: string;
  initialReadings?: Array<{
    condition: string;
    readings: Record<string, string | number>;
  }>;
}

export interface DoctorPatientSummary {
  id: string;
  name: string;
  email: string;
  profile: PatientProfile;
  conditions: PatientConditionRecord[];
  readingCount: number;
  latestReading: {
    id: string;
    condition: string;
    readings: Record<string, string | number>;
    recorded_at: string;
  } | null;
}

export async function fetchMyProfile(): Promise<PatientProfileBundle> {
  const res = await apiFetch("/api/patient-profile");
  if (!res.ok) throw new Error("Failed to load patient profile");
  return parseJsonResponse<PatientProfileBundle>(res);
}

export async function fetchPatientProfile(patientId: string): Promise<PatientProfileBundle> {
  const res = await apiFetch(`/api/patient-profile/${encodeURIComponent(patientId)}`);
  if (!res.ok) throw new Error("Failed to load patient profile");
  return parseJsonResponse<PatientProfileBundle>(res);
}

export async function saveOnboardingProfile(payload: OnboardingPayload) {
  const res = await apiFetch("/api/patient-profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to save health profile");
  return data;
}

export async function verifyCondition(
  conditionId: string,
  verificationStatus: "doctor_verified" | "patient_reported",
  clinicalNote?: string
): Promise<PatientConditionRecord> {
  const res = await apiFetch(`/api/patient-conditions/${encodeURIComponent(conditionId)}/verify`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ verificationStatus, clinicalNote }),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to update verification status");
  return data.condition || data;
}

export async function fetchDoctorPatients(): Promise<DoctorPatientSummary[]> {
  const res = await apiFetch("/api/doctor/patients");
  if (!res.ok) throw new Error("Failed to load patient roster");
  return parseJsonResponse<DoctorPatientSummary[]>(res);
}
