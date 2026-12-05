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

export function getConditionName(condition: string): string {
  const key = condition.toLowerCase().trim();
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

  if (condition === "hypertension") {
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

export function getRoleHomeRoute(role: string | undefined): string {
  const normalized = (role || "").toLowerCase().trim();
  if (normalized === "doctor") return "/doctor";
  if (normalized === "admin") return "/admin";
  if (normalized === "lab_technician" || normalized === "lab") return "/lab";
  return "/dashboard";
}
