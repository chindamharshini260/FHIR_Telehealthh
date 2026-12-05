import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface DiabetesModelWeights {
  numKeys: string[];
  genderCats: string[];
  smokingCats: string[];
  means: Record<string, number>;
  stds: Record<string, number>;
  weights: number[];
  bias: number;
}

let cachedDiabetesWeights: DiabetesModelWeights | null = null;

function loadDiabetesWeights(): DiabetesModelWeights | null {
  if (cachedDiabetesWeights) return cachedDiabetesWeights;
  const candidatePaths = [
    path.resolve(__dirname, "../../../ml-services/diabetes_weights.json"),
    path.resolve(__dirname, "../../ml-services/diabetes_weights.json"),
    path.resolve(process.cwd(), "ml-services/diabetes_weights.json"),
    path.resolve(process.cwd(), "../ml-services/diabetes_weights.json"),
  ];
  for (const weightsPath of candidatePaths) {
    try {
      if (fs.existsSync(weightsPath)) {
        cachedDiabetesWeights = JSON.parse(fs.readFileSync(weightsPath, "utf8"));
        return cachedDiabetesWeights;
      }
    } catch (err) {
      console.warn("Unable to read diabetes_weights.json:", err);
    }
  }
  return null;
}

export function predictHeartDisease(data: Record<string, any>) {
  let score = -2.5;
  score += (Number(data.age) - 50) * 0.04;
  score += Number(data.sex) === 1 ? 0.6 : 0.0;
  score += (Number(data.cp) - 1) * 0.45;
  score += (Number(data.trestbps) - 120) * 0.015;
  score += (Number(data.chol) - 200) * 0.006;
  score += Number(data.fbs) === 1 ? 0.35 : 0;
  score += (160 - Number(data.thalach)) * 0.02;
  score += Number(data.exang) === 1 ? 0.8 : 0;
  score += Number(data.oldpeak) * 0.55;
  score += Number(data.ca) * 0.65;
  score += Number(data.thal) >= 6 ? 0.75 : 0;

  const prob = 1 / (1 + Math.exp(-score));
  const probability = Math.min(Math.max(Math.round(prob * 10000) / 100, 5), 98);
  const prediction = probability >= 50 ? 1 : 0;
  const risk = prediction === 1 ? "High" : "Low";

  return {
    disease: "Heart Disease",
    prediction,
    risk,
    probability,
  };
}

export function predictHypertension(data: Record<string, any>) {
  let score = -3.2;
  score += Number(data.male) === 1 ? 0.3 : 0;
  score += (Number(data.age) - 40) * 0.035;
  score += Number(data.currentSmoker) === 1 ? 0.4 + Number(data.cigsPerDay) * 0.015 : 0;
  score += Number(data.BPMeds) === 1 ? 0.8 : 0;
  score += Number(data.diabetes) === 1 ? 0.6 : 0;
  score += (Number(data.totChol) - 180) * 0.005;
  score += (Number(data.sysBP) - 120) * 0.045;
  score += (Number(data.diaBP) - 80) * 0.04;
  score += (Number(data.BMI) - 24) * 0.05;
  score += (Number(data.glucose) - 90) * 0.008;

  const prob = 1 / (1 + Math.exp(-score));
  const probability = Math.min(Math.max(Math.round(prob * 10000) / 100, 5), 98);
  const prediction =
    probability >= 50 || Number(data.sysBP) >= 140 || Number(data.diaBP) >= 90 ? 1 : 0;
  const risk = prediction === 1 ? "High" : "Low";

  return {
    disease: "Hypertension",
    prediction,
    risk,
    probability,
  };
}

export function predictDiabetesLocal(data: Record<string, any>) {
  const model = loadDiabetesWeights();
  let probVal = 0.2;

  if (model) {
    const features: number[] = [];
    for (const k of model.numKeys) {
      const val = Number(data[k] ?? model.means[k]);
      const mean = model.means[k] ?? 0;
      const std = model.stds[k] || 1;
      features.push((val - mean) / std);
    }
    const gender = String(data.gender || "Female");
    for (const g of model.genderCats) {
      features.push(gender === g ? 1 : 0);
    }
    const smoking = String(data.smoking_history || "never");
    for (const s of model.smokingCats) {
      features.push(smoking === s ? 1 : 0);
    }
    let z = model.bias;
    for (let i = 0; i < features.length; i++) {
      z += (model.weights[i] || 0) * features[i];
    }
    probVal = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  } else {
    const glucose = Number(data.blood_glucose_level || 110);
    const hba1c = Number(data.HbA1c_level || 5.7);
    const bmi = Number(data.bmi || 25);
    const age = Number(data.age || 45);
    const z =
      -6.5 +
      (hba1c - 5.5) * 1.4 +
      (glucose - 110) * 0.028 +
      (bmi - 25) * 0.08 +
      (age - 45) * 0.03;
    probVal = 1 / (1 + Math.exp(-z));
  }

  const probability = Math.round(probVal * 1000) / 10;
  const prediction = probVal >= 0.5 ? 1 : 0;

  let risk = "Low";
  let message = "Metabolic and glycemic indicators are within normal expected risk range.";
  if (probability >= 60.0) {
    risk = "High";
    message =
      "Elevated glycemic levels and metabolic risk factors indicate high risk for diabetes. Diagnostic evaluation recommended.";
  } else if (probability >= 30.0) {
    risk = "Moderate";
    message =
      "Borderline metabolic indicators detected. Recommend lifestyle modification and periodic glucose monitoring.";
  }

  return {
    disease: "diabetes",
    prediction,
    probability,
    risk,
    message,
    disclaimer:
      "AI-generated risk assessment for clinical decision support only. Final clinical decisions must be made by a qualified healthcare professional.",
  };
}
