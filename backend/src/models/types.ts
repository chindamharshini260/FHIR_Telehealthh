export type UserRole = "patient" | "doctor" | "admin";

export type ConditionVerificationStatus = "patient_reported" | "doctor_verified";

export interface User {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
}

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

export interface FHIRObservation {
  id: string;
  patient_id: string;
  resource_type: string;
  fhir_resource: any;
  created_at: string;
}

export interface PatientCondition {
  id: string;
  patient_id: string;
  condition: string;
  ml_profile: any;
  source: ConditionVerificationStatus;
  verification_status: ConditionVerificationStatus;
  condition_details?: Record<string, any> | null;
  diagnosed_notes?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  created_at: string;
}

export interface HealthReading {
  id: string;
  patient_id: string;
  condition: string;
  readings: any;
  recorded_at: string;
  risk_level?: "Low" | "Moderate" | "High" | "Incomplete" | null;
  risk_summary?: string | null;
  missing_fields?: string[] | null;
  evaluation_source?: string | null;
}

export interface MLPredictionRecord {
  id: string;
  patient_id: string;
  condition: string;
  model_name: string;
  inputs: Record<string, any>;
  prediction: number;
  probability: number | null;
  risk: string;
  message: string | null;
  source?: string;
  created_at: string;
}

export interface Appointment {
  id: string;
  patient_id: string;
  doctor_id: string;
  appointment_date: string;
  reason: string | null;
  status: string;
  created_at: string;
}

export interface ClinicalNote {
  id: string;
  patient_id: string;
  doctor_id: string;
  doctor_name: string;
  note: string;
  recommendation: string;
  created_at: string;
}

export interface LabReport {
  id: string;
  patient_id: string;
  patient_name: string;
  doctor_id: string;
  doctor_name: string;
  test_name: string;
  test_category: string;
  priority: "routine" | "urgent";
  status: "pending" | "in_progress" | "completed";
  notes: string | null;
  result_summary: string | null;
  result_values: Record<string, string> | null;
  report_file_name: string | null;
  report_file_path?: string | null;
  report_file_data: string | null;
  requested_at: string;
  completed_at: string | null;
}

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  time: string;
  severity: "info" | "warning" | "success";
  path: string;
}
