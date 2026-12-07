import { apiFetch } from "./api";

export interface MLAssessmentResult {
  disease: string;
  prediction: number;
  probability: number;
  risk: string;
  message?: string;
  disclaimer?: string;
}

export interface MLPredictionHistoryItem {
  id: string;
  patient_id: string;
  condition: string;
  model_name: string;
  inputs: Record<string, any>;
  prediction: number;
  probability: number;
  risk: string;
  message?: string | null;
  created_at: string;
}

export async function fetchMlHistory(patientId: string): Promise<MLPredictionHistoryItem[]> {
  const res = await apiFetch(`/api/ml/history/${encodeURIComponent(patientId)}`);
  if (!res.ok) return [];
  return res.json();
}

export async function runMlAssessment(
  endpoint: "/api/ml/diabetes" | "/api/ml/hypertension" | "/api/ml/heart-disease",
  payload: Record<string, any>
): Promise<{ prediction: MLAssessmentResult; savedRecord?: MLPredictionHistoryItem | null }> {
  const res = await apiFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.message || "Failed to run ML assessment");
  }
  return data;
}
