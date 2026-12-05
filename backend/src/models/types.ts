export type UserRole = "patient" | "doctor" | "admin" | "lab_technician";

export interface User {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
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
  created_at: string;
}

export interface HealthReading {
  id: string;
  patient_id: string;
  condition: string;
  readings: any;
  recorded_at: string;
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
