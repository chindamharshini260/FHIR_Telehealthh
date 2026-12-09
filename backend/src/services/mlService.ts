import axios from "axios";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { env } from "../config/env.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DISCLAIMER =
  "AI-assisted risk stratification for clinical decision support only. " +
  "Final diagnostic and treatment decisions must be made by a qualified clinician.";

interface CalibratedBundle {
  heart_disease: {
    features: string[];
    means: Record<string, number>;
    stds: Record<string, number>;
    weights: number[];
    bias: number;
  };
  hypertension: {
    features: string[];
    means: Record<string, number>;
    stds: Record<string, number>;
    weights: number[];
    bias: number;
  };
  diabetes: {
    numKeys: string[];
    genderCats: string[];
    smokingCats: string[];
    means: Record<string, number>;
    stds: Record<string, number>;
    weights: number[];
    bias: number;
  };
}

let cachedBundle: CalibratedBundle | null = null;

function loadCalibratedBundle(): CalibratedBundle {
  if (cachedBundle) return cachedBundle;
  const candidates = [
    path.resolve(__dirname, "../../../ml-services/calibrated_models.json"),
    path.resolve(__dirname, "../../ml-services/calibrated_models.json"),
    path.resolve(process.cwd(), "ml-services/calibrated_models.json"),
    path.resolve(process.cwd(), "../ml-services/calibrated_models.json"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        cachedBundle = JSON.parse(fs.readFileSync(p, "utf8")) as CalibratedBundle;
        return cachedBundle;
      }
    } catch (err) {
      console.warn("Unable to read calibrated_models.json at", p, err);
    }
  }
  throw new Error("calibrated_models.json not found for ML fallback");
}

function isPresent(value: unknown): boolean {
  if (value === undefined || value === null || typeof value === "boolean") return false;
  if (typeof value === "string" && value.trim() === "") return false;
  return true;
}

function numOrNull(obj: Record<string, any>, keys: string[]): number | null {
  for (const k of keys) {
    if (k in obj && isPresent(obj[k])) {
      const n = Number(obj[k]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function sigmoid(z: number): number {
  const clamped = Math.max(-30, Math.min(30, z));
  return 1 / (1 + Math.exp(-clamped));
}

function classifyProbability(probPct: number): "Low" | "Moderate" | "High" {
  if (probPct >= 50) return "High";
  if (probPct >= 20) return "Moderate";
  return "Low";
}

export class MlValidationError extends Error {
  status = 400;
  missing: string[];
  invalid: Record<string, string>;
  constructor(message: string, missing: string[] = [], invalid: Record<string, string> = {}) {
    super(message);
    this.missing = missing;
    this.invalid = invalid;
  }
}

export function loadModelRegistry(): Record<string, any> | null {
  const candidates = [
    path.resolve(__dirname, "../../../ml-services/models/model_registry.json"),
    path.resolve(__dirname, "../../ml-services/models/model_registry.json"),
    path.resolve(process.cwd(), "ml-services/models/model_registry.json"),
    path.resolve(process.cwd(), "../ml-services/models/model_registry.json"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, "utf8")) as Record<string, any>;
      }
    } catch (err) {
      console.warn("Unable to read model_registry.json at", p, err);
    }
  }
  return null;
}

export async function fetchPythonMlMetadata(): Promise<Record<string, any> | null> {
  if (env.flaskUrl) {
    try {
      const [healthRes, metaRes] = await Promise.all([
        axios.get(`${env.flaskUrl}/health`, { timeout: 2500 }),
        axios.get(`${env.flaskUrl}/models/metadata`, { timeout: 2500 }),
      ]);
      return {
        source: "python_ml_service",
        health: healthRes.data,
        registry: metaRes.data,
      };
    } catch {
      // Fallback to disk registry
    }
  }
  const registry = loadModelRegistry();
  return registry
    ? {
        source: "disk_model_registry",
        registry,
      }
    : null;
}

export async function callPythonMlWithFallback<T extends Record<string, any>>(
  endpoint: string,
  payload: Record<string, any>,
  localEvaluator: () => T
): Promise<T & { source: "python_ml_service" | "node_calibrated_fallback" }> {
  if (env.flaskUrl) {
    try {
      const response = await axios.post(`${env.flaskUrl}${endpoint}`, payload, {
        timeout: 4500,
      });
      return {
        ...(response.data as T),
        source: "python_ml_service",
      };
    } catch (err: any) {
      if (err?.response?.status === 400 && err?.response?.data) {
        const errData = err.response.data;
        throw new MlValidationError(
          errData.error || "Invalid clinical inputs",
          errData.missing || [],
          errData.invalid || {}
        );
      }
      // Network/5xx fallback to calibrated Node engine
    }
  }

  const fallback = localEvaluator();
  return {
    ...fallback,
    source: "node_calibrated_fallback",
  };
}

export function predictHeartDiseaseLocal(data: Record<string, any>) {
  const bundle = loadCalibratedBundle().heart_disease;
  let z = bundle.bias;
  bundle.features.forEach((name, idx) => {
    const val = Number(data[name]);
    const std = bundle.stds[name] || 1;
    z += bundle.weights[idx] * ((val - bundle.means[name]) / std);
  });
  const prob = sigmoid(z);
  const probability = Math.round(prob * 1000) / 10;
  const risk = classifyProbability(probability);
  const prediction = prob >= 0.5 ? 1 : 0;

  return {
    disease: "Heart Disease",
    prediction,
    probability,
    risk,
    message:
      risk === "High"
        ? `Elevated estimated cardiovascular risk (${probability}%). Prompt cardiology review recommended.`
        : risk === "Moderate"
        ? `Moderate estimated cardiovascular risk (${probability}%). Follow-up clinical evaluation recommended.`
        : `Low estimated cardiovascular risk (${probability}%) based on supplied UCI parameters.`,
    model: "calibrated_uci_heart_logreg",
    disclaimer: DISCLAIMER,
  };
}

export function predictHypertensionLocal(data: Record<string, any>) {
  const bundle = loadCalibratedBundle().hypertension;
  let z = bundle.bias;
  bundle.features.forEach((name, idx) => {
    const val = Number(data[name]);
    const std = bundle.stds[name] || 1;
    z += bundle.weights[idx] * ((val - bundle.means[name]) / std);
  });
  const prob = sigmoid(z);
  const probability = Math.round(prob * 1000) / 10;
  let risk: "Low" | "Moderate" | "High" = classifyProbability(probability);
  const prediction = prob >= 0.5 ? 1 : 0;

  const sysBP = Number(data.sysBP);
  const diaBP = Number(data.diaBP);
  let bpStage = "Normal BP Range";
  if (sysBP >= 140 || diaBP >= 90) {
    bpStage = "Stage 2 Hypertension Range";
    if (risk === "Low") risk = "Moderate";
  } else if (sysBP >= 130 || diaBP >= 80) {
    bpStage = "Elevated / Stage 1 BP Range";
  }

  return {
    disease: "Hypertension",
    prediction,
    probability,
    risk,
    bp_stage: bpStage,
    message: `Calibrated 10-year hypertension risk ${probability}% (${bpStage}: ${Math.round(sysBP)}/${Math.round(diaBP)} mmHg).`,
    model: "calibrated_framingham_hypertension_logreg",
    disclaimer: DISCLAIMER,
  };
}

export function predictDiabetesLocal(data: Record<string, any>) {
  const bundle = loadCalibratedBundle().diabetes;
  const genderRaw = String(data.gender || "").trim().toLowerCase();
  const gender = genderRaw === "male" || genderRaw === "m" ? "Male" : "Female";

  const vec: number[] = bundle.numKeys.map((k) => {
    const val = Number(data[k]);
    const std = bundle.stds[k] || 1;
    return (val - bundle.means[k]) / std;
  });

  bundle.genderCats.forEach((g) => vec.push(gender === g ? 1 : 0));
  const smokingNorm = String(data.smoking_history || "No Info").trim().toLowerCase();
  bundle.smokingCats.forEach((s) => vec.push(s.toLowerCase() === smokingNorm ? 1 : 0));

  let z = bundle.bias;
  for (let i = 0; i < vec.length; i++) {
    z += (bundle.weights[i] || 0) * vec[i];
  }

  const prob = sigmoid(z);
  const probability = Math.round(prob * 1000) / 10;
  let risk: "Low" | "Moderate" | "High" = classifyProbability(probability);
  const prediction = prob >= 0.5 ? 1 : 0;

  const hba1c = Number(data.HbA1c_level);
  const glucose = Number(data.blood_glucose_level);
  if (risk === "Low" && (hba1c >= 5.7 || glucose >= 140)) {
    risk = "Moderate";
  }

  const message =
    risk === "High"
      ? `Elevated glycemic profile (HbA1c ${hba1c}%, Glucose ${Math.round(glucose)} mg/dL; calibrated probability ${probability}%). Diagnostic follow-up recommended.`
      : risk === "Moderate"
      ? `Borderline glycemic or metabolic indicators (HbA1c ${hba1c}%, Glucose ${Math.round(glucose)} mg/dL; calibrated probability ${probability}%). Recommend periodic monitoring.`
      : `Metabolic and glycemic indicators are within normal risk range (calibrated probability ${probability}%).`;

  return {
    disease: "diabetes",
    prediction,
    probability,
    risk,
    message,
    model: "calibrated_diabetes_logreg",
    disclaimer: DISCLAIMER,
  };
}

export function evaluateCopdLocal(data: Record<string, any>) {
  const readings = (data.readings && typeof data.readings === "object" ? data.readings : data) as Record<string, any>;
  const spo2 = numOrNull(readings, ["spo2", "SpO2", "oxygenSaturation"]);
  const rr = numOrNull(readings, ["respiratoryRate", "respiratory_rate", "rr"]);
  const hr = numOrNull(readings, ["heartRate", "heart_rate", "pulse"]);

  const missing: string[] = [];
  if (spo2 === null) missing.push("spo2");
  if (rr === null && hr === null) missing.push("respiratoryRate");
  if (missing.length > 0) {
    return {
      disease: "COPD",
      prediction: null,
      probability: null,
      risk: "Incomplete" as const,
      missingFields: missing,
      message: `Incomplete respiratory readings: missing ${missing.join(", ")}.`,
      model: "gold_copd_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }

  if (spo2! < 90 || (rr !== null && (rr > 24 || rr < 10)) || (hr !== null && (hr > 120 || hr < 45))) {
    return {
      disease: "COPD",
      prediction: 1,
      probability: 82.0,
      risk: "High" as const,
      message: "Severe hypoxemia or respiratory distress indicators detected. Urgent clinical review advised.",
      model: "gold_copd_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  if (spo2! <= 94 || (rr !== null && rr > 20) || (hr !== null && hr > 100)) {
    return {
      disease: "COPD",
      prediction: 0,
      probability: 42.0,
      risk: "Moderate" as const,
      message: "Mild-to-moderate respiratory strain (GOLD monitoring range). Review baseline SpO2 and symptoms.",
      model: "gold_copd_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  return {
    disease: "COPD",
    prediction: 0,
    probability: 8.0,
    risk: "Low" as const,
    message: "Oxygenation and respiratory vitals are within stable baseline range.",
    model: "gold_copd_clinical_engine",
    disclaimer: DISCLAIMER,
  };
}

export function evaluateAsthmaLocal(data: Record<string, any>) {
  const readings = (data.readings && typeof data.readings === "object" ? data.readings : data) as Record<string, any>;
  const spo2 = numOrNull(readings, ["spo2", "SpO2", "oxygenSaturation"]);
  const rr = numOrNull(readings, ["respiratoryRate", "respiratory_rate", "rr"]);
  const peakFlow = numOrNull(readings, ["peakFlow", "peak_flow", "pef"]);
  const hr = numOrNull(readings, ["heartRate", "heart_rate", "pulse"]);

  if (spo2 === null && peakFlow === null && rr === null) {
    return {
      disease: "Asthma",
      prediction: null,
      probability: null,
      risk: "Incomplete" as const,
      missingFields: ["spo2 or peakFlow or respiratoryRate"],
      message: "Provide SpO2, peak expiratory flow, or respiratory rate to evaluate asthma status.",
      model: "gina_asthma_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }

  if (
    (spo2 !== null && spo2 < 92) ||
    (rr !== null && rr > 24) ||
    (peakFlow !== null && peakFlow < 250) ||
    (hr !== null && hr > 120)
  ) {
    return {
      disease: "Asthma",
      prediction: 1,
      probability: 80.0,
      risk: "High" as const,
      message: "Red-zone asthma indicators detected (GINA exacerbation criteria). Prompt evaluation recommended.",
      model: "gina_asthma_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  if (
    (spo2 !== null && spo2 <= 94) ||
    (rr !== null && rr > 20) ||
    (peakFlow !== null && peakFlow < 350) ||
    (hr !== null && hr > 100)
  ) {
    return {
      disease: "Asthma",
      prediction: 0,
      probability: 38.0,
      risk: "Moderate" as const,
      message: "Yellow-zone asthma indicators detected. Monitor peak flow and reliever medication usage.",
      model: "gina_asthma_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  return {
    disease: "Asthma",
    prediction: 0,
    probability: 7.0,
    risk: "Low" as const,
    message: "Asthma respiratory indicators are within normal green-zone range.",
    model: "gina_asthma_clinical_engine",
    disclaimer: DISCLAIMER,
  };
}

export function evaluateCkdLocal(data: Record<string, any>) {
  const readings = (data.readings && typeof data.readings === "object" ? data.readings : data) as Record<string, any>;
  const creatinine = numOrNull(readings, ["creatinine", "serum_creatinine"]);
  const egfr = numOrNull(readings, ["egfr", "eGFR"]);
  const systolic = numOrNull(readings, ["systolic", "sysBP"]);
  const diastolic = numOrNull(readings, ["diastolic", "diaBP"]);

  if (creatinine === null && egfr === null) {
    return {
      disease: "CKD",
      prediction: null,
      probability: null,
      risk: "Incomplete" as const,
      missingFields: ["egfr or creatinine"],
      message: "Provide eGFR or serum creatinine to perform KDIGO renal staging.",
      model: "kdigo_ckd_staging_engine",
      disclaimer: DISCLAIMER,
    };
  }

  if (
    (egfr !== null && egfr < 30) ||
    (creatinine !== null && creatinine >= 3.0) ||
    (systolic !== null && systolic >= 160)
  ) {
    return {
      disease: "CKD",
      prediction: 1,
      probability: 78.0,
      risk: "High" as const,
      message: "Advanced renal impairment indicators (KDIGO G4/G5 or severe hypertension). Nephrology review advised.",
      model: "kdigo_ckd_staging_engine",
      disclaimer: DISCLAIMER,
    };
  }
  if (
    (egfr !== null && egfr < 60) ||
    (creatinine !== null && creatinine > 1.3) ||
    (systolic !== null && systolic >= 135) ||
    (diastolic !== null && diastolic >= 85)
  ) {
    return {
      disease: "CKD",
      prediction: 0,
      probability: 35.0,
      risk: "Moderate" as const,
      message: "Mild-to-moderate renal or blood pressure elevation (KDIGO G3 or borderline BP). Continue monitoring.",
      model: "kdigo_ckd_staging_engine",
      disclaimer: DISCLAIMER,
    };
  }
  return {
    disease: "CKD",
    prediction: 0,
    probability: 6.0,
    risk: "Low" as const,
    message: "Renal filtration markers and blood pressure are within normal KDIGO baseline range.",
    model: "kdigo_ckd_staging_engine",
    disclaimer: DISCLAIMER,
  };
}

export function evaluateObesityLocal(data: Record<string, any>) {
  const readings = (data.readings && typeof data.readings === "object" ? data.readings : data) as Record<string, any>;
  let bmi = numOrNull(readings, ["bmi", "BMI"]);
  const weight = numOrNull(readings, ["weight", "weightKg"]);
  const height = numOrNull(readings, ["height", "heightCm"]);

  if (bmi === null && weight !== null && height !== null && height > 0) {
    const hm = height / 100;
    bmi = Math.round((weight / (hm * hm)) * 10) / 10;
  }

  if (bmi === null) {
    return {
      disease: "Obesity",
      prediction: null,
      probability: null,
      risk: "Incomplete" as const,
      missingFields: ["bmi (or weight & height)"],
      message: "Provide BMI or weight and height to evaluate metabolic weight category.",
      model: "who_bmi_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }

  if (bmi >= 35) {
    return {
      disease: "Obesity",
      prediction: 1,
      probability: 75.0,
      risk: "High" as const,
      bmi,
      message: `Class II/III obesity range (BMI ${bmi.toFixed(1)} kg/m²). Structured cardiometabolic management recommended.`,
      model: "who_bmi_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  if (bmi >= 30 || bmi < 18.5) {
    return {
      disease: "Obesity",
      prediction: 0,
      probability: 40.0,
      risk: "Moderate" as const,
      bmi,
      message: `${bmi < 18.5 ? "Underweight" : "Class I Obesity"} range (BMI ${bmi.toFixed(1)} kg/m²). Nutritional and clinical follow-up advised.`,
      model: "who_bmi_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  return {
    disease: "Obesity",
    prediction: 0,
    probability: bmi >= 25 ? 15.0 : 5.0,
    risk: "Low" as const,
    bmi,
    message:
      bmi >= 25
        ? `Overweight range (BMI ${bmi.toFixed(1)} kg/m²). Maintain preventive nutrition and physical activity.`
        : `Healthy BMI range (${bmi.toFixed(1)} kg/m²).`,
    model: "who_bmi_clinical_engine",
    disclaimer: DISCLAIMER,
  };
}

export function evaluateThyroidLocal(data: Record<string, any>) {
  const readings = (data.readings && typeof data.readings === "object" ? data.readings : data) as Record<string, any>;
  const tsh = numOrNull(readings, ["tsh", "TSH"]);
  const t3 = numOrNull(readings, ["t3", "T3"]);
  const t4 = numOrNull(readings, ["t4", "T4", "ft4"]);

  if (tsh === null) {
    return {
      disease: "Thyroid",
      prediction: null,
      probability: null,
      risk: "Incomplete" as const,
      missingFields: ["tsh"],
      message: "Provide TSH level to evaluate thyroid function.",
      model: "ata_thyroid_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }

  const t4High =
    t4 !== null && (t4 > 3.5 ? t4 < 3.5 || t4 > 15.0 : t4 < 0.6 || t4 > 2.5);
  const t4Mod =
    t4 !== null && (t4 > 3.5 ? t4 < 4.5 || t4 > 12.5 : t4 < 0.8 || t4 > 1.8);
  const t3High =
    t3 !== null && (t3 > 15.0 ? t3 < 60.0 || t3 > 250.0 : t3 < 1.5 || t3 > 5.5);
  const t3Mod =
    t3 !== null && (t3 > 15.0 ? t3 < 80.0 || t3 > 200.0 : t3 < 2.0 || t3 > 4.4);

  if (tsh < 0.1 || tsh > 10.0 || t4High || t3High) {
    return {
      disease: "Thyroid",
      prediction: 1,
      probability: 74.0,
      risk: "High" as const,
      message: `Markedly abnormal thyroid hormone marker (TSH ${tsh} mIU/L). Endocrinology review advised.`,
      model: "ata_thyroid_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  if (tsh < 0.4 || tsh > 4.5 || t4Mod || t3Mod) {
    return {
      disease: "Thyroid",
      prediction: 0,
      probability: 36.0,
      risk: "Moderate" as const,
      message: `Subclinical / borderline thyroid marker (TSH ${tsh} mIU/L). Repeat thyroid panel recommended.`,
      model: "ata_thyroid_clinical_engine",
      disclaimer: DISCLAIMER,
    };
  }
  return {
    disease: "Thyroid",
    prediction: 0,
    probability: 6.0,
    risk: "Low" as const,
    message: `Euthyroid hormone range (TSH ${tsh} mIU/L).`,
    model: "ata_thyroid_clinical_engine",
    disclaimer: DISCLAIMER,
  };
}

export function evaluateGeneralVitalsLocal(
  condition: string,
  readings: Record<string, any>
) {
  const systolic = numOrNull(readings, ["systolic", "sysBP"]);
  const diastolic = numOrNull(readings, ["diastolic", "diaBP"]);
  const hr = numOrNull(readings, ["heartRate", "heart_rate", "pulse"]);
  const spo2 = numOrNull(readings, ["spo2", "SpO2", "oxygenSaturation"]);
  const glucose = numOrNull(readings, ["glucose", "blood_glucose_level"]);
  const hba1c = numOrNull(readings, ["hba1c", "HbA1c", "HbA1c_level"]);
  const temp = numOrNull(readings, ["temperature", "temp"]);
  const rr = numOrNull(readings, ["respiratoryRate", "respiratory_rate"]);

  if (
    [systolic, diastolic, hr, spo2, glucose, hba1c, temp, rr].every((v) => v === null)
  ) {
    return {
      disease: condition || "General",
      prediction: null,
      probability: null,
      risk: "Incomplete" as const,
      missingFields: ["At least one clinical vital sign"],
      message: "No valid clinical readings supplied for risk evaluation.",
      model: "telehealth_vitals_engine",
      disclaimer: DISCLAIMER,
    };
  }

  const highFlags: string[] = [];
  const modFlags: string[] = [];

  if (systolic !== null) {
    if (systolic >= 140 || systolic < 90) highFlags.push(`Systolic BP ${Math.round(systolic)} mmHg`);
    else if (systolic >= 130) modFlags.push(`Elevated Systolic BP ${Math.round(systolic)} mmHg`);
  }
  if (diastolic !== null) {
    if (diastolic >= 90 || diastolic < 55) highFlags.push(`Diastolic BP ${Math.round(diastolic)} mmHg`);
    else if (diastolic >= 85) modFlags.push(`Borderline Diastolic BP ${Math.round(diastolic)} mmHg`);
  }
  if (hr !== null) {
    if (hr > 110 || hr < 45) highFlags.push(`Heart Rate ${Math.round(hr)} bpm`);
    else if (hr > 100 || hr < 50) modFlags.push(`Borderline Heart Rate ${Math.round(hr)} bpm`);
  }
  if (spo2 !== null) {
    if (spo2 < 92) highFlags.push(`SpO2 ${Math.round(spo2)}%`);
    else if (spo2 <= 94) modFlags.push(`Borderline SpO2 ${Math.round(spo2)}%`);
  }
  if (glucose !== null) {
    if (glucose >= 200 || glucose < 70) highFlags.push(`Blood Glucose ${Math.round(glucose)} mg/dL`);
    else if (glucose >= 140) modFlags.push(`Elevated Blood Glucose ${Math.round(glucose)} mg/dL`);
  }
  if (hba1c !== null) {
    if (hba1c >= 6.5) highFlags.push(`HbA1c ${hba1c}%`);
    else if (hba1c >= 5.7) modFlags.push(`Prediabetes HbA1c ${hba1c}%`);
  }
  if (temp !== null) {
    if (temp >= 38.5 || temp < 35.0) highFlags.push(`Temperature ${temp} °C`);
    else if (temp >= 37.6) modFlags.push(`Mild Fever ${temp} °C`);
  }
  if (rr !== null) {
    if (rr > 24 || rr < 10) highFlags.push(`Respiratory Rate ${Math.round(rr)} /min`);
    else if (rr > 20) modFlags.push(`Elevated Respiratory Rate ${Math.round(rr)} /min`);
  }

  if (highFlags.length > 0) {
    return {
      disease: condition || "General",
      prediction: 1,
      probability: null,
      risk: "High" as const,
      message: `Attention needed: ${highFlags.join(", ")}.`,
      model: "telehealth_vitals_engine",
      disclaimer: DISCLAIMER,
    };
  }
  if (modFlags.length > 0) {
    return {
      disease: condition || "General",
      prediction: 0,
      probability: null,
      risk: "Moderate" as const,
      message: `Monitor closely: ${modFlags.join(", ")}.`,
      model: "telehealth_vitals_engine",
      disclaimer: DISCLAIMER,
    };
  }
  return {
    disease: condition || "General",
    prediction: 0,
    probability: null,
    risk: "Low" as const,
    message: "All recorded vital signs are within normal clinical thresholds.",
    model: "telehealth_vitals_engine",
    disclaimer: DISCLAIMER,
  };
}

export function evaluateUnifiedLocal(payload: {
  condition?: string;
  readings?: Record<string, any>;
  demographics?: Record<string, any>;
  mlProfile?: Record<string, any>;
}) {
  const condition = String(payload.condition || "general").trim();
  const condKey = condition.toLowerCase().replace(/-/g, "_").replace(/\s+/g, "_");
  const readings = (payload.readings || {}) as Record<string, any>;
  const demographics = (payload.demographics || {}) as Record<string, any>;
  const mlProfile = (payload.mlProfile || {}) as Record<string, any>;
  const merged = { ...demographics, ...mlProfile, ...readings };

  if (condKey === "copd") return evaluateCopdLocal({ readings: merged });
  if (condKey === "asthma") return evaluateAsthmaLocal({ readings: merged });
  if (condKey === "ckd" || condKey === "chronic_kidney_disease") return evaluateCkdLocal({ readings: merged });
  if (condKey === "obesity") return evaluateObesityLocal({ readings: merged });
  if (condKey === "thyroid" || condKey === "thyroid_disorder" || condKey === "thyroid_disorders") {
    return evaluateThyroidLocal({ readings: merged });
  }

  if (condKey === "diabetes") {
    const glucose = numOrNull(merged, ["glucose", "blood_glucose_level"]);
    const hba1c = numOrNull(merged, ["hba1c", "HbA1c", "HbA1c_level"]);
    const age = numOrNull(demographics, ["age"]) ?? numOrNull(merged, ["age"]);
    const bmi = numOrNull(merged, ["bmi", "BMI"]) ?? numOrNull(demographics, ["bmi"]);
    const gender = demographics.biological_sex || demographics.gender || merged.gender;

    if (
      glucose !== null &&
      hba1c !== null &&
      age !== null &&
      bmi !== null &&
      isPresent(gender)
    ) {
      return predictDiabetesLocal({
        gender,
        age,
        hypertension: merged.hypertension ?? 0,
        heart_disease: merged.heart_disease ?? 0,
        smoking_history: merged.smoking_history || "No Info",
        bmi,
        HbA1c_level: hba1c,
        blood_glucose_level: glucose,
      });
    }
    if (glucose === null && hba1c === null) {
      return {
        disease: "Diabetes",
        prediction: null,
        probability: null,
        risk: "Incomplete" as const,
        missingFields: ["glucose or hba1c"],
        message: "Provide blood glucose or HbA1c to evaluate diabetes status.",
        model: "ada_glycemic_clinical_engine",
        disclaimer: DISCLAIMER,
      };
    }
    return evaluateGeneralVitalsLocal("Diabetes", readings);
  }

  if (condKey === "hypertension") {
    const sysBP = numOrNull(merged, ["systolic", "sysBP"]);
    const diaBP = numOrNull(merged, ["diastolic", "diaBP"]);
    if (sysBP === null || diaBP === null) {
      const missing: string[] = [];
      if (sysBP === null) missing.push("systolic");
      if (diaBP === null) missing.push("diastolic");
      return {
        disease: "Hypertension",
        prediction: null,
        probability: null,
        risk: "Incomplete" as const,
        missingFields: missing,
        message: "Provide both systolic and diastolic blood pressure to evaluate hypertension.",
        model: "aha_bp_clinical_engine",
        disclaimer: DISCLAIMER,
      };
    }
    return evaluateGeneralVitalsLocal("Hypertension", readings);
  }

  return evaluateGeneralVitalsLocal(condition, readings);
}

export async function evaluateHealthReading(
  condition: string,
  readings: Record<string, any>,
  demographics: Record<string, any> = {},
  mlProfile: Record<string, any> = {}
) {
  const payload = {
    condition,
    readings,
    demographics: {
      age: demographics.age,
      gender: demographics.biological_sex || demographics.gender,
      biological_sex: demographics.biological_sex || demographics.gender,
      smoking_history: demographics.smoking_history,
      height_cm: demographics.height_cm,
      weight_kg: demographics.weight_kg,
    },
    mlProfile,
  };
  return callPythonMlWithFallback("/evaluate", payload, () => evaluateUnifiedLocal(payload));
}
