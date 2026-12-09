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
  ml_probability?: number | null;
  ml_risk?: string;
  guideline_risk?: string;
  guideline_name?: string;
  guideline_stage?: string;
  risk: string;
  conflict_resolved?: boolean;
  conflict_reason?: string | null;
  assessment_mode?: string;
  imputed_optional_fields?: string[];
  recommendations?: string[];
  model?: string;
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
  probability: number | null;
  risk: string;
  message?: string | null;
  source?: string;
  created_at: string;
}

export interface MlModelMetadataItem {
  disease_key: string;
  display_name: string;
  dataset_source: string;
  guideline: string;
  selected_algorithm: string;
  features: string[];
  train_n: number;
  test_n: number;
  cv_roc_auc: number;
  test_metrics: {
    accuracy: number;
    precision: number;
    recall_sensitivity: number;
    specificity: number;
    f1_score: number;
    roc_auc: number;
    pr_auc: number;
    brier_score: number;
  };
}

export interface MlModelsMetadataResponse {
  source?: string;
  health?: Record<string, any>;
  registry: {
    generated_at: string;
    models: Record<string, MlModelMetadataItem>;
  };
}

export async function fetchMlHistory(patientId: string): Promise<MLPredictionHistoryItem[]> {
  const res = await apiFetch(`/api/ml/history/${encodeURIComponent(patientId)}`);
  if (!res.ok) return [];
  return parseJsonResponse<MLPredictionHistoryItem[]>(res);
}

export async function fetchMlModelsMetadata(): Promise<MlModelsMetadataResponse | null> {
  try {
    const res = await apiFetch("/api/ml/models");
    if (!res.ok) return null;
    return parseJsonResponse<MlModelsMetadataResponse>(res);
  } catch {
    return null;
  }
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
