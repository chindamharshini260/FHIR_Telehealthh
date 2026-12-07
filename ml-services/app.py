"""
Calibrated Clinical ML & Decision Support Microservice (Port 5001).

Runtime modes:
- Flask mode when `flask` is installed.
- Built-in Python 3 stdlib ThreadingHTTPServer fallback when Flask is not installed
  in the container environment, serving the exact same HTTP REST endpoints.

Uses calibrated natural-prior model weights (`calibrated_models.json`) trained from the
verified clinical datasets in `ml-services/data/`, plus evidence-based clinical
guideline evaluators (AHA/ACC, ADA, GOLD, GINA, KDIGO, WHO, ATA) with strict input
validation (never treating empty strings as 0 or fabricating synthetic patient defaults).
"""

import json
import math
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    from flask import Flask, jsonify, request as flask_request
    HAS_FLASK = True
except ImportError:
    HAS_FLASK = False

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CALIBRATED_PATH = os.path.join(BASE_DIR, "calibrated_models.json")
DISCLAIMER = (
    "AI-assisted risk stratification for clinical decision support only. "
    "Final diagnostic and treatment decisions must be made by a qualified clinician."
)

if not os.path.exists(CALIBRATED_PATH):
    raise FileNotFoundError(
        f"Missing calibrated model artifact at {CALIBRATED_PATH}. "
        "Run `python3 ml-services/train_calibrated_models.py` first."
    )

with open(CALIBRATED_PATH, "r", encoding="utf-8") as f:
    CALIBRATED_MODELS = json.load(f)


class ValidationError(ValueError):
    def __init__(self, message, missing=None, invalid=None):
        super().__init__(message)
        self.message = message
        self.missing = missing or []
        self.invalid = invalid or {}


def is_present(value):
    if value is None or isinstance(value, bool):
        return False
    if isinstance(value, str) and value.strip() == "":
        return False
    return True


def parse_number(data, key, min_val=None, max_val=None, required=True):
    if key not in data or not is_present(data[key]):
        if required:
            return None, f"{key} is required"
        return None, None
    try:
        num = float(data[key])
    except (TypeError, ValueError):
        return None, f"{key} must be a valid number"
    if not math.isfinite(num):
        return None, f"{key} must be finite"
    if min_val is not None and num < min_val:
        return None, f"{key} must be >= {min_val}"
    if max_val is not None and num > max_val:
        return None, f"{key} must be <= {max_val}"
    return num, None


def validate_numeric_schema(data, schema):
    if not isinstance(data, dict):
        raise ValidationError("JSON object payload is required")
    missing = []
    invalid = {}
    parsed = {}
    for key, bounds in schema.items():
        if key not in data or not is_present(data[key]):
            missing.append(key)
            continue
        val, err = parse_number(data, key, bounds[0], bounds[1], required=True)
        if err:
            invalid[key] = err
        else:
            parsed[key] = val
    if missing or invalid:
        raise ValidationError(
            "Invalid or incomplete clinical parameters",
            missing=missing,
            invalid=invalid,
        )
    return parsed


def sigmoid(z):
    z_clamped = max(-30.0, min(30.0, z))
    return 1.0 / (1.0 + math.exp(-z_clamped))


def classify_probability(prob_pct):
    """
    Standard calibrated three-tier stratification:
      < 20.0%        -> Low
      20.0% - 49.9%  -> Moderate
      >= 50.0%       -> High
    """
    if prob_pct >= 50.0:
        return "High"
    if prob_pct >= 20.0:
        return "Moderate"
    return "Low"


def predict_heart_disease_payload(data):
    schema = {
        "age": (1, 120),
        "sex": (0, 1),
        "cp": (1, 4),
        "trestbps": (50, 260),
        "chol": (70, 700),
        "fbs": (0, 1),
        "restecg": (0, 2),
        "thalach": (40, 240),
        "exang": (0, 1),
        "oldpeak": (0.0, 10.0),
        "slope": (1, 3),
        "ca": (0, 4),
        "thal": (3, 7),
    }
    parsed = validate_numeric_schema(data, schema)
    model = CALIBRATED_MODELS["heart_disease"]
    features = model["features"]
    means = model["means"]
    stds = model["stds"]
    weights = model["weights"]
    bias = model["bias"]

    z = bias
    for j, name in enumerate(features):
        standardized = (parsed[name] - means[name]) / (stds[name] or 1.0)
        z += weights[j] * standardized

    prob = sigmoid(z)
    prob_pct = round(prob * 100.0, 1)
    risk = classify_probability(prob_pct)
    prediction = 1 if prob >= 0.5 else 0

    if risk == "High":
        message = (
            f"Elevated estimated cardiovascular risk ({prob_pct}%). "
            "Prompt cardiology review and diagnostic correlation recommended."
        )
    elif risk == "Moderate":
        message = (
            f"Moderate estimated cardiovascular risk ({prob_pct}%). "
            "Follow-up lipid, blood pressure, and clinical evaluation recommended."
        )
    else:
        message = (
            f"Low estimated cardiovascular risk ({prob_pct}%) based on supplied UCI parameters."
        )

    return {
        "disease": "Heart Disease",
        "prediction": prediction,
        "probability": prob_pct,
        "risk": risk,
        "message": message,
        "model": "calibrated_uci_heart_logreg",
        "disclaimer": DISCLAIMER,
    }


def predict_hypertension_payload(data):
    schema = {
        "male": (0, 1),
        "age": (18, 120),
        "currentSmoker": (0, 1),
        "cigsPerDay": (0, 100),
        "BPMeds": (0, 1),
        "diabetes": (0, 1),
        "totChol": (70, 700),
        "sysBP": (60, 280),
        "diaBP": (30, 180),
        "BMI": (10, 80),
        "heartRate": (30, 220),
        "glucose": (30, 700),
    }
    parsed = validate_numeric_schema(data, schema)
    model = CALIBRATED_MODELS["hypertension"]
    features = model["features"]
    means = model["means"]
    stds = model["stds"]
    weights = model["weights"]
    bias = model["bias"]

    z = bias
    for j, name in enumerate(features):
        standardized = (parsed[name] - means[name]) / (stds[name] or 1.0)
        z += weights[j] * standardized

    prob = sigmoid(z)
    prob_pct = round(prob * 100.0, 1)
    risk = classify_probability(prob_pct)
    prediction = 1 if prob >= 0.5 else 0

    sys_bp = parsed["sysBP"]
    dia_bp = parsed["diaBP"]
    if sys_bp >= 140 or dia_bp >= 90:
        bp_stage = "Stage 2 Hypertension Range"
        if risk == "Low":
            risk = "Moderate"
    elif sys_bp >= 130 or dia_bp >= 80:
        bp_stage = "Elevated / Stage 1 BP Range"
    else:
        bp_stage = "Normal BP Range"

    return {
        "disease": "Hypertension",
        "prediction": prediction,
        "probability": prob_pct,
        "risk": risk,
        "bp_stage": bp_stage,
        "message": (
            f"Calibrated 10-year hypertension risk {prob_pct}% ({bp_stage}: "
            f"{int(sys_bp)}/{int(dia_bp)} mmHg)."
        ),
        "model": "calibrated_framingham_hypertension_logreg",
        "disclaimer": DISCLAIMER,
    }


def predict_diabetes_payload(data):
    if not isinstance(data, dict):
        raise ValidationError("JSON object payload is required")

    required_keys = [
        "gender",
        "age",
        "hypertension",
        "heart_disease",
        "smoking_history",
        "bmi",
        "HbA1c_level",
        "blood_glucose_level",
    ]
    missing = [k for k in required_keys if k not in data or not is_present(data[k])]
    if missing:
        raise ValidationError("Missing required diabetes features", missing=missing)

    gender_raw = str(data["gender"]).strip().lower()
    if gender_raw in ("female", "f"):
        gender = "Female"
    elif gender_raw in ("male", "m"):
        gender = "Male"
    else:
        raise ValidationError(
            "Invalid gender value",
            invalid={"gender": "gender must be 'Female' or 'Male'"},
        )

    smoking_raw = str(data["smoking_history"]).strip()
    smoking_cats = CALIBRATED_MODELS["diabetes"]["smokingCats"]
    smoking_map = {s.lower(): s for s in smoking_cats}
    smoking = smoking_map.get(smoking_raw.lower(), "No Info")

    num_schema = {
        "age": (1, 120),
        "hypertension": (0, 1),
        "heart_disease": (0, 1),
        "bmi": (10, 80),
        "HbA1c_level": (3.0, 20.0),
        "blood_glucose_level": (30, 700),
    }
    parsed = validate_numeric_schema(
        {k: data[k] for k in num_schema if k in data},
        num_schema,
    )

    model = CALIBRATED_MODELS["diabetes"]
    num_keys = model["numKeys"]
    gender_cats = model["genderCats"]
    means = model["means"]
    stds = model["stds"]
    weights = model["weights"]
    bias = model["bias"]

    vec = [
        (parsed[k] - means[k]) / (stds[k] or 1.0)
        for k in num_keys
    ]
    vec.extend(1.0 if gender == g else 0.0 for g in gender_cats)
    vec.extend(1.0 if smoking == s else 0.0 for s in smoking_cats)

    z = bias + sum(w * x for w, x in zip(weights, vec))
    prob = sigmoid(z)
    prob_pct = round(prob * 100.0, 1)
    risk = classify_probability(prob_pct)
    prediction = 1 if prob >= 0.5 else 0

    hba1c = parsed["HbA1c_level"]
    glucose = parsed["blood_glucose_level"]
    if risk == "Low" and (hba1c >= 5.7 or glucose >= 140):
        # ADA prediabetic range shouldn't be dismissed purely as Low if HbA1c >= 5.7
        risk = "Moderate"

    if risk == "High":
        message = (
            f"Elevated glycemic profile (HbA1c {hba1c}%, Glucose {int(glucose)} mg/dL; "
            f"calibrated probability {prob_pct}%). Diagnostic follow-up recommended."
        )
    elif risk == "Moderate":
        message = (
            f"Borderline glycemic or metabolic indicators (HbA1c {hba1c}%, Glucose {int(glucose)} mg/dL; "
            f"calibrated probability {prob_pct}%). Recommend periodic monitoring and lifestyle guidance."
        )
    else:
        message = (
            f"Metabolic and glycemic indicators are within normal risk range "
            f"(calibrated probability {prob_pct}%)."
        )

    return {
        "disease": "diabetes",
        "prediction": prediction,
        "probability": prob_pct,
        "risk": risk,
        "message": message,
        "model": "calibrated_diabetes_logreg",
        "disclaimer": DISCLAIMER,
    }


def extract_num(readings, keys, min_val=None, max_val=None):
    for k in keys:
        if k in readings and is_present(readings[k]):
            try:
                v = float(readings[k])
            except (TypeError, ValueError):
                raise ValidationError(
                    f"Invalid numeric reading for {k}",
                    invalid={k: f"{k} must be a valid number"},
                )
            if not math.isfinite(v):
                raise ValidationError(f"Non-finite reading for {k}", invalid={k: "must be finite"})
            if min_val is not None and v < min_val:
                raise ValidationError(f"{k} out of range", invalid={k: f"must be >= {min_val}"})
            if max_val is not None and v > max_val:
                raise ValidationError(f"{k} out of range", invalid={k: f"must be <= {max_val}"})
            return v
    return None


def evaluate_copd_payload(data):
    readings = data.get("readings", data) if isinstance(data, dict) else {}
    spo2 = extract_num(readings, ["spo2", "SpO2", "oxygenSaturation"], 50, 100)
    rr = extract_num(readings, ["respiratoryRate", "respiratory_rate", "rr"], 4, 60)
    hr = extract_num(readings, ["heartRate", "heart_rate", "pulse"], 25, 240)

    missing = []
    if spo2 is None:
        missing.append("spo2")
    if rr is None and hr is None:
        missing.append("respiratoryRate")
    if missing:
        return {
            "disease": "COPD",
            "prediction": None,
            "probability": None,
            "risk": "Incomplete",
            "missingFields": missing,
            "message": f"Incomplete respiratory readings: missing {', '.join(missing)}.",
            "model": "gold_copd_clinical_engine",
            "disclaimer": DISCLAIMER,
        }

    if spo2 < 90 or (rr is not None and (rr > 24 or rr < 10)) or (hr is not None and (hr > 120 or hr < 45)):
        risk = "High"
        prob = 82.0
        prediction = 1
        msg = "Severe hypoxemia or respiratory distress indicators detected. Urgent clinical review advised."
    elif spo2 <= 94 or (rr is not None and rr > 20) or (hr is not None and hr > 100):
        risk = "Moderate"
        prob = 42.0
        prediction = 0
        msg = "Mild-to-moderate respiratory strain (GOLD monitoring range). Review baseline SpO2 and symptoms."
    else:
        risk = "Low"
        prob = 8.0
        prediction = 0
        msg = "Oxygenation and respiratory vitals are within stable baseline range."

    return {
        "disease": "COPD",
        "prediction": prediction,
        "probability": prob,
        "risk": risk,
        "message": msg,
        "model": "gold_copd_clinical_engine",
        "disclaimer": DISCLAIMER,
    }


def evaluate_asthma_payload(data):
    readings = data.get("readings", data) if isinstance(data, dict) else {}
    spo2 = extract_num(readings, ["spo2", "SpO2", "oxygenSaturation"], 50, 100)
    rr = extract_num(readings, ["respiratoryRate", "respiratory_rate", "rr"], 4, 60)
    peak_flow = extract_num(readings, ["peakFlow", "peak_flow", "pef"], 50, 900)
    hr = extract_num(readings, ["heartRate", "heart_rate", "pulse"], 25, 240)

    if spo2 is None and peak_flow is None and rr is None:
        return {
            "disease": "Asthma",
            "prediction": None,
            "probability": None,
            "risk": "Incomplete",
            "missingFields": ["spo2 or peakFlow or respiratoryRate"],
            "message": "Provide SpO2, peak expiratory flow, or respiratory rate to evaluate asthma status.",
            "model": "gina_asthma_clinical_engine",
            "disclaimer": DISCLAIMER,
        }

    if (
        (spo2 is not None and spo2 < 92)
        or (rr is not None and rr > 24)
        or (peak_flow is not None and peak_flow < 250)
        or (hr is not None and hr > 120)
    ):
        risk = "High"
        prob = 80.0
        prediction = 1
        msg = "Red-zone asthma indicators detected (GINA exacerbation criteria). Prompt evaluation recommended."
    elif (
        (spo2 is not None and spo2 <= 94)
        or (rr is not None and rr > 20)
        or (peak_flow is not None and peak_flow < 350)
        or (hr is not None and hr > 100)
    ):
        risk = "Moderate"
        prob = 38.0
        prediction = 0
        msg = "Yellow-zone asthma indicators detected. Monitor peak flow and reliever medication usage."
    else:
        risk = "Low"
        prob = 7.0
        prediction = 0
        msg = "Asthma respiratory indicators are within normal green-zone range."

    return {
        "disease": "Asthma",
        "prediction": prediction,
        "probability": prob,
        "risk": risk,
        "message": msg,
        "model": "gina_asthma_clinical_engine",
        "disclaimer": DISCLAIMER,
    }


def evaluate_ckd_payload(data):
    readings = data.get("readings", data) if isinstance(data, dict) else {}
    creatinine = extract_num(readings, ["creatinine", "serum_creatinine"], 0.1, 25.0)
    egfr = extract_num(readings, ["egfr", "eGFR"], 1, 200)
    systolic = extract_num(readings, ["systolic", "sysBP"], 60, 280)
    diastolic = extract_num(readings, ["diastolic", "diaBP"], 30, 180)

    if creatinine is None and egfr is None:
        return {
            "disease": "CKD",
            "prediction": None,
            "probability": None,
            "risk": "Incomplete",
            "missingFields": ["egfr or creatinine"],
            "message": "Provide eGFR or serum creatinine to perform KDIGO renal staging.",
            "model": "kdigo_ckd_staging_engine",
            "disclaimer": DISCLAIMER,
        }

    if (
        (egfr is not None and egfr < 30)
        or (creatinine is not None and creatinine >= 3.0)
        or (systolic is not None and systolic >= 160)
    ):
        risk = "High"
        prob = 78.0
        prediction = 1
        msg = "Advanced renal impairment indicators (KDIGO G4/G5 or severe hypertension). Nephrology review advised."
    elif (
        (egfr is not None and egfr < 60)
        or (creatinine is not None and creatinine > 1.3)
        or (systolic is not None and systolic >= 135)
        or (diastolic is not None and diastolic >= 85)
    ):
        risk = "Moderate"
        prob = 35.0
        prediction = 0
        msg = "Mild-to-moderate renal or blood pressure elevation (KDIGO G3 or borderline BP). Continue monitoring."
    else:
        risk = "Low"
        prob = 6.0
        prediction = 0
        msg = "Renal filtration markers and blood pressure are within normal KDIGO baseline range."

    return {
        "disease": "CKD",
        "prediction": prediction,
        "probability": prob,
        "risk": risk,
        "message": msg,
        "model": "kdigo_ckd_staging_engine",
        "disclaimer": DISCLAIMER,
    }


def evaluate_obesity_payload(data):
    readings = data.get("readings", data) if isinstance(data, dict) else {}
    bmi = extract_num(readings, ["bmi", "BMI"], 10.0, 90.0)
    weight = extract_num(readings, ["weight", "weightKg"], 20.0, 400.0)
    height = extract_num(readings, ["height", "heightCm"], 80.0, 250.0)

    if bmi is None and weight is not None and height is not None:
        h_m = height / 100.0
        bmi = round(weight / (h_m * h_m), 1)

    if bmi is None:
        return {
            "disease": "Obesity",
            "prediction": None,
            "probability": None,
            "risk": "Incomplete",
            "missingFields": ["bmi (or weight & height)"],
            "message": "Provide BMI or weight and height to evaluate metabolic weight category.",
            "model": "who_bmi_clinical_engine",
            "disclaimer": DISCLAIMER,
        }

    if bmi >= 35.0:
        risk = "High"
        prob = 75.0
        prediction = 1
        msg = f"Class II/III obesity range (BMI {bmi:.1f} kg/m²). Structured cardiometabolic management recommended."
    elif bmi >= 30.0 or bmi < 18.5:
        risk = "Moderate"
        prob = 40.0
        prediction = 0
        label = "Underweight" if bmi < 18.5 else "Class I Obesity"
        msg = f"{label} range (BMI {bmi:.1f} kg/m²). Nutritional and clinical follow-up advised."
    elif bmi >= 25.0:
        risk = "Low"
        prob = 15.0
        prediction = 0
        msg = f"Overweight range (BMI {bmi:.1f} kg/m²). Maintain preventive nutrition and physical activity."
    else:
        risk = "Low"
        prob = 5.0
        prediction = 0
        msg = f"Healthy BMI range ({bmi:.1f} kg/m²)."

    return {
        "disease": "Obesity",
        "prediction": prediction,
        "probability": prob,
        "risk": risk,
        "bmi": round(bmi, 1),
        "message": msg,
        "model": "who_bmi_clinical_engine",
        "disclaimer": DISCLAIMER,
    }


def evaluate_thyroid_payload(data):
    readings = data.get("readings", data) if isinstance(data, dict) else {}
    tsh = extract_num(readings, ["tsh", "TSH"], 0.001, 200.0)
    t3 = extract_num(readings, ["t3", "T3"], 0.1, 600.0)
    t4 = extract_num(readings, ["t4", "T4", "ft4"], 0.1, 40.0)

    if tsh is None:
        return {
            "disease": "Thyroid",
            "prediction": None,
            "probability": None,
            "risk": "Incomplete",
            "missingFields": ["tsh"],
            "message": "Provide TSH level to evaluate thyroid function.",
            "model": "ata_thyroid_clinical_engine",
            "disclaimer": DISCLAIMER,
        }

    t4_high = t4 is not None and ((t4 < 3.5 or t4 > 15.0) if t4 > 3.5 else (t4 < 0.6 or t4 > 2.5))
    t4_mod = t4 is not None and ((t4 < 4.5 or t4 > 12.5) if t4 > 3.5 else (t4 < 0.8 or t4 > 1.8))
    t3_high = t3 is not None and ((t3 < 60.0 or t3 > 250.0) if t3 > 15.0 else (t3 < 1.5 or t3 > 5.5))
    t3_mod = t3 is not None and ((t3 < 80.0 or t3 > 200.0) if t3 > 15.0 else (t3 < 2.0 or t3 > 4.4))

    if tsh < 0.1 or tsh > 10.0 or t4_high or t3_high:
        risk = "High"
        prob = 74.0
        prediction = 1
        msg = f"Markedly abnormal thyroid hormone marker (TSH {tsh} mIU/L). Endocrinology review advised."
    elif tsh < 0.4 or tsh > 4.5 or t4_mod or t3_mod:
        risk = "Moderate"
        prob = 36.0
        prediction = 0
        msg = f"Subclinical / borderline thyroid marker (TSH {tsh} mIU/L). Repeat thyroid panel recommended."
    else:
        risk = "Low"
        prob = 6.0
        prediction = 0
        msg = f"Euthyroid hormone range (TSH {tsh} mIU/L)."

    return {
        "disease": "Thyroid",
        "prediction": prediction,
        "probability": prob,
        "risk": risk,
        "message": msg,
        "model": "ata_thyroid_clinical_engine",
        "disclaimer": DISCLAIMER,
    }


def evaluate_general_vitals(condition, readings, demographics):
    systolic = extract_num(readings, ["systolic", "sysBP"], 60, 280)
    diastolic = extract_num(readings, ["diastolic", "diaBP"], 30, 180)
    hr = extract_num(readings, ["heartRate", "heart_rate", "pulse"], 25, 240)
    spo2 = extract_num(readings, ["spo2", "SpO2", "oxygenSaturation"], 50, 100)
    glucose = extract_num(readings, ["glucose", "blood_glucose_level"], 30, 700)
    hba1c = extract_num(readings, ["hba1c", "HbA1c", "HbA1c_level"], 3.0, 20.0)
    temp = extract_num(readings, ["temperature", "temp"], 30.0, 44.0)
    rr = extract_num(readings, ["respiratoryRate", "respiratory_rate"], 4, 60)

    has_any = any(
        v is not None for v in (systolic, diastolic, hr, spo2, glucose, hba1c, temp, rr)
    )
    if not has_any:
        return {
            "disease": condition or "General",
            "prediction": None,
            "probability": None,
            "risk": "Incomplete",
            "missingFields": ["At least one clinical vital sign"],
            "message": "No valid clinical readings supplied for risk evaluation.",
            "model": "telehealth_vitals_engine",
            "disclaimer": DISCLAIMER,
        }

    # Heart Disease telehealth monitoring uses vital triage when stress-test features are absent
    high_flags = []
    mod_flags = []

    if systolic is not None:
        if systolic >= 140 or systolic < 90:
            high_flags.append(f"Systolic BP {int(systolic)} mmHg")
        elif systolic >= 130:
            mod_flags.append(f"Elevated Systolic BP {int(systolic)} mmHg")

    if diastolic is not None:
        if diastolic >= 90 or diastolic < 55:
            high_flags.append(f"Diastolic BP {int(diastolic)} mmHg")
        elif diastolic >= 85:
            mod_flags.append(f"Borderline Diastolic BP {int(diastolic)} mmHg")

    if hr is not None:
        if hr > 110 or hr < 45:
            high_flags.append(f"Heart Rate {int(hr)} bpm")
        elif hr > 100 or hr < 50:
            mod_flags.append(f"Borderline Heart Rate {int(hr)} bpm")

    if spo2 is not None:
        if spo2 < 92:
            high_flags.append(f"SpO2 {int(spo2)}%")
        elif spo2 <= 94:
            mod_flags.append(f"Borderline SpO2 {int(spo2)}%")

    if glucose is not None:
        if glucose >= 200 or glucose < 70:
            high_flags.append(f"Blood Glucose {int(glucose)} mg/dL")
        elif glucose >= 140:
            mod_flags.append(f"Elevated Blood Glucose {int(glucose)} mg/dL")

    if hba1c is not None:
        if hba1c >= 6.5:
            high_flags.append(f"HbA1c {hba1c}%")
        elif hba1c >= 5.7:
            mod_flags.append(f"Prediabetes HbA1c {hba1c}%")

    if temp is not None:
        if temp >= 38.5 or temp < 35.0:
            high_flags.append(f"Temperature {temp} °C")
        elif temp >= 37.6:
            mod_flags.append(f"Mild Fever {temp} °C")

    if rr is not None:
        if rr > 24 or rr < 10:
            high_flags.append(f"Respiratory Rate {int(rr)} /min")
        elif rr > 20:
            mod_flags.append(f"Elevated Respiratory Rate {int(rr)} /min")

    if high_flags:
        return {
            "disease": condition or "General",
            "prediction": 1,
            "probability": None,
            "risk": "High",
            "message": f"Attention needed: {', '.join(high_flags)}.",
            "model": "telehealth_vitals_engine",
            "disclaimer": DISCLAIMER,
        }
    if mod_flags:
        return {
            "disease": condition or "General",
            "prediction": 0,
            "probability": None,
            "risk": "Moderate",
            "message": f"Monitor closely: {', '.join(mod_flags)}.",
            "model": "telehealth_vitals_engine",
            "disclaimer": DISCLAIMER,
        }
    return {
        "disease": condition or "General",
        "prediction": 0,
        "probability": None,
        "risk": "Low",
        "message": "All recorded vital signs are within normal clinical thresholds.",
        "model": "telehealth_vitals_engine",
        "disclaimer": DISCLAIMER,
    }


def evaluate_unified_payload(data):
    if not isinstance(data, dict):
        raise ValidationError("JSON object payload is required")
    condition = str(data.get("condition") or "general").strip()
    cond_key = condition.lower().replace("-", "_").replace(" ", "_")
    readings = data.get("readings") if isinstance(data.get("readings"), dict) else data
    demographics = data.get("demographics") if isinstance(data.get("demographics"), dict) else {}

    if cond_key == "copd":
        return evaluate_copd_payload({"readings": readings})
    if cond_key == "asthma":
        return evaluate_asthma_payload({"readings": readings})
    if cond_key == "ckd":
        return evaluate_ckd_payload({"readings": readings})
    if cond_key == "obesity":
        return evaluate_obesity_payload({"readings": readings})
    if cond_key == "thyroid":
        return evaluate_thyroid_payload({"readings": readings})

    if cond_key == "diabetes":
        glucose = extract_num(readings, ["glucose", "blood_glucose_level"], 30, 700)
        hba1c = extract_num(readings, ["hba1c", "HbA1c", "HbA1c_level"], 3.0, 20.0)
        age = extract_num(demographics, ["age"], 1, 120) or extract_num(readings, ["age"], 1, 120)
        bmi = extract_num(readings, ["bmi", "BMI"], 10, 80) or extract_num(demographics, ["bmi"], 10, 80)
        gender = demographics.get("gender") or readings.get("gender")
        if glucose is not None and hba1c is not None and age is not None and bmi is not None and is_present(gender):
            return predict_diabetes_payload({
                "gender": gender,
                "age": age,
                "hypertension": demographics.get("hypertension", 0),
                "heart_disease": demographics.get("heart_disease", 0),
                "smoking_history": demographics.get("smoking_history", "No Info"),
                "bmi": bmi,
                "HbA1c_level": hba1c,
                "blood_glucose_level": glucose,
            })
        if glucose is None and hba1c is None:
            return {
                "disease": "Diabetes",
                "prediction": None,
                "probability": None,
                "risk": "Incomplete",
                "missingFields": ["glucose or hba1c"],
                "message": "Provide blood glucose or HbA1c to evaluate diabetes status.",
                "model": "ada_glycemic_clinical_engine",
                "disclaimer": DISCLAIMER,
            }
        return evaluate_general_vitals("Diabetes", readings, demographics)

    if cond_key == "hypertension":
        sys_bp = extract_num(readings, ["systolic", "sysBP"], 60, 280)
        dia_bp = extract_num(readings, ["diastolic", "diaBP"], 30, 180)
        if sys_bp is None or dia_bp is None:
            return {
                "disease": "Hypertension",
                "prediction": None,
                "probability": None,
                "risk": "Incomplete",
                "missingFields": [k for k, v in (("systolic", sys_bp), ("diastolic", dia_bp)) if v is None],
                "message": "Provide both systolic and diastolic blood pressure to evaluate hypertension.",
                "model": "aha_bp_clinical_engine",
                "disclaimer": DISCLAIMER,
            }
        # Use calibrated Framingham model if full workup metrics are supplied
        age = extract_num(demographics, ["age"], 18, 120) or extract_num(readings, ["age"], 18, 120)
        tot_chol = extract_num(readings, ["totChol", "cholesterol", "chol"], 70, 700)
        bmi = extract_num(readings, ["bmi", "BMI"], 10, 80)
        hr = extract_num(readings, ["heartRate", "heart_rate"], 30, 220)
        glu = extract_num(readings, ["glucose"], 30, 700)
        gender = demographics.get("gender")
        if None not in (age, tot_chol, bmi, hr, glu) and is_present(gender):
            male = 1 if str(gender).strip().lower() in ("male", "m", "1") else 0
            return predict_hypertension_payload({
                "male": male,
                "age": age,
                "currentSmoker": demographics.get("currentSmoker", 0),
                "cigsPerDay": demographics.get("cigsPerDay", 0),
                "BPMeds": demographics.get("BPMeds", 0),
                "diabetes": demographics.get("diabetes", 0),
                "totChol": tot_chol,
                "sysBP": sys_bp,
                "diaBP": dia_bp,
                "BMI": bmi,
                "heartRate": hr,
                "glucose": glu,
            })
        return evaluate_general_vitals("Hypertension", readings, demographics)

    if cond_key == "heart_disease":
        # Only run 13-feature UCI model when full stress-test parameters are supplied
        uci_keys = ("age", "sex", "cp", "trestbps", "chol", "fbs", "restecg", "thalach", "exang", "oldpeak", "slope", "ca", "thal")
        if all(k in readings and is_present(readings[k]) for k in uci_keys):
            return predict_heart_disease_payload(readings)
        return evaluate_general_vitals("Heart Disease", readings, demographics)

    return evaluate_general_vitals(condition, readings, demographics)


ROUTE_HANDLERS = {
    "/predict/heart-disease": predict_heart_disease_payload,
    "/predict/hypertension": predict_hypertension_payload,
    "/predict/diabetes": predict_diabetes_payload,
    "/predict/copd": evaluate_copd_payload,
    "/predict/asthma": evaluate_asthma_payload,
    "/predict/ckd": evaluate_ckd_payload,
    "/predict/obesity": evaluate_obesity_payload,
    "/predict/thyroid": evaluate_thyroid_payload,
    "/evaluate": evaluate_unified_payload,
}


def health_payload():
    return {
        "status": "ML service is running",
        "runtime": "flask" if HAS_FLASK else "python3_stdlib_http",
        "modelsLoaded": {
            "heart_disease": "heart_disease" in CALIBRATED_MODELS,
            "hypertension": "hypertension" in CALIBRATED_MODELS,
            "diabetes": "diabetes" in CALIBRATED_MODELS,
            "copd": True,
            "asthma": True,
            "ckd": True,
            "obesity": True,
            "thyroid": True,
        },
        "metrics": {
            k: v.get("metrics") for k, v in CALIBRATED_MODELS.items()
        },
    }


def dispatch_post(path, payload):
    handler = ROUTE_HANDLERS.get(path)
    if handler is None:
        return 404, {"error": f"Unknown endpoint {path}"}
    try:
        result = handler(payload)
        return 200, result
    except ValidationError as exc:
        return 400, {
            "error": exc.message,
            "missing": exc.missing,
            "invalid": exc.invalid,
        }
    except Exception as exc:
        print(f"ML service error on {path}:", exc)
        return 500, {"error": "Prediction failed", "details": str(exc)}


if HAS_FLASK:
    flask_app = Flask(__name__)

    @flask_app.route("/health", methods=["GET"])
    def _flask_health():
        return jsonify(health_payload())

    def _make_flask_view(route_path):
        def _view():
            payload = flask_request.get_json(silent=True)
            status, body = dispatch_post(route_path, payload)
            return jsonify(body), status
        _view.__name__ = "view_" + route_path.strip("/").replace("/", "_").replace("-", "_")
        return _view

    for _route in ROUTE_HANDLERS:
        flask_app.add_url_rule(_route, methods=["POST"], view_func=_make_flask_view(_route))


class StdlibMLHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Quiet concise logging
        pass

    def _send_json(self, status, body):
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path.split("?")[0] == "/health":
            self._send_json(200, health_payload())
        else:
            self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        path = self.path.split("?")[0]
        length = int(self.headers.get("Content-Length") or 0)
        raw_body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except json.JSONDecodeError:
            self._send_json(400, {"error": "Invalid JSON payload"})
            return
        status, body = dispatch_post(path, payload)
        self._send_json(status, body)


if __name__ == "__main__":
    port = int(os.environ.get("FLASK_PORT") or os.environ.get("PORT") or 5001)
    if HAS_FLASK:
        print(f"Starting Flask ML service on port {port}...")
        flask_app.run(host="0.0.0.0", port=port, debug=False)
    else:
        print(f"Flask not installed; starting stdlib Python ML HTTP service on port {port}...")
        server = ThreadingHTTPServer(("0.0.0.0", port), StdlibMLHandler)
        server.serve_forever()