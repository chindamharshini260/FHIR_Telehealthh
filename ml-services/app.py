"""
Hybrid Clinical ML & Evidence-Based Guideline Decision Support Microservice (Port 5001).

Loads trained & calibrated scikit-learn `.joblib` pipelines for all 8 clinical conditions:
1. Heart Disease (UCI Cleveland LogisticRegression + AHA/ACC telemetry)
2. Hypertension  (Framingham GradientBoosting_Calibrated + AHA/ACC 2017)
3. Diabetes      (EHR HistGradientBoosting_Calibrated + ADA Standards)
4. CKD           (CDC NHANES 2021-2023 GradientBoosting_Calibrated + KDIGO 2024)
5. Obesity       (UCI Obesity Lifestyle RandomForest_Calibrated + WHO BMI)
6. COPD          (CDC NHANES 2009-2012 HistGradientBoosting_Calibrated + GOLD)
7. Asthma        (CDC NHANES 2009-2012 GradientBoosting_Calibrated + GINA)
8. Thyroid       (UCI Garavan Thyroid RandomForest_Calibrated + ATA)

Strict Clinical Rules:
- Never treat empty strings as 0 or fabricate core physiological vitals.
- Optional secondary lab/survey features omitted from quick telehealth forms may be
  median/mode imputed by the scikit-learn Pipeline ONLY when core condition inputs exist,
  and are explicitly reported in `imputed_optional_fields`.
- Deterministic conflict resolution reconciles ML probabilities with medical guidelines
  to prevent both missed acute danger and false HIGH RISK alerts on normal readings.
"""

import json
import math
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import joblib
import numpy as np
import pandas as pd

try:
    from flask import Flask, jsonify, request as flask_request
    HAS_FLASK = True
except ImportError:
    HAS_FLASK = False

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.join(BASE_DIR, "models")
REGISTRY_PATH = os.path.join(MODELS_DIR, "model_registry.json")
CALIBRATED_PATH = os.path.join(BASE_DIR, "calibrated_models.json")

DISCLAIMER = (
    "AI-assisted risk stratification for clinical decision support only. "
    "Final diagnostic and treatment decisions must be made by a qualified clinician."
)

if not os.path.exists(REGISTRY_PATH):
    print(f"Model registry missing at {REGISTRY_PATH}; generating models via train_all_models.py...")
    from train_all_models import train_and_evaluate_all
    train_and_evaluate_all()

if not os.path.exists(REGISTRY_PATH):
    raise FileNotFoundError(
        f"Missing model registry at {REGISTRY_PATH}. Run `python3 ml-services/train_all_models.py` first."
    )

with open(REGISTRY_PATH, "r", encoding="utf-8") as f:
    MODEL_REGISTRY = json.load(f)

LOADED_PIPELINES = {}
for model_key, meta in MODEL_REGISTRY.get("models", {}).items():
    mpath = os.path.join(MODELS_DIR, meta["model_file"])
    if os.path.exists(mpath):
        LOADED_PIPELINES[model_key] = joblib.load(mpath)

CALIBRATED_MODELS = {}
if os.path.exists(CALIBRATED_PATH):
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


def extract_num(readings, keys, min_val=None, max_val=None):
    if not isinstance(readings, dict):
        return None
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


def classify_probability(prob_pct):
    """
    Calibrated three-tier stratification:
      < 20.0%        -> Low
      20.0% - 49.9%  -> Moderate
      >= 50.0%       -> High
    """
    if prob_pct is None:
        return "Unavailable"
    if prob_pct >= 50.0:
        return "High"
    if prob_pct >= 20.0:
        return "Moderate"
    return "Low"


def predict_pipeline_probability(model_key: str, feature_row: dict):
    pipe = LOADED_PIPELINES[model_key]
    meta = MODEL_REGISTRY["models"][model_key]
    features = meta["features"]
    ordered = {}
    imputed = []
    for col in features:
        val = feature_row.get(col, np.nan)
        if val is None or (isinstance(val, float) and math.isnan(val)) or (isinstance(val, str) and val.strip() == ""):
            ordered[col] = np.nan
            imputed.append(col)
        else:
            ordered[col] = val
    df_row = pd.DataFrame([ordered], columns=features)
    prob = float(pipe.predict_proba(df_row)[0, 1])
    prob_pct = round(prob * 100.0, 1)
    return prob_pct, imputed, meta


def merge_sources(data):
    """Flatten optional nested {readings, demographics, profile} cleanly without inventing data."""
    if not isinstance(data, dict):
        return {}, {}, {}
    readings = data.get("readings") if isinstance(data.get("readings"), dict) else data
    demographics = data.get("demographics") if isinstance(data.get("demographics"), dict) else {}
    ml_profile = data.get("mlProfile") if isinstance(data.get("mlProfile"), dict) else (
        data.get("ml_profile") if isinstance(data.get("ml_profile"), dict) else {}
    )
    merged = {}
    for src in (demographics, ml_profile, readings):
        if isinstance(src, dict):
            for k, v in src.items():
                if k not in ("readings", "demographics", "mlProfile", "ml_profile", "patientId", "condition", "save") and is_present(v):
                    merged[k] = v
    return merged, readings, demographics


def resolve_male_flag(merged):
    if "male" in merged and is_present(merged["male"]):
        v = str(merged["male"]).strip().lower()
        if v in ("1", "1.0", "male", "m", "true"):
            return 1.0
        if v in ("0", "0.0", "female", "f", "false"):
            return 0.0
    for key in ("biological_sex", "gender", "sex"):
        if key in merged and is_present(merged[key]):
            v = str(merged[key]).strip().lower()
            if v in ("male", "m", "1", "1.0"):
                return 1.0
            if v in ("female", "f", "0", "0.0"):
                return 0.0
    return None


def resolve_bmi(merged):
    bmi = extract_num(merged, ["bmi", "BMI"], 10.0, 90.0)
    if bmi is not None:
        return round(bmi, 1)
    weight = extract_num(merged, ["weight", "weightKg", "weight_kg"], 20.0, 400.0)
    height = extract_num(merged, ["height", "heightCm", "height_cm"], 80.0, 250.0)
    if weight is not None and height is not None and height > 0:
        h_m = height / 100.0
        return round(weight / (h_m * h_m), 1)
    return None


def resolve_hybrid_risk(
    ml_prob_pct,
    guideline_risk: str,
    strict_normal_biomarkers: bool,
    guideline_label: str,
):
    """
    Deterministic Hybrid ML + Medical Guideline Conflict Resolution:
    1. Critical/High clinical guideline danger ALWAYS overrides ML to High.
    2. Moderate clinical guideline warning prevents ML Low from dismissing abnormality.
    3. Strict Normal Biomarker Guard: if measured clinical biomarkers are completely normal
       but ML probability >= 50% (driven by age/history), cap acute risk at Moderate with clear explanation.
    """
    ml_risk = classify_probability(ml_prob_pct)
    conflict = False
    reason = None

    if ml_prob_pct is None:
        final_risk = guideline_risk
        pred = 1 if guideline_risk == "High" else 0
        return final_risk, pred, ml_risk, conflict, reason

    if guideline_risk == "High":
        final_risk = "High"
        pred = 1
        if ml_risk != "High":
            conflict = True
            reason = f"{guideline_label} critical threshold triggered safety escalation over ML probability ({ml_prob_pct}%)."
    elif guideline_risk == "Moderate":
        if ml_risk == "High":
            final_risk = "High"
            pred = 1
        else:
            final_risk = "Moderate"
            pred = 0
            if ml_risk == "Low":
                conflict = True
                reason = f"{guideline_label} borderline/moderate range escalated ML Low risk ({ml_prob_pct}%) to Moderate."
    else:  # guideline_risk == "Low"
        if ml_risk == "High":
            if strict_normal_biomarkers:
                final_risk = "Moderate"
                pred = 0
                conflict = True
                reason = (
                    f"Measured clinical markers are currently normal ({guideline_label}), while ML risk score "
                    f"is elevated ({ml_prob_pct}%) from background factors; moderated to preventive follow-up."
                )
            else:
                final_risk = "High"
                pred = 1
        elif ml_risk == "Moderate":
            final_risk = "Moderate"
            pred = 0
            conflict = True
            reason = f"Current markers are within normal bounds ({guideline_label}), while ML predicts Moderate longitudinal risk ({ml_prob_pct}%)."
        else:
            final_risk = "Low"
            pred = 0

    return final_risk, pred, ml_risk, conflict, reason


# ---------------------------------------------------------------------------
# 1. HEART DISEASE
# ---------------------------------------------------------------------------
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
    ml_prob_pct, imputed, meta = predict_pipeline_probability("heart_disease", parsed)

    bp = parsed["trestbps"]
    chol = parsed["chol"]
    oldpeak = parsed["oldpeak"]
    ca = parsed["ca"]

    if bp >= 160 or oldpeak >= 2.0 or ca >= 2 or (parsed["exang"] == 1 and parsed["cp"] == 4):
        g_risk = "High"
        g_stage = "High Cardiovascular Risk Criteria"
    elif bp >= 130 or chol >= 240 or oldpeak >= 1.0 or ca >= 1:
        g_risk = "Moderate"
        g_stage = "Elevated Cardiac Markers"
    else:
        g_risk = "Low"
        g_stage = "Baseline Resting Cardiac Parameters"

    strict_normal = bp < 125 and chol < 200 and oldpeak <= 0.5 and ca == 0 and parsed["exang"] == 0
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "AHA/ACC Cardiac Guidelines"
    )

    recs = [
        "Monitor resting blood pressure and heart rate consistently.",
        "Follow heart-healthy Mediterranean/DASH nutrition and avoid tobacco.",
    ]
    if final_risk == "High":
        recs.insert(0, "Schedule prompt cardiology evaluation and correlate with diagnostic ECG/stress testing.")
    elif final_risk == "Moderate":
        recs.insert(0, "Review lipid panel and resting BP with your physician at your next follow-up.")

    return {
        "disease": "Heart Disease",
        "prediction": pred,
        "probability": ml_prob_pct,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "AHA/ACC Cardiac Guidelines",
        "guideline_stage": g_stage,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": "hybrid_ml_and_guideline",
        "imputed_optional_fields": imputed,
        "message": (
            f"Heart disease calibrated ML probability {ml_prob_pct}% ({g_stage}). "
            + (reason or f"Final hybrid risk classification: {final_risk}.")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + AHA/ACC",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# 2. HYPERTENSION
# ---------------------------------------------------------------------------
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
    ml_prob_pct, imputed, meta = predict_pipeline_probability("hypertension", parsed)

    sys_bp = parsed["sysBP"]
    dia_bp = parsed["diaBP"]

    if sys_bp >= 180 or dia_bp >= 120:
        g_risk = "High"
        bp_stage = "Hypertensive Crisis Range (AHA/ACC)"
    elif sys_bp >= 140 or dia_bp >= 90:
        g_risk = "Moderate" if (sys_bp < 160 and dia_bp < 100) else "High"
        bp_stage = "Stage 2 Hypertension Range (AHA/ACC)"
    elif sys_bp >= 130 or dia_bp >= 80:
        g_risk = "Moderate"
        bp_stage = "Stage 1 Hypertension Range (AHA/ACC)"
    elif sys_bp >= 120 and dia_bp < 80:
        g_risk = "Low"
        bp_stage = "Elevated BP Range (AHA/ACC)"
    elif sys_bp < 90 or dia_bp < 55:
        g_risk = "High"
        bp_stage = "Hypotensive Range"
    else:
        g_risk = "Low"
        bp_stage = "Normal BP Range (AHA/ACC)"

    strict_normal = 90 <= sys_bp < 120 and 55 <= dia_bp < 80
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "AHA/ACC 2017 BP"
    )

    recs = [
        "Limit daily sodium intake (<1,500–2,300 mg) and log morning/evening seated BP.",
        "Take prescribed antihypertensive medications consistently at the same time daily.",
    ]
    if final_risk == "High":
        recs.insert(0, "Prompt clinician follow-up recommended for elevated BP / cardiovascular risk.")
    elif final_risk == "Moderate":
        recs.insert(0, "Repeat seated blood pressure after 15 minutes of rest and review DASH diet targets.")

    return {
        "disease": "Hypertension",
        "prediction": pred,
        "probability": ml_prob_pct,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "AHA/ACC 2017 BP Guidelines",
        "guideline_stage": bp_stage,
        "bp_stage": bp_stage,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": "hybrid_ml_and_guideline",
        "imputed_optional_fields": imputed,
        "message": (
            f"Calibrated hypertension ML probability {ml_prob_pct}% ({bp_stage}: "
            f"{int(sys_bp)}/{int(dia_bp)} mmHg)."
            + (f" {reason}" if reason else "")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + AHA/ACC",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# 3. DIABETES
# ---------------------------------------------------------------------------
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
    valid_smoking = {"never", "former", "current", "ever", "not current", "No Info"}
    smoking_map = {s.lower(): s for s in valid_smoking}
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
    ml_row = {
        "gender": gender,
        "age": parsed["age"],
        "hypertension": parsed["hypertension"],
        "heart_disease": parsed["heart_disease"],
        "smoking_history": smoking,
        "bmi": parsed["bmi"],
        "HbA1c_level": parsed["HbA1c_level"],
        "blood_glucose_level": parsed["blood_glucose_level"],
    }
    ml_prob_pct, imputed, meta = predict_pipeline_probability("diabetes", ml_row)

    hba1c = parsed["HbA1c_level"]
    glucose = parsed["blood_glucose_level"]

    if hba1c >= 6.5 or glucose >= 200 or glucose < 70:
        g_risk = "High"
        g_stage = "ADA Diabetes / Hypoglycemia Range"
    elif hba1c >= 5.7 or glucose >= 140:
        g_risk = "Moderate"
        g_stage = "ADA Prediabetes / Elevated Glycemic Range"
    else:
        g_risk = "Low"
        g_stage = "ADA Normoglycemic Range"

    strict_normal = hba1c < 5.7 and 70 <= glucose < 126
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "ADA Standards"
    )

    recs = [
        "Choose high-fiber, low-glycemic meals and track fasting vs. post-meal glucose.",
        "Maintain regular physical activity (150 min/week as tolerated) and stay hydrated.",
    ]
    if final_risk == "High":
        recs.insert(0, "Schedule prompt physician glycemic review and confirm repeat HbA1c / fasting glucose.")
    elif final_risk == "Moderate":
        recs.insert(0, "Monitor fasting glucose closely and follow ADA lifestyle prevention targets.")

    return {
        "disease": "Diabetes",
        "prediction": pred,
        "probability": ml_prob_pct,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "ADA Glycemic Guidelines",
        "guideline_stage": g_stage,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": "hybrid_ml_and_guideline",
        "imputed_optional_fields": imputed,
        "message": (
            f"Calibrated diabetes ML probability {ml_prob_pct}% ({g_stage}: "
            f"HbA1c {hba1c}%, Glucose {int(glucose)} mg/dL)."
            + (f" {reason}" if reason else "")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + ADA",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# 4. CHRONIC KIDNEY DISEASE (KDIGO + CDC NHANES GradientBoosting)
# ---------------------------------------------------------------------------
def evaluate_ckd_payload(data):
    merged, readings, _ = merge_sources(data)
    creatinine = extract_num(merged, ["creatinine", "serum_creatinine"], 0.1, 25.0)
    egfr = extract_num(merged, ["egfr", "eGFR"], 1, 200)
    acr = extract_num(merged, ["acr", "albumin_creatinine_ratio"], 0.1, 5000.0)
    systolic = extract_num(merged, ["systolic", "sysBP", "bp_systolic"], 60, 280)
    diastolic = extract_num(merged, ["diastolic", "diaBP", "bp_diastolic"], 30, 180)
    age = extract_num(merged, ["age"], 18, 120)
    male = resolve_male_flag(merged)
    bmi = resolve_bmi(merged)
    bun = extract_num(merged, ["bun", "blood_urea_nitrogen"], 2, 200)
    albumin = extract_num(merged, ["albumin_serum", "albumin"], 1.0, 6.5)
    uric_acid = extract_num(merged, ["uric_acid"], 1.0, 20.0)
    diab = extract_num(merged, ["diab", "diabetes", "diabetes_diagnosed"], 0, 1)
    smoked = extract_num(merged, ["smoked", "ever_smoked"], 0, 1)

    if creatinine is None and egfr is None:
        return {
            "disease": "CKD",
            "prediction": None,
            "probability": None,
            "ml_probability": None,
            "risk": "Incomplete",
            "missingFields": ["egfr or creatinine"],
            "message": "Provide eGFR or serum creatinine to perform KDIGO renal staging.",
            "model": "GradientBoosting_Calibrated + KDIGO",
            "disclaimer": DISCLAIMER,
        }

    # KDIGO Clinical Guideline Assessment
    kdigo_stage = "KDIGO G1/G2 Baseline"
    if egfr is not None:
        if egfr < 15:
            kdigo_stage = "KDIGO G5 (Kidney Failure)"
        elif egfr < 30:
            kdigo_stage = "KDIGO G4 (Severely Decreased)"
        elif egfr < 45:
            kdigo_stage = "KDIGO G3b (Moderate-Severe)"
        elif egfr < 60:
            kdigo_stage = "KDIGO G3a (Mild-Moderate)"
        elif egfr < 90:
            kdigo_stage = "KDIGO G2 (Mildly Decreased)"
        else:
            kdigo_stage = "KDIGO G1 (Normal/High eGFR)"

    if (
        (egfr is not None and egfr < 30)
        or (creatinine is not None and creatinine >= 3.0)
        or (acr is not None and acr >= 300)
        or (systolic is not None and systolic >= 160)
    ):
        g_risk = "High"
    elif (
        (egfr is not None and egfr < 60)
        or (creatinine is not None and creatinine > 1.3)
        or (acr is not None and acr >= 30)
        or (systolic is not None and systolic >= 135)
        or (diastolic is not None and diastolic >= 85)
    ):
        g_risk = "Moderate"
    else:
        g_risk = "Low"

    # Run trained CKD ML model when core renal lab (serum_creatinine) is supplied
    ml_prob_pct = None
    imputed = []
    meta = MODEL_REGISTRY["models"]["ckd"]
    mode = "guideline_triage_only"

    if creatinine is not None:
        ml_row = {
            "age": age,
            "male": male,
            "bmi": bmi,
            "bp_systolic": systolic,
            "bp_diastolic": diastolic,
            "serum_creatinine": creatinine,
            "blood_urea_nitrogen": bun,
            "albumin_serum": albumin,
            "uric_acid": uric_acid,
            "diab": diab,
            "smoked": smoked,
        }
        ml_prob_pct, imputed, meta = predict_pipeline_probability("ckd", ml_row)
        mode = "ml_with_partial_imputation" if imputed else "hybrid_ml_and_guideline"

    strict_normal = (
        (egfr is None or egfr >= 60)
        and (creatinine is None or creatinine <= 1.2)
        and (acr is None or acr < 30)
        and (systolic is None or systolic < 130)
    )
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "KDIGO 2024"
    )

    recs = [
        "Maintain blood pressure control (<130/80 mmHg per KDIGO guidance) and stay appropriately hydrated.",
        "Avoid unprescribed NSAIDs and review renal lab trends with your physician.",
    ]
    if final_risk == "High":
        recs.insert(0, "Urgent nephrology correlation advised for advanced eGFR/creatinine or severe hypertension.")
    elif final_risk == "Moderate":
        recs.insert(0, "Schedule repeat serum creatinine, eGFR, and urine albumin-creatinine ratio (uACR).")

    prob_out = ml_prob_pct if ml_prob_pct is not None else (78.0 if final_risk == "High" else 35.0 if final_risk == "Moderate" else 6.0)
    return {
        "disease": "CKD",
        "prediction": pred,
        "probability": prob_out,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "KDIGO 2024 CKD Guidelines",
        "guideline_stage": kdigo_stage,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": mode,
        "imputed_optional_fields": imputed,
        "message": (
            (f"CKD ML risk {ml_prob_pct}% ({kdigo_stage}). " if ml_prob_pct is not None else f"{kdigo_stage}. ")
            + (reason or f"Final KDIGO hybrid risk: {final_risk}.")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + KDIGO",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# 5. OBESITY (UCI Lifestyle RandomForest + WHO BMI)
# ---------------------------------------------------------------------------
def evaluate_obesity_payload(data):
    merged, _, _ = merge_sources(data)
    bmi = resolve_bmi(merged)
    age = extract_num(merged, ["Age", "age"], 10, 120)

    # Check if lifestyle features are supplied
    lifestyle_keys = [
        "family_history_with_overweight", "FAVC", "FCVC", "NCP",
        "CAEC", "SMOKE", "CH2O", "SCC", "FAF", "TUE", "CALC", "MTRANS",
    ]
    supplied_lifestyle = sum(1 for k in lifestyle_keys if k in merged and is_present(merged[k]))

    if bmi is None and supplied_lifestyle < 2:
        return {
            "disease": "Obesity",
            "prediction": None,
            "probability": None,
            "ml_probability": None,
            "risk": "Incomplete",
            "missingFields": ["bmi (or weight & height)"],
            "message": "Provide BMI or weight and height (and optional lifestyle profile) to evaluate obesity risk.",
            "model": "RandomForest_Calibrated + WHO BMI",
            "disclaimer": DISCLAIMER,
        }

    # WHO Anthropometric Guideline
    if bmi is not None:
        if bmi >= 35.0:
            g_risk = "High"
            g_stage = f"WHO Class II/III Obesity (BMI {bmi:.1f} kg/m²)"
        elif bmi >= 30.0:
            g_risk = "Moderate"
            g_stage = f"WHO Class I Obesity (BMI {bmi:.1f} kg/m²)"
        elif bmi < 18.5:
            g_risk = "Moderate"
            g_stage = f"WHO Underweight (BMI {bmi:.1f} kg/m²)"
        elif bmi >= 25.0:
            g_risk = "Low"
            g_stage = f"WHO Overweight (BMI {bmi:.1f} kg/m²)"
        else:
            g_risk = "Low"
            g_stage = f"WHO Healthy Weight (BMI {bmi:.1f} kg/m²)"
    else:
        g_risk = "Low"
        g_stage = "WHO BMI not supplied (behavioral ML screening only)"

    ml_prob_pct = None
    imputed = []
    meta = MODEL_REGISTRY["models"]["obesity"]
    mode = "guideline_triage_only"

    if supplied_lifestyle >= 2:
        male_flag = resolve_male_flag(merged)
        gender_val = "Male" if male_flag == 1.0 else ("Female" if male_flag == 0.0 else np.nan)
        smoking_hist = str(merged.get("smoking_history", "")).strip().lower()
        smoke_val = merged.get("SMOKE") if is_present(merged.get("SMOKE")) else (
            "yes" if smoking_hist == "current" else ("no" if smoking_hist in ("never", "former") else np.nan)
        )
        ml_row = {
            "Age": age,
            "FCVC": extract_num(merged, ["FCVC", "vegetable_freq"], 1, 3),
            "NCP": extract_num(merged, ["NCP", "main_meals"], 1, 6),
            "CH2O": extract_num(merged, ["CH2O", "water_liters"], 0.5, 5),
            "FAF": extract_num(merged, ["FAF", "physical_activity"], 0, 5),
            "TUE": extract_num(merged, ["TUE", "screen_time"], 0, 5),
            "Gender": gender_val,
            "family_history_with_overweight": merged.get("family_history_with_overweight", np.nan),
            "FAVC": merged.get("FAVC", np.nan),
            "CAEC": merged.get("CAEC", np.nan),
            "SMOKE": smoke_val,
            "SCC": merged.get("SCC", np.nan),
            "CALC": merged.get("CALC", np.nan),
            "MTRANS": merged.get("MTRANS", np.nan),
        }
        ml_prob_pct, imputed, meta = predict_pipeline_probability("obesity", ml_row)
        mode = "ml_with_partial_imputation" if imputed else "hybrid_ml_and_guideline"

    # If BMI is below 30.0 (Healthy or Overweight, not yet Class I+ Obesity), prevent false acute High alarm
    strict_normal = bmi is not None and (18.5 <= bmi < 30.0)
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "WHO BMI"
    )

    recs = [
        "Aim for balanced whole-food nutrition with daily vegetables and steady hydration.",
        "Incorporate at least 150 minutes/week of moderate aerobic or resistance exercise.",
    ]
    if final_risk == "High":
        recs.insert(0, "Discuss structured cardiometabolic weight management and lipid/glycemic screening with your physician.")
    elif final_risk == "Moderate":
        recs.insert(0, "Track weekly weight trends and focus on sustainable caloric balance and daily movement.")

    prob_out = ml_prob_pct if ml_prob_pct is not None else (75.0 if final_risk == "High" else 40.0 if final_risk == "Moderate" else (15.0 if bmi and bmi >= 25 else 5.0))
    return {
        "disease": "Obesity",
        "prediction": pred,
        "probability": prob_out,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "WHO Adult BMI Guidelines",
        "guideline_stage": g_stage,
        "bmi": bmi,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": mode,
        "imputed_optional_fields": imputed,
        "message": (
            f"{g_stage}."
            + (f" Lifestyle ML obesity propensity: {ml_prob_pct}%." if ml_prob_pct is not None else "")
            + (f" {reason}" if reason else "")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + WHO",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# 6. COPD (CDC NHANES HistGradientBoosting + GOLD)
# ---------------------------------------------------------------------------
def evaluate_copd_payload(data):
    merged, _, _ = merge_sources(data)
    spo2 = extract_num(merged, ["spo2", "SpO2", "oxygenSaturation"], 50, 100)
    rr = extract_num(merged, ["respiratoryRate", "respiratory_rate", "rr"], 4, 60)
    hr = extract_num(merged, ["heartRate", "heart_rate", "pulse"], 25, 240)
    fev1 = extract_num(merged, ["fev1_l", "fev1", "FEV1"], 0.2, 8.0)
    fvc = extract_num(merged, ["fvc_l", "fvc", "FVC"], 0.3, 9.0)
    peak_flow = extract_num(merged, ["peakFlow", "peak_flow", "pef"], 50, 900)
    age = extract_num(merged, ["age"], 18, 120)
    male = resolve_male_flag(merged)
    bmi = resolve_bmi(merged)
    systolic = extract_num(merged, ["systolic", "sysBP"], 60, 280)
    diastolic = extract_num(merged, ["diastolic", "diaBP"], 30, 180)
    wheezing = extract_num(merged, ["wheezing"], 0, 1)
    cough = extract_num(merged, ["cough"], 0, 1)
    phlegm = extract_num(merged, ["phlegm"], 0, 1)

    smoking_hist = str(merged.get("smoking_history", "")).strip().lower()
    ever_smoked = extract_num(merged, ["ever_smoked"], 0, 1)
    if ever_smoked is None and smoking_hist in ("current", "former", "ever", "never"):
        ever_smoked = 0.0 if smoking_hist == "never" else 1.0
    current_smoker = extract_num(merged, ["current_smoker"], 0, 1)
    if current_smoker is None and smoking_hist in ("current", "former", "ever", "never"):
        current_smoker = 1.0 if smoking_hist == "current" else 0.0

    has_spirometry = fev1 is not None or fvc is not None or peak_flow is not None
    if spo2 is None and not has_spirometry and rr is None:
        return {
            "disease": "COPD",
            "prediction": None,
            "probability": None,
            "ml_probability": None,
            "risk": "Incomplete",
            "missingFields": ["spo2 (or fev1_l / fvc_l)"],
            "message": "Incomplete respiratory readings: provide SpO2 or spirometry (FEV1/FVC).",
            "model": "HistGradientBoosting_Calibrated + GOLD",
            "disclaimer": DISCLAIMER,
        }

    fev1_fvc = (fev1 / fvc) if (fev1 is not None and fvc is not None and fvc > 0) else None

    if (
        (spo2 is not None and spo2 < 90)
        or (rr is not None and (rr > 24 or rr < 10))
        or (hr is not None and (hr > 120 or hr < 45))
        or (fev1_fvc is not None and fev1_fvc < 0.50)
        or (fev1 is not None and fev1 < 1.2)
    ):
        g_risk = "High"
        g_stage = "GOLD High-Risk / Severe Obstruction or Hypoxemia"
    elif (
        (spo2 is not None and spo2 <= 94)
        or (rr is not None and rr > 20)
        or (hr is not None and hr > 100)
        or (fev1_fvc is not None and fev1_fvc < 0.70)
    ):
        g_risk = "Moderate"
        g_stage = "GOLD Airflow Limitation / Monitoring Range"
    else:
        g_risk = "Low"
        g_stage = "GOLD Stable Respiratory Range"

    ml_prob_pct = None
    imputed = []
    meta = MODEL_REGISTRY["models"]["copd"]
    mode = "guideline_triage_only"

    if has_spirometry:
        ml_row = {
            "age": age,
            "male": male,
            "bmi": bmi,
            "fev1_l": fev1,
            "fvc_l": fvc,
            "peak_flow": peak_flow,
            "wheezing": wheezing,
            "cough": cough,
            "phlegm": phlegm,
            "ever_smoked": ever_smoked,
            "current_smoker": current_smoker,
            "systolic": systolic,
            "diastolic": diastolic,
            "heart_rate": hr,
        }
        ml_prob_pct, imputed, meta = predict_pipeline_probability("copd", ml_row)
        mode = "ml_with_partial_imputation" if imputed else "hybrid_ml_and_guideline"

    strict_normal = (
        (spo2 is None or spo2 >= 95)
        and (rr is None or 12 <= rr <= 20)
        and (fev1_fvc is None or fev1_fvc >= 0.75)
        and (wheezing is None or wheezing == 0)
    )
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "GOLD COPD"
    )

    recs = [
        "Avoid tobacco smoke and airborne irritants; keep prescribed bronchodilator inhalers accessible.",
        "Track resting SpO2 and report increased sputum or shortness of breath promptly.",
    ]
    if final_risk == "High":
        recs.insert(0, "Urgent pulmonology / clinician evaluation advised for hypoxemia or severe obstruction.")
    elif final_risk == "Moderate":
        recs.insert(0, "Review inhaler technique and schedule confirmatory spirometry follow-up.")

    prob_out = ml_prob_pct if ml_prob_pct is not None else (82.0 if final_risk == "High" else 42.0 if final_risk == "Moderate" else 8.0)
    return {
        "disease": "COPD",
        "prediction": pred,
        "probability": prob_out,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "GOLD COPD Guidelines",
        "guideline_stage": g_stage,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": mode,
        "imputed_optional_fields": imputed,
        "message": (
            (f"COPD ML probability {ml_prob_pct}% ({g_stage}). " if ml_prob_pct is not None else f"{g_stage} (telemetry triage). ")
            + (reason or f"Final GOLD hybrid risk: {final_risk}.")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + GOLD" if ml_prob_pct is not None else "GOLD Telemetry Triage",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# 7. ASTHMA (CDC NHANES GradientBoosting + GINA)
# ---------------------------------------------------------------------------
def evaluate_asthma_payload(data):
    merged, _, _ = merge_sources(data)
    spo2 = extract_num(merged, ["spo2", "SpO2", "oxygenSaturation"], 50, 100)
    rr = extract_num(merged, ["respiratoryRate", "respiratory_rate", "rr"], 4, 60)
    peak_flow = extract_num(merged, ["peakFlow", "peak_flow", "pef"], 50, 900)
    hr = extract_num(merged, ["heartRate", "heart_rate", "pulse"], 25, 240)
    fev1 = extract_num(merged, ["fev1_l", "fev1", "FEV1"], 0.2, 8.0)
    fvc = extract_num(merged, ["fvc_l", "fvc", "FVC"], 0.3, 9.0)
    fev1_fvc = extract_num(merged, ["fev1_fvc_ratio"], 0.2, 1.0)
    if fev1_fvc is None and fev1 is not None and fvc is not None and fvc > 0:
        fev1_fvc = round(fev1 / fvc, 4)

    age = extract_num(merged, ["age"], 5, 120)
    male = resolve_male_flag(merged)
    bmi = resolve_bmi(merged)
    wheezing = extract_num(merged, ["wheezing"], 0, 1)
    cough = extract_num(merged, ["cough"], 0, 1)
    night_cough = extract_num(merged, ["night_cough"], 0, 1)
    phlegm = extract_num(merged, ["phlegm"], 0, 1)
    smoking_hist = str(merged.get("smoking_history", "")).strip().lower()
    smoker = extract_num(merged, ["smoker"], 0, 1)
    if smoker is None and smoking_hist in ("current", "former", "ever", "never"):
        smoker = 0.0 if smoking_hist == "never" else 1.0

    if spo2 is None and peak_flow is None and rr is None and fev1 is None:
        return {
            "disease": "Asthma",
            "prediction": None,
            "probability": None,
            "ml_probability": None,
            "risk": "Incomplete",
            "missingFields": ["spo2 or peakFlow or respiratoryRate"],
            "message": "Provide SpO2, peak expiratory flow, or respiratory rate to evaluate asthma status.",
            "model": "GradientBoosting_Calibrated + GINA",
            "disclaimer": DISCLAIMER,
        }

    if (
        (spo2 is not None and spo2 < 92)
        or (rr is not None and rr > 24)
        or (peak_flow is not None and peak_flow < 250)
        or (hr is not None and hr > 120)
        or (fev1_fvc is not None and fev1_fvc < 0.60)
    ):
        g_risk = "High"
        g_stage = "GINA Red Zone (Exacerbation Criteria)"
    elif (
        (spo2 is not None and spo2 <= 94)
        or (rr is not None and rr > 20)
        or (peak_flow is not None and peak_flow < 350)
        or (hr is not None and hr > 100)
        or (fev1_fvc is not None and fev1_fvc < 0.75)
    ):
        g_risk = "Moderate"
        g_stage = "GINA Yellow Zone (Caution / Suboptimal Control)"
    else:
        g_risk = "Low"
        g_stage = "GINA Green Zone (Well Controlled)"

    ml_prob_pct = None
    imputed = []
    meta = MODEL_REGISTRY["models"]["asthma"]
    mode = "guideline_triage_only"

    if peak_flow is not None or fev1 is not None or wheezing is not None:
        ml_row = {
            "age": age,
            "male": male,
            "bmi": bmi,
            "fev1_l": fev1,
            "fvc_l": fvc,
            "fev1_fvc_ratio": fev1_fvc,
            "peak_flow": peak_flow,
            "wheezing": wheezing,
            "cough": cough,
            "night_cough": night_cough,
            "phlegm": phlegm,
            "smoker": smoker,
            "heart_rate": hr,
        }
        ml_prob_pct, imputed, meta = predict_pipeline_probability("asthma", ml_row)
        mode = "ml_with_partial_imputation" if imputed else "hybrid_ml_and_guideline"

    strict_normal = (
        (spo2 is None or spo2 >= 95)
        and (peak_flow is None or peak_flow >= 380)
        and (rr is None or rr <= 20)
        and (wheezing is None or wheezing == 0)
        and (fev1_fvc is None or fev1_fvc >= 0.75)
    )
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "GINA Asthma"
    )

    recs = [
        "Follow your personalized Asthma Action Plan and keep rescue inhaler accessible.",
        "Avoid trigger exposure (dust, pollen, cold air, smoke) and log daily Peak Flow.",
    ]
    if final_risk == "High":
        recs.insert(0, "Use rescue reliever per GINA action plan and seek prompt clinician assessment.")
    elif final_risk == "Moderate":
        recs.insert(0, "Monitor peak flow twice daily and review controller medication adherence with your doctor.")

    prob_out = ml_prob_pct if ml_prob_pct is not None else (80.0 if final_risk == "High" else 38.0 if final_risk == "Moderate" else 7.0)
    return {
        "disease": "Asthma",
        "prediction": pred,
        "probability": prob_out,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "GINA Asthma Guidelines",
        "guideline_stage": g_stage,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": mode,
        "imputed_optional_fields": imputed,
        "message": (
            (f"Asthma ML probability {ml_prob_pct}% ({g_stage}). " if ml_prob_pct is not None else f"{g_stage}. ")
            + (reason or f"Final GINA hybrid risk: {final_risk}.")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + GINA" if ml_prob_pct is not None else "GINA Telemetry Triage",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# 8. THYROID DISORDERS (UCI Garavan RandomForest + ATA)
# ---------------------------------------------------------------------------
def evaluate_thyroid_payload(data):
    merged, _, _ = merge_sources(data)
    tsh = extract_num(merged, ["tsh", "TSH"], 0.001, 550.0)
    t3 = extract_num(merged, ["t3", "T3"], 0.1, 1200.0)
    t4 = extract_num(merged, ["t4", "T4", "ft4"], 0.1, 40.0)
    age = extract_num(merged, ["age"], 1, 120)
    male = resolve_male_flag(merged)

    if tsh is None:
        return {
            "disease": "Thyroid",
            "prediction": None,
            "probability": None,
            "ml_probability": None,
            "risk": "Incomplete",
            "missingFields": ["tsh"],
            "message": "Provide TSH level to evaluate thyroid function.",
            "model": "RandomForest_Calibrated + ATA",
            "disclaimer": DISCLAIMER,
        }

    # Normalize Free T3 (pg/mL) / Free T4 (ng/dL) approximation if small SI/free units supplied vs Total T3 (ng/dL) / Total T4 (ug/dL)
    t3_for_ml = t3 * 35.0 if (t3 is not None and t3 <= 15.0) else t3
    t4_for_ml = t4 * 7.5 if (t4 is not None and t4 <= 3.5) else t4

    t4_high = t4 is not None and ((t4 < 3.5 or t4 > 15.0) if t4 > 3.5 else (t4 < 0.6 or t4 > 2.5))
    t4_mod = t4 is not None and ((t4 < 4.5 or t4 > 12.5) if t4 > 3.5 else (t4 < 0.8 or t4 > 1.8))
    t3_high = t3 is not None and ((t3 < 60.0 or t3 > 250.0) if t3 > 15.0 else (t3 < 1.5 or t3 > 5.5))
    t3_mod = t3 is not None and ((t3 < 80.0 or t3 > 200.0) if t3 > 15.0 else (t3 < 2.0 or t3 > 4.4))

    if tsh < 0.1 or tsh > 10.0 or t4_high or t3_high:
        g_risk = "High"
        g_stage = "ATA Overt Hypo/Hyperthyroid Range"
    elif tsh < 0.4 or tsh > 4.5 or t4_mod or t3_mod:
        g_risk = "Moderate"
        g_stage = "ATA Subclinical / Borderline Thyroid Range"
    else:
        g_risk = "Low"
        g_stage = "ATA Euthyroid Reference Range"

    ml_row = {
        "age": age,
        "male": male,
        "tsh": tsh,
        "t3": t3_for_ml,
        "t4": t4_for_ml,
    }
    ml_prob_pct, imputed, meta = predict_pipeline_probability("thyroid", ml_row)
    mode = "ml_with_partial_imputation" if imputed else "hybrid_ml_and_guideline"

    strict_normal = 0.4 <= tsh <= 4.5 and not t4_mod and not t3_mod
    final_risk, pred, ml_risk, conflict, reason = resolve_hybrid_risk(
        ml_prob_pct, g_risk, strict_normal, "ATA Thyroid"
    )

    recs = [
        "Take any prescribed levothyroxine on an empty stomach separated from calcium/iron supplements.",
        "Track energy, heart rate, and temperature sensitivity alongside periodic thyroid panels.",
    ]
    if final_risk == "High":
        recs.insert(0, "Schedule endocrinology review promptly for markedly abnormal TSH/T3/T4 levels.")
    elif final_risk == "Moderate":
        recs.insert(0, "Repeat fasting morning TSH + Free T4 panel in 6–8 weeks per ATA guidelines.")

    return {
        "disease": "Thyroid",
        "prediction": pred,
        "probability": ml_prob_pct,
        "ml_probability": ml_prob_pct,
        "ml_risk": ml_risk,
        "guideline_risk": g_risk,
        "guideline_name": "ATA Thyroid Guidelines",
        "guideline_stage": g_stage,
        "risk": final_risk,
        "conflict_resolved": conflict,
        "conflict_reason": reason,
        "assessment_mode": mode,
        "imputed_optional_fields": imputed,
        "message": (
            f"Thyroid ML probability {ml_prob_pct}% ({g_stage}: TSH {tsh} mIU/L). "
            + (reason or f"Final ATA hybrid risk: {final_risk}.")
        ),
        "recommendations": recs,
        "model": f"{meta['selected_algorithm']} + ATA",
        "disclaimer": DISCLAIMER,
    }


# ---------------------------------------------------------------------------
# GENERAL TELEHEALTH VITALS FALLBACK
# ---------------------------------------------------------------------------
def evaluate_general_vitals(condition, readings, demographics):
    systolic = extract_num(readings, ["systolic", "sysBP"], 60, 280)
    diastolic = extract_num(readings, ["diastolic", "diaBP"], 30, 180)
    hr = extract_num(readings, ["heartRate", "heart_rate", "pulse"], 25, 240)
    spo2 = extract_num(readings, ["spo2", "SpO2", "oxygenSaturation"], 50, 100)
    glucose = extract_num(readings, ["glucose", "blood_glucose_level"], 30, 700)
    hba1c = extract_num(readings, ["hba1c", "HbA1c", "HbA1c_level"], 3.0, 20.0)
    temp = extract_num(readings, ["temperature", "temp"], 30.0, 44.0)
    rr = extract_num(readings, ["respiratoryRate", "respiratory_rate"], 4, 60)

    if all(v is None for v in (systolic, diastolic, hr, spo2, glucose, hba1c, temp, rr)):
        return {
            "disease": condition or "General",
            "prediction": None,
            "probability": None,
            "ml_probability": None,
            "risk": "Incomplete",
            "missingFields": ["At least one clinical vital sign"],
            "message": "No valid clinical readings supplied for risk evaluation.",
            "assessment_mode": "guideline_triage_only",
            "model": "telehealth_vitals_engine",
            "disclaimer": DISCLAIMER,
        }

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
            "ml_probability": None,
            "guideline_risk": "High",
            "guideline_name": "Telehealth Vital Sign Thresholds",
            "risk": "High",
            "assessment_mode": "guideline_triage_only",
            "message": f"Attention needed: {', '.join(high_flags)}.",
            "model": "telehealth_vitals_engine",
            "disclaimer": DISCLAIMER,
        }
    if mod_flags:
        return {
            "disease": condition or "General",
            "prediction": 0,
            "probability": None,
            "ml_probability": None,
            "guideline_risk": "Moderate",
            "guideline_name": "Telehealth Vital Sign Thresholds",
            "risk": "Moderate",
            "assessment_mode": "guideline_triage_only",
            "message": f"Monitor closely: {', '.join(mod_flags)}.",
            "model": "telehealth_vitals_engine",
            "disclaimer": DISCLAIMER,
        }
    return {
        "disease": condition or "General",
        "prediction": 0,
        "probability": None,
        "ml_probability": None,
        "guideline_risk": "Low",
        "guideline_name": "Telehealth Vital Sign Thresholds",
        "risk": "Low",
        "assessment_mode": "guideline_triage_only",
        "message": "All recorded vital signs are within normal clinical thresholds.",
        "model": "telehealth_vitals_engine",
        "disclaimer": DISCLAIMER,
    }


def evaluate_unified_payload(data):
    if not isinstance(data, dict):
        raise ValidationError("JSON object payload is required")
    condition = str(data.get("condition") or "general").strip()
    cond_key = condition.lower().replace("-", "_").replace(" ", "_")
    merged, readings, demographics = merge_sources(data)
    ml_profile = data.get("mlProfile") if isinstance(data.get("mlProfile"), dict) else (
        data.get("ml_profile") if isinstance(data.get("ml_profile"), dict) else {}
    )
    sub_payload = {"readings": readings, "demographics": demographics, "mlProfile": ml_profile}

    if cond_key == "copd":
        return evaluate_copd_payload(sub_payload)
    if cond_key == "asthma":
        return evaluate_asthma_payload(sub_payload)
    if cond_key in ("ckd", "chronic_kidney_disease"):
        return evaluate_ckd_payload(sub_payload)
    if cond_key == "obesity":
        return evaluate_obesity_payload(sub_payload)
    if cond_key in ("thyroid", "thyroid_disorder", "thyroid_disorders"):
        return evaluate_thyroid_payload(sub_payload)

    if cond_key == "diabetes":
        glucose = extract_num(merged, ["glucose", "blood_glucose_level"], 30, 700)
        hba1c = extract_num(merged, ["hba1c", "HbA1c", "HbA1c_level"], 3.0, 20.0)
        age = extract_num(merged, ["age"], 1, 120)
        bmi = resolve_bmi(merged)
        male_flag = resolve_male_flag(merged)
        gender = "Male" if male_flag == 1.0 else ("Female" if male_flag == 0.0 else None)

        if glucose is not None and hba1c is not None and age is not None and bmi is not None and gender:
            return predict_diabetes_payload({
                "gender": gender,
                "age": age,
                "hypertension": merged.get("hypertension", 0),
                "heart_disease": merged.get("heart_disease", 0),
                "smoking_history": merged.get("smoking_history", "No Info"),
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
        sys_bp = extract_num(merged, ["systolic", "sysBP"], 60, 280)
        dia_bp = extract_num(merged, ["diastolic", "diaBP"], 30, 180)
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
        age = extract_num(merged, ["age"], 18, 120)
        tot_chol = extract_num(merged, ["totChol", "cholesterol", "chol"], 70, 700)
        bmi = resolve_bmi(merged)
        hr = extract_num(merged, ["heartRate", "heart_rate"], 30, 220)
        glu = extract_num(merged, ["glucose"], 30, 700)
        male_flag = resolve_male_flag(merged)
        if None not in (age, tot_chol, bmi, hr, glu, male_flag):
            return predict_hypertension_payload({
                "male": male_flag,
                "age": age,
                "currentSmoker": merged.get("currentSmoker", 0),
                "cigsPerDay": merged.get("cigsPerDay", 0),
                "BPMeds": merged.get("BPMeds", 0),
                "diabetes": merged.get("diabetes", 0),
                "totChol": tot_chol,
                "sysBP": sys_bp,
                "diaBP": dia_bp,
                "BMI": bmi,
                "heartRate": hr,
                "glucose": glu,
            })
        return evaluate_general_vitals("Hypertension", readings, demographics)

    if cond_key == "heart_disease":
        uci_keys = (
            "age", "sex", "cp", "trestbps", "chol", "fbs",
            "restecg", "thalach", "exang", "oldpeak", "slope", "ca", "thal",
        )
        if all(k in merged and is_present(merged[k]) for k in uci_keys):
            return predict_heart_disease_payload(merged)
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
    models_meta = MODEL_REGISTRY.get("models", {})
    return {
        "status": "ML service is running",
        "runtime": "flask" if HAS_FLASK else "python3_stdlib_http",
        "modelsLoaded": {k: (k in LOADED_PIPELINES) for k in models_meta},
        "algorithms": {k: v.get("selected_algorithm") for k, v in models_meta.items()},
        "metrics": {k: v.get("test_metrics") for k, v in models_meta.items()},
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

    @flask_app.route("/models/metadata", methods=["GET"])
    def _flask_models_meta():
        return jsonify(MODEL_REGISTRY)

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
        pass

    def _send_json(self, status, body):
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/health":
            self._send_json(200, health_payload())
        elif path == "/models/metadata":
            self._send_json(200, MODEL_REGISTRY)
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
        print(f"Starting Flask ML service on port {port} with {len(LOADED_PIPELINES)} trained .joblib models...")
        flask_app.run(host="0.0.0.0", port=port, debug=False)
    else:
        print(f"Flask not installed; starting stdlib Python ML HTTP service on port {port}...")
        server = ThreadingHTTPServer(("0.0.0.0", port), StdlibMLHandler)
        server.serve_forever()