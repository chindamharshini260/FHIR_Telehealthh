import type { PatientDemographics } from "../services/profileService";

export type RiskLevel = "Low" | "Moderate" | "High" | "Incomplete" | "Monitoring";

export const CONDITION_META: Record<
  string,
  { name: string; description: string; summary: string }
> = {
  hypertension: {
    name: "Hypertension",
    description: "Blood pressure & heart rate",
    summary: "Track systolic/diastolic pressure and resting pulse.",
  },
  diabetes: {
    name: "Diabetes",
    description: "Blood glucose, HbA1c & metabolic metrics",
    summary: "Track blood sugar levels, HbA1c, and body metrics.",
  },
  copd: {
    name: "COPD",
    description: "Oxygen saturation, breathing & heart rate",
    summary: "Monitor blood oxygen (SpO2) and respiratory effort.",
  },
  heart_disease: {
    name: "Heart Disease",
    description: "Blood pressure, heart rate & SpO2",
    summary: "Monitor cardiovascular vitals and oxygenation.",
  },
  asthma: {
    name: "Asthma",
    description: "SpO2, respiratory rate & peak flow",
    summary: "Track lung airflow and daily breathing status.",
  },
  ckd: {
    name: "Chronic Kidney Disease",
    description: "Creatinine, eGFR & blood pressure",
    summary: "Track kidney filtration markers and blood pressure.",
  },
  obesity: {
    name: "Obesity",
    description: "Weight, height & BMI",
    summary: "Track weight trends and Body Mass Index.",
  },
  thyroid: {
    name: "Thyroid Disorder",
    description: "TSH, T3 & T4 hormone panel",
    summary: "Monitor thyroid hormone balance.",
  },
  other: {
    name: "Other Condition",
    description: "Custom condition tracking & vitals",
    summary: "Track general vitals and personal condition notes.",
  },
  general: {
    name: "General Wellness",
    description: "Blood pressure, heart rate, SpO2 & BMI",
    summary: "Routine preventive health tracking without a diagnosed condition.",
  },
};

export const CONDITION_GUIDELINE_META: Record<
  string,
  { guideline: string; algorithm: string }
> = {
  heart_disease: {
    guideline: "AHA/ACC Cardiac",
    algorithm: "LogisticRegression + AHA/ACC",
  },
  hypertension: {
    guideline: "AHA/ACC 2017 BP",
    algorithm: "GradientBoosting + AHA/ACC",
  },
  diabetes: {
    guideline: "ADA Glycemic",
    algorithm: "HistGradientBoosting + ADA",
  },
  ckd: {
    guideline: "KDIGO 2024",
    algorithm: "GradientBoosting + KDIGO",
  },
  obesity: {
    guideline: "WHO Adult BMI",
    algorithm: "RandomForest + WHO BMI",
  },
  copd: {
    guideline: "GOLD COPD",
    algorithm: "HistGradientBoosting + GOLD",
  },
  asthma: {
    guideline: "GINA Asthma",
    algorithm: "GradientBoosting + GINA",
  },
  thyroid: {
    guideline: "ATA Thyroid",
    algorithm: "RandomForest + ATA",
  },
};

export const VITAL_LABELS: Record<string, string> = {
  glucose: "Blood Glucose",
  hba1c: "HbA1c",
  weight: "Weight",
  height: "Height",
  bmi: "BMI",
  systolic: "Systolic BP",
  diastolic: "Diastolic BP",
  heartRate: "Heart Rate",
  spo2: "SpO2",
  respiratoryRate: "Respiratory Rate",
  peakFlow: "Peak Flow",
  fev1_l: "FEV1",
  fvc_l: "FVC",
  creatinine: "Creatinine",
  egfr: "eGFR",
  blood_urea_nitrogen: "BUN",
  albumin_serum: "Serum Albumin",
  acr: "Urine ACR",
  tsh: "TSH",
  t3: "T3",
  t4: "T4",
  wheezing: "Wheezing",
  cough: "Chronic Cough",
  night_cough: "Night Cough",
  phlegm: "Phlegm",
  smoking_history: "Smoking History",
};

export const VITAL_UNITS: Record<string, string> = {
  glucose: "mg/dL",
  hba1c: "%",
  weight: "kg",
  height: "cm",
  bmi: "kg/m2",
  systolic: "mmHg",
  diastolic: "mmHg",
  heartRate: "BPM",
  spo2: "%",
  respiratoryRate: "breaths/min",
  peakFlow: "L/min",
  fev1_l: "L",
  fvc_l: "L",
  creatinine: "mg/dL",
  egfr: "mL/min",
  blood_urea_nitrogen: "mg/dL",
  albumin_serum: "g/dL",
  acr: "mg/g",
  tsh: "mIU/L",
  t3: "ng/dL",
  t4: "ug/dL",
  wheezing: "",
  cough: "",
  night_cough: "",
  phlegm: "",
  smoking_history: "",
};

export function getConditionName(
  condition: string,
  details?: Record<string, any> | null
): string {
  const key = condition.toLowerCase().trim();
  if (key === "other" && details?.custom_name) {
    return String(details.custom_name);
  }
  return CONDITION_META[key]?.name || condition;
}

export function getConditionDescription(condition: string): string {
  const key = condition.toLowerCase().trim();
  return CONDITION_META[key]?.description || "Daily clinical vital monitoring";
}

export function getVitalLabel(key: string): string {
  return (
    VITAL_LABELS[key] ||
    key
      .replace(/([A-Z])/g, " $1")
      .replace(/_/g, " ")
      .replace(/^./, (c) => c.toUpperCase())
  );
}

export function getVitalUnit(key: string): string {
  return VITAL_UNITS[key] || "";
}

function safeNum(val: unknown): number | null {
  if (val === undefined || val === null || typeof val === "boolean") return null;
  if (typeof val === "string" && val.trim() === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

/**
 * Null-safe fallback risk evaluator aligned with the backend/Python clinical engines.
 * Never treats empty strings as 0 and treats 120/80 mmHg as Low risk.
 */
export function evaluateRecordRisk(
  conditionRaw: string,
  readings: Record<string, string | number>
): RiskLevel {
  const condition = conditionRaw.toLowerCase().trim();
  const r = readings || {};

  if (condition === "hypertension") {
    const sys = safeNum(r.systolic);
    const dia = safeNum(r.diastolic);
    if (sys === null || dia === null) return "Incomplete";
    if (sys >= 140 || sys < 90 || dia >= 90 || dia < 55) return "High";
    if (sys >= 130 || dia >= 85) return "Moderate";
    return "Low";
  }

  if (condition === "diabetes") {
    const glucose = safeNum(r.glucose);
    const hba1c = safeNum(r.hba1c);
    if (glucose === null && hba1c === null) return "Incomplete";
    if ((glucose !== null && (glucose >= 200 || glucose < 70)) || (hba1c !== null && hba1c >= 6.5)) {
      return "High";
    }
    if ((glucose !== null && glucose >= 140) || (hba1c !== null && hba1c >= 5.7)) {
      return "Moderate";
    }
    return "Low";
  }

  if (condition === "copd") {
    const spo2 = safeNum(r.spo2);
    const resp = safeNum(r.respiratoryRate);
    const hr = safeNum(r.heartRate);
    if (spo2 === null) return "Incomplete";
    if (spo2 < 90 || (resp !== null && (resp > 24 || resp < 10)) || (hr !== null && (hr > 120 || hr < 45))) {
      return "High";
    }
    if (spo2 <= 94 || (resp !== null && resp > 20) || (hr !== null && hr > 100)) {
      return "Moderate";
    }
    return "Low";
  }

  if (condition === "asthma") {
    const spo2 = safeNum(r.spo2);
    const resp = safeNum(r.respiratoryRate);
    const peak = safeNum(r.peakFlow);
    if (spo2 === null && peak === null && resp === null) return "Incomplete";
    if (
      (spo2 !== null && spo2 < 92) ||
      (resp !== null && resp > 24) ||
      (peak !== null && peak < 250)
    ) {
      return "High";
    }
    if (
      (spo2 !== null && spo2 <= 94) ||
      (resp !== null && resp > 20) ||
      (peak !== null && peak < 350)
    ) {
      return "Moderate";
    }
    return "Low";
  }

  if (condition === "ckd") {
    const cr = safeNum(r.creatinine);
    const egfr = safeNum(r.egfr);
    const sys = safeNum(r.systolic);
    if (cr === null && egfr === null) return "Incomplete";
    if ((cr !== null && cr >= 3.0) || (egfr !== null && egfr < 30) || (sys !== null && sys >= 160)) {
      return "High";
    }
    if ((cr !== null && cr > 1.3) || (egfr !== null && egfr < 60) || (sys !== null && sys >= 135)) {
      return "Moderate";
    }
    return "Low";
  }

  if (condition === "obesity") {
    let bmi = safeNum(r.bmi);
    const w = safeNum(r.weight);
    const h = safeNum(r.height);
    if (bmi === null && w !== null && h !== null && h > 0) {
      bmi = Number((w / Math.pow(h / 100, 2)).toFixed(1));
    }
    if (bmi === null) return "Incomplete";
    if (bmi >= 35) return "High";
    if (bmi >= 30 || bmi < 18.5) return "Moderate";
    return "Low";
  }

  if (condition === "thyroid") {
    const tsh = safeNum(r.tsh);
    if (tsh === null) return "Incomplete";
    if (tsh < 0.1 || tsh > 10.0) return "High";
    if (tsh < 0.4 || tsh > 4.5) return "Moderate";
    return "Low";
  }

  // heart_disease daily telemetry, general, or other
  const sys = safeNum(r.systolic);
  const dia = safeNum(r.diastolic);
  const hr = safeNum(r.heartRate);
  const spo2 = safeNum(r.spo2);
  const glucose = safeNum(r.glucose);
  if ([sys, dia, hr, spo2, glucose].every((v) => v === null)) return "Incomplete";

  if (
    (sys !== null && (sys >= 140 || sys < 90)) ||
    (dia !== null && (dia >= 90 || dia < 55)) ||
    (hr !== null && (hr > 110 || hr < 45)) ||
    (spo2 !== null && spo2 < 92) ||
    (glucose !== null && (glucose >= 200 || glucose < 70))
  ) {
    return "High";
  }
  if (
    (sys !== null && sys >= 130) ||
    (dia !== null && dia >= 85) ||
    (hr !== null && (hr > 100 || hr < 50)) ||
    (spo2 !== null && spo2 <= 94) ||
    (glucose !== null && glucose >= 140)
  ) {
    return "Moderate";
  }
  return "Low";
}

export function resolveReadingRisk(record: {
  condition: string;
  readings: Record<string, string | number>;
  risk_level?: string | null;
}): RiskLevel {
  const backendRisk = record.risk_level;
  if (
    backendRisk === "Low" ||
    backendRisk === "Moderate" ||
    backendRisk === "High" ||
    backendRisk === "Incomplete"
  ) {
    return backendRisk;
  }
  return evaluateRecordRisk(record.condition, record.readings);
}

export function getPatientFriendlyRecommendations(
  risk: RiskLevel,
  condition?: string
): string[] {
  const c = (condition || "").toLowerCase();
  const base: string[] = [];

  if (risk === "High") {
    base.push("Your latest reading is above the expected safe range. Please schedule or message your doctor promptly.");
    base.push("Avoid strenuous exertion until your clinician reviews your updated measurements.");
  } else if (risk === "Moderate") {
    base.push("One or more readings are mildly elevated. Re-check your vitals after 15 minutes of quiet rest.");
    base.push("Keep logging daily measurements so your care team can monitor your trend.");
  } else if (risk === "Incomplete") {
    base.push("Your latest entry is missing one or more required vitals for a full condition risk score.");
    base.push("Log the complete set of measurements in Health Monitoring for accurate assessment.");
  } else if (risk === "Monitoring") {
    base.push("Add your first health reading to establish a personal monitoring baseline.");
  } else {
    base.push("Your recent measurements are within expected clinical targets. Keep up your daily tracking routine.");
  }

  if (c === "hypertension" || c === "heart_disease") {
    base.push("Limit high-sodium foods today and take prescribed blood pressure medications at the same time each day.");
  } else if (c === "diabetes") {
    base.push("Stay hydrated with water, choose balanced fiber-rich meals, and log fasting or post-meal glucose readings.");
  } else if (c === "copd" || c === "asthma") {
    base.push("Keep your prescribed inhaler accessible, avoid smoke or dust triggers, and track oxygen saturation if shortness of breath increases.");
  } else {
    base.push("Maintain balanced hydration, regular light movement, and attend your scheduled follow-up appointments.");
  }

  return base;
}

export function getRoleHomeRoute(
  role: string | undefined,
  onboardingCompleted = true
): string {
  const normalized = (role || "").toLowerCase().trim();
  if (normalized === "doctor") return "/doctor";
  if (normalized === "admin") return "/admin";
  if (normalized === "patient") return onboardingCompleted ? "/dashboard" : "/onboarding";
  return "/login";
}

export interface MlReadinessCheck {
  ready: boolean;
  missing: string[];
  payload?: Record<string, any>;
}

function computeBmi(
  weightKg?: number | string | null,
  heightCm?: number | string | null,
  explicitBmi?: number | string | null
): number | null {
  const explicit = safeNum(explicitBmi);
  if (explicit !== null && explicit > 0) {
    return Number(explicit.toFixed(1));
  }
  const w = safeNum(weightKg);
  const h = safeNum(heightCm);
  if (w !== null && h !== null && w > 0 && h > 0) {
    const hm = h / 100;
    return Number((w / (hm * hm)).toFixed(1));
  }
  return null;
}

export function checkDiabetesMlReadiness(
  patientId: string,
  demographics: PatientDemographics | undefined,
  readings: Array<{ condition: string; readings: Record<string, any> }>,
  conditions: string[]
): MlReadinessCheck {
  const latestWithGlucose = readings.find((r) => safeNum(r.readings?.glucose) !== null);
  const latestWithHba1c = readings.find((r) => safeNum(r.readings?.hba1c) !== null);
  const latestWithWeight = readings.find((r) => safeNum(r.readings?.weight) !== null);
  const latestWithHeight = readings.find((r) => safeNum(r.readings?.height) !== null);
  const latestWithBmi = readings.find((r) => safeNum(r.readings?.bmi) !== null);
  const latestWithBp = readings.find((r) => safeNum(r.readings?.systolic) !== null);
  const latestWithSmoking = readings.find((r) => r.readings?.smoking_history);

  const age = safeNum(demographics?.age);
  const sex = demographics?.biological_sex;
  const bmi = computeBmi(
    latestWithWeight?.readings?.weight ?? demographics?.weight_kg,
    latestWithHeight?.readings?.height ?? demographics?.height_cm,
    latestWithBmi?.readings?.bmi
  );
  const glucose = safeNum(latestWithGlucose?.readings?.glucose);
  const hba1c = safeNum(latestWithHba1c?.readings?.hba1c);

  const missing: string[] = [];
  if (age === null || age <= 0) missing.push("Age (in Health Profile)");
  if (!sex || (sex !== "Male" && sex !== "Female")) missing.push("Biological Sex (Male/Female)");
  if (glucose === null) missing.push("Blood Glucose reading (mg/dL)");
  if (hba1c === null) missing.push("HbA1c reading (%)");
  if (bmi === null) missing.push("Height & Weight or BMI");

  if (missing.length > 0) {
    return { ready: false, missing };
  }

  const lowerConds = conditions.map((c) => c.toLowerCase());
  const latestSys = safeNum(latestWithBp?.readings?.systolic);
  const hasHypertension =
    lowerConds.includes("hypertension") || (latestSys !== null && latestSys >= 140) ? 1 : 0;
  const hasHeartDisease = lowerConds.includes("heart_disease") ? 1 : 0;

  return {
    ready: true,
    missing: [],
    payload: {
      patientId,
      gender: sex,
      age,
      hypertension: hasHypertension,
      heart_disease: hasHeartDisease,
      smoking_history:
        latestWithSmoking?.readings?.smoking_history ||
        demographics?.smoking_history ||
        "No Info",
      bmi,
      HbA1c_level: hba1c,
      blood_glucose_level: glucose,
    },
  };
}

export function checkHypertensionMlReadiness(
  patientId: string,
  demographics: PatientDemographics | undefined,
  readings: Array<{ condition: string; readings: Record<string, any> }>,
  mlProfile: Record<string, any> | null | undefined,
  conditions: string[]
): MlReadinessCheck {
  const latestBp = readings.find(
    (r) => safeNum(r.readings?.systolic) !== null && safeNum(r.readings?.diastolic) !== null
  );
  const latestHr = readings.find((r) => safeNum(r.readings?.heartRate) !== null);
  const latestGlucose = readings.find((r) => safeNum(r.readings?.glucose) !== null);
  const latestBmiRec = readings.find((r) => safeNum(r.readings?.bmi) !== null);

  const age = safeNum(mlProfile?.age) ?? safeNum(demographics?.age);
  const mlMale = safeNum(mlProfile?.male);
  const male =
    mlMale !== null
      ? mlMale
      : demographics?.biological_sex === "Male"
      ? 1
      : demographics?.biological_sex === "Female"
      ? 0
      : null;

  const bmi = computeBmi(
    demographics?.weight_kg,
    demographics?.height_cm,
    mlProfile?.BMI ?? latestBmiRec?.readings?.bmi
  );
  const sysBP = safeNum(latestBp?.readings?.systolic);
  const diaBP = safeNum(latestBp?.readings?.diastolic);
  const heartRate = safeNum(latestHr?.readings?.heartRate);
  const totChol = safeNum(mlProfile?.totChol);
  const glucose = safeNum(mlProfile?.glucose) ?? safeNum(latestGlucose?.readings?.glucose);

  const missing: string[] = [];
  if (sysBP === null || diaBP === null) missing.push("Systolic & Diastolic Blood Pressure reading");
  if (heartRate === null) missing.push("Heart Rate reading (BPM)");
  if (age === null) missing.push("Age (in Health Profile)");
  if (male === null) missing.push("Biological Sex (Male/Female)");
  if (bmi === null) missing.push("Height & Weight or BMI");
  if (totChol === null) {
    missing.push("Total Cholesterol baseline (in Hypertension Profile)");
  }
  if (glucose === null) {
    missing.push("Baseline or latest Blood Glucose (mg/dL)");
  }

  if (missing.length > 0) {
    return { ready: false, missing };
  }

  const lowerConds = conditions.map((c) => c.toLowerCase());
  const currentSmoker =
    safeNum(mlProfile?.currentSmoker) !== null
      ? safeNum(mlProfile?.currentSmoker)!
      : demographics?.smoking_history === "current"
      ? 1
      : 0;

  return {
    ready: true,
    missing: [],
    payload: {
      patientId,
      male,
      age,
      currentSmoker,
      cigsPerDay: safeNum(mlProfile?.cigsPerDay) ?? (currentSmoker === 1 ? 5 : 0),
      BPMeds: safeNum(mlProfile?.BPMeds) ?? 0,
      diabetes: safeNum(mlProfile?.diabetes) ?? (lowerConds.includes("diabetes") ? 1 : 0),
      totChol,
      sysBP,
      diaBP,
      BMI: bmi,
      heartRate,
      glucose,
    },
  };
}

export function checkHeartDiseaseUciReadiness(
  patientId: string,
  demographics: PatientDemographics | undefined,
  readings: Record<string, any>
): MlReadinessCheck {
  const age = safeNum(readings.age) ?? safeNum(demographics?.age);
  const sex =
    safeNum(readings.sex) ??
    (demographics?.biological_sex === "Male"
      ? 1
      : demographics?.biological_sex === "Female"
      ? 0
      : null);
  const cp = safeNum(readings.cp);
  const trestbps = safeNum(readings.trestbps) ?? safeNum(readings.systolic);
  const chol = safeNum(readings.chol);
  const fbs = safeNum(readings.fbs);
  const restecg = safeNum(readings.restecg);
  // Stress-test max HR (thalach) must NOT be fabricated from resting heartRate
  const thalach = safeNum(readings.thalach);
  const exang = safeNum(readings.exang);
  const oldpeak = safeNum(readings.oldpeak);
  const slope = safeNum(readings.slope);
  const ca = safeNum(readings.ca);
  const thal = safeNum(readings.thal);

  const missing: string[] = [];
  if (age === null) missing.push("Age");
  if (sex === null) missing.push("Sex");
  if (cp === null) missing.push("Chest Pain Type (cp 1-4)");
  if (trestbps === null) missing.push("Resting BP (trestbps)");
  if (chol === null) missing.push("Serum Cholesterol (chol)");
  if (fbs === null) missing.push("Fasting Blood Sugar >120 (fbs 0/1)");
  if (restecg === null) missing.push("Resting ECG (0-2)");
  if (thalach === null) missing.push("Exercise Max Heart Rate (thalach)");
  if (exang === null) missing.push("Exercise-Induced Angina (exang 0/1)");
  if (oldpeak === null) missing.push("ST Depression (oldpeak)");
  if (slope === null) missing.push("ST Slope (1-3)");
  if (ca === null) missing.push("Major Vessels Fluoroscopy (ca 0-3)");
  if (thal === null) missing.push("Thalassemia Test (thal 3/6/7)");

  if (missing.length > 0) {
    return { ready: false, missing };
  }

  return {
    ready: true,
    missing: [],
    payload: {
      patientId,
      age,
      sex,
      cp,
      trestbps,
      chol,
      fbs,
      restecg,
      thalach,
      exang,
      oldpeak,
      slope,
      ca,
      thal,
    },
  };
}
