import type { PatientDemographics } from "../services/profileService";

export type RiskLevel = "Low" | "Moderate" | "High" | "Monitoring";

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
  creatinine: "Creatinine",
  egfr: "eGFR",
  tsh: "TSH",
  t3: "T3",
  t4: "T4",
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
  creatinine: "mg/dL",
  egfr: "mL/min",
  tsh: "mIU/L",
  t3: "ng/dL",
  t4: "ug/dL",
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

export function evaluateRecordRisk(
  conditionRaw: string,
  readings: Record<string, string | number>
): RiskLevel {
  const condition = conditionRaw.toLowerCase().trim();
  const r = readings || {};

  if (condition === "hypertension" || condition === "general") {
    const sys = Number(r.systolic);
    const dia = Number(r.diastolic);
    if (sys >= 140 || dia >= 90) return "High";
    if (sys >= 130 || dia >= 80) return "Moderate";
    return "Low";
  }

  if (condition === "diabetes") {
    const glucose = Number(r.glucose);
    const hba1c = Number(r.hba1c || 0);
    if (glucose >= 200 || hba1c >= 6.5) return "High";
    if (glucose >= 140 || hba1c >= 5.7) return "Moderate";
    return "Low";
  }

  if (condition === "copd") {
    const spo2 = Number(r.spo2);
    const resp = Number(r.respiratoryRate);
    if (spo2 < 92 || resp > 24) return "High";
    if (spo2 < 95 || resp > 20) return "Moderate";
    return "Low";
  }

  if (condition === "heart_disease") {
    const sys = Number(r.systolic);
    const dia = Number(r.diastolic);
    const spo2 = Number(r.spo2);
    if (sys >= 140 || dia >= 90 || spo2 < 92) return "High";
    if (sys >= 130 || dia >= 80 || spo2 < 95) return "Moderate";
    return "Low";
  }

  if (condition === "asthma") {
    const spo2 = Number(r.spo2);
    const resp = Number(r.respiratoryRate);
    const peak = Number(r.peakFlow);
    if (spo2 < 92 || resp > 24 || peak < 250) return "High";
    if (spo2 < 95 || resp > 20 || peak < 350) return "Moderate";
    return "Low";
  }

  if (condition === "ckd") {
    const cr = Number(r.creatinine);
    const egfr = Number(r.egfr);
    const sys = Number(r.systolic);
    if (cr >= 3 || egfr < 30 || sys >= 160) return "High";
    if (cr >= 1.5 || egfr < 60 || sys >= 140) return "Moderate";
    return "Low";
  }

  if (condition === "obesity") {
    const bmi = Number(r.bmi);
    if (bmi >= 40) return "High";
    if (bmi >= 30) return "Moderate";
    return "Low";
  }

  if (condition === "thyroid") {
    const tsh = Number(r.tsh);
    if (tsh < 0.1 || tsh > 10) return "High";
    if (tsh < 0.4 || tsh > 4.5) return "Moderate";
    return "Low";
  }

  return "Low";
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
  if (normalized === "lab_technician" || normalized === "lab") return "/lab";
  return onboardingCompleted ? "/dashboard" : "/onboarding";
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
  if (explicitBmi !== undefined && explicitBmi !== null && explicitBmi !== "" && Number(explicitBmi) > 0) {
    return Number(Number(explicitBmi).toFixed(1));
  }
  const w = Number(weightKg);
  const h = Number(heightCm);
  if (w > 0 && h > 0) {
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
  const latestWithGlucose = readings.find((r) => r.readings?.glucose !== undefined && r.readings?.glucose !== "");
  const latestWithHba1c = readings.find((r) => r.readings?.hba1c !== undefined && r.readings?.hba1c !== "");
  const latestWithWeight = readings.find((r) => r.readings?.weight !== undefined && r.readings?.weight !== "");
  const latestWithHeight = readings.find((r) => r.readings?.height !== undefined && r.readings?.height !== "");
  const latestWithBmi = readings.find((r) => r.readings?.bmi !== undefined && r.readings?.bmi !== "");
  const latestWithBp = readings.find((r) => r.readings?.systolic !== undefined && r.readings?.systolic !== "");
  const latestWithSmoking = readings.find((r) => r.readings?.smoking_history);

  const age = demographics?.age;
  const sex = demographics?.biological_sex;
  const bmi = computeBmi(
    latestWithWeight?.readings?.weight ?? demographics?.weight_kg,
    latestWithHeight?.readings?.height ?? demographics?.height_cm,
    latestWithBmi?.readings?.bmi
  );
  const glucose = latestWithGlucose?.readings?.glucose;
  const hba1c = latestWithHba1c?.readings?.hba1c;

  const missing: string[] = [];
  if (!age || Number(age) <= 0) missing.push("Age (in Health Profile)");
  if (!sex || (sex !== "Male" && sex !== "Female")) missing.push("Biological Sex (Male/Female)");
  if (!glucose) missing.push("Blood Glucose reading (mg/dL)");
  if (!hba1c) missing.push("HbA1c reading (%)");
  if (!bmi) missing.push("Height & Weight or BMI");

  if (missing.length > 0) {
    return { ready: false, missing };
  }

  const lowerConds = conditions.map((c) => c.toLowerCase());
  const hasHypertension =
    lowerConds.includes("hypertension") || Number(latestWithBp?.readings?.systolic || 0) >= 140 ? 1 : 0;
  const hasHeartDisease = lowerConds.includes("heart_disease") ? 1 : 0;

  return {
    ready: true,
    missing: [],
    payload: {
      patientId,
      gender: sex,
      age: Number(age),
      hypertension: hasHypertension,
      heart_disease: hasHeartDisease,
      smoking_history:
        latestWithSmoking?.readings?.smoking_history ||
        demographics?.smoking_history ||
        "No Info",
      bmi,
      HbA1c_level: Number(hba1c),
      blood_glucose_level: Number(glucose),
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
    (r) =>
      r.readings?.systolic !== undefined &&
      r.readings?.systolic !== "" &&
      r.readings?.diastolic !== undefined &&
      r.readings?.diastolic !== ""
  );
  const latestHr = readings.find((r) => r.readings?.heartRate !== undefined && r.readings?.heartRate !== "");
  const latestGlucose = readings.find((r) => r.readings?.glucose !== undefined && r.readings?.glucose !== "");
  const latestBmiRec = readings.find((r) => r.readings?.bmi !== undefined && r.readings?.bmi !== "");

  const age = mlProfile?.age ?? demographics?.age;
  const male =
    mlProfile?.male !== undefined && mlProfile?.male !== ""
      ? Number(mlProfile.male)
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
  const sysBP = latestBp?.readings?.systolic;
  const diaBP = latestBp?.readings?.diastolic;
  const heartRate = latestHr?.readings?.heartRate;
  const totChol = mlProfile?.totChol;
  const glucose = mlProfile?.glucose ?? latestGlucose?.readings?.glucose;

  const missing: string[] = [];
  if (!sysBP || !diaBP) missing.push("Systolic & Diastolic Blood Pressure reading");
  if (!heartRate) missing.push("Heart Rate reading (BPM)");
  if (!age) missing.push("Age (in Health Profile)");
  if (male === null) missing.push("Biological Sex (Male/Female)");
  if (!bmi) missing.push("Height & Weight or BMI");
  if (totChol === undefined || totChol === null || totChol === "") {
    missing.push("Total Cholesterol baseline (in Hypertension Profile)");
  }
  if (glucose === undefined || glucose === null || glucose === "") {
    missing.push("Baseline or latest Blood Glucose (mg/dL)");
  }

  if (missing.length > 0) {
    return { ready: false, missing };
  }

  const lowerConds = conditions.map((c) => c.toLowerCase());
  const currentSmoker =
    mlProfile?.currentSmoker !== undefined
      ? Number(mlProfile.currentSmoker)
      : demographics?.smoking_history === "current"
      ? 1
      : 0;

  return {
    ready: true,
    missing: [],
    payload: {
      patientId,
      male,
      age: Number(age),
      currentSmoker,
      cigsPerDay: Number(mlProfile?.cigsPerDay ?? (currentSmoker === 1 ? 5 : 0)),
      BPMeds: Number(mlProfile?.BPMeds ?? 0),
      diabetes: Number(mlProfile?.diabetes ?? (lowerConds.includes("diabetes") ? 1 : 0)),
      totChol: Number(totChol),
      sysBP: Number(sysBP),
      diaBP: Number(diaBP),
      BMI: bmi,
      heartRate: Number(heartRate),
      glucose: Number(glucose),
    },
  };
}
