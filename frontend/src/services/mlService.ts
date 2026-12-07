import { apiFetch, parseJsonResponse } from "./api";

export type MlEndpoint =
  | "/api/ml/diabetes"
  | "/api/ml/hypertension"
  | "/api/ml/heart-disease"
  | "/api/ml/copd"
  | "/api/ml/asthma"
  | "/api/ml/ckd"
  | "/api/ml/obesity"
  | "/api/ml/thyroid";

export interface MLAssessmentResult {
  disease: string;
  prediction: number | null;
  probability: number | null;
  risk: string;
  message?: string;
  disclaimer?: string;
  source?: string;
  bp_stage?: string;
  missingFields?: string[];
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
  source?: string;
  created_at: string;
}

export async function fetchMlHistory(patientId: string): Promise<MLPredictionHistoryItem[]> {
  const res = await apiFetch(`/api/ml/history/${encodeURIComponent(patientId)}`);
  if (!res.ok) return [];
  return parseJsonResponse<MLPredictionHistoryItem[]>(res);
}

export async function runMlAssessment(
  endpoint: MlEndpoint,
  payload: Record<string, any>
): Promise<{ prediction: MLAssessmentResult; savedRecord?: MLPredictionHistoryItem | null }> {
  const res = await apiFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) {
    const missingText =
      Array.isArray(data.missing) && data.missing.length > 0
        ? ` (Missing/invalid: ${data.missing.join(", ")})`
        : "";
    throw new Error((data.message || "Failed to run risk assessment") + missingText);
  }
  return data;
}
