# Hybrid ML & Medical Guideline Integration Documentation

This document describes the end-to-end architecture, public clinical datasets, preprocessing rules, calibrated scikit-learn ML pipelines, evidence-based medical guidelines, and conflict-resolution logic implemented across all **8 clinical conditions** in the FHIR Telehealth platform.

---

## 1. Architecture Overview

The risk assessment workflow connects four layers:

1. **React + TypeScript Frontend (`frontend/`)**:
   - Captures structured daily vitals alongside optional secondary clinical labs, spirometry (`FEV1`, `FVC`, respiratory symptoms), and lifestyle baseline profiles (`frontend/src/pages/HealthMonitoring.tsx`, `frontend/src/pages/Conditions.tsx`).
   - Displays both patient-friendly hybrid risk insights (`frontend/src/pages/Dashboard.tsx`) and detailed clinician decision-support breakdowns (`frontend/src/pages/DoctorDashboard.tsx`), distinguishing ML probability from medical guideline stage, conflict resolutions, and optional-feature imputation.
2. **Express + SQLite Backend (`backend/`)**:
   - Hydrates patient demographics (`patient_profiles.demographics`), condition-specific profiles (`patient_conditions.ml_profile`, `condition_details`), and comorbidities before calling the Python ML service (`backend/src/controllers/readingsController.ts`, `backend/src/controllers/mlController.ts`).
   - Persists readings, HL7 FHIR R4 Observation resources, and ML predictions (`ml_predictions`) inside SQLite (`backend/data/telehealth.db`, or `/var/data/telehealth.db` in Render).
   - Exposes `GET /api/ml/models` and condition endpoints `/api/ml/*` plus `/api/risk/evaluate`.
3. **Python Hybrid ML & Guideline Service (`ml-services/`)**:
   - Loads 8 serialized `.joblib` `scikit-learn` pipelines (`ml-services/models/*_model.joblib`) and `ml-services/models/model_registry.json`.
   - Evaluates both calibrated ML probabilities and clinical guideline staging (`AHA/ACC`, `ADA`, `KDIGO`, `WHO`, `GOLD`, `GINA`, `ATA`), applying deterministic conflict resolution (`resolve_hybrid_risk` in `ml-services/app.py`).

---

## 2. Genuine Public Datasets & Honest Clinical Preprocessing

Every ML pipeline was trained strictly on verified, publicly available clinical cohorts with zero synthetic rows generated (`ml-services/scripts/download_datasets.py`, `ml-services/train_all_models.py`):

| Condition | Dataset Source | Clean Deduplicated N | Positives | Target & Leak-Prevention Notes |
|---|---|---:|---:|---|
| **Heart Disease** | UCI Cleveland (`processed.cleveland.data`) | 303 | 139 (45.9%) | Angiographic stenosis presence (`num > 0`); missing `?` values handled inside train-fit pipeline imputer. |
| **Hypertension** | Framingham Heart Study (`hypertension.csv`) | 4,240 | 1,317 (31.1%) | 10-year hypertension/CVD risk cohort paired with AHA/ACC 2017 BP staging (`sysBP`/`diaBP`). |
| **Diabetes** | Clinical EHR 100k (`diabetes_prediction_dataset.csv`) | 96,128 | 8,482 (8.8%) | Deduplicated Female/Male clinical records combining HbA1c, random glucose, BMI, age, hypertension, and heart disease. |
| **Chronic Kidney Disease** | CDC NHANES 2021–2023 (`CKD_NHANES_2021_2023.csv`) | 6,041 | 1,001 (16.6%) | Re-adjudicated true KDIGO label `(eGFR < 60) \| (uACR >= 30)` on complete adults (correcting raw CSV missing-value corruption); `eGFR` and `uACR` excluded from ML inputs to prevent formula leakage, then paired with KDIGO guidelines at runtime. |
| **Obesity** | UCI Obesity & Lifestyle (`obesity.csv`) | 608 | 164 (27.0%) | Filtered strictly to the 608 non-SMOTE-interpolated original survey rows; `Weight` & `Height` excluded from ML inputs so ML scores behavioral/familial propensity while WHO BMI handles anthropometry. |
| **COPD** | CDC NHANES 2009–2012 (`nhanes_copd_2009_2012.csv`) | 9,136 | 1,297 (14.2%) | Built directly from CDC NHANES XPT modules (`DEMO`, `SPX`, `MCQ`, `RDQ`, `BMX`, `SMQ`, `BPX`); self-reported emphysema/chronic bronchitis or GOLD `FEV1/FVC < 0.70` excluding pure asthma. |
| **Asthma** | CDC NHANES 2009–2012 (`nhanes_asthma_2009_2012.csv`) | 13,716 | 1,199 (8.7%) | Active doctor-diagnosed asthma (`MCQ010 == 1 & MCQ035 == 1`) with spirometry, peak flow, wheezing, cough, and smoking status. |
| **Thyroid Disorders** | UCI Garavan Institute (`uci_thyroid0387_clean.csv`) | 6,942 | 872 (12.6%) | Deduplicated records with active hypo/hyperthyroid codes (`A–H` vs `-`); SI T3 (`nmol/L`) and TT4 (`nmol/L`) converted to US units (`ng/dL`, `ug/dL`) matching telehealth lab forms. |

### Honest Limitations Explicitly Documented
- **Obesity cohort size:** Removing pre-release SMOTE interpolation reduced the UCI survey cohort from 2,111 rows to 608 genuine responses. Behavioral ML is therefore intentionally paired with deterministic **WHO BMI classification** for primary anthropometric risk stratification.
- **COPD & Asthma telemetry vs. spirometry mode:** When patients log quick daily home telemetry (e.g., `SpO2`, `respiratoryRate`, `heartRate`) without spirometry (`FEV1`, `FVC`, `Peak Flow`, symptoms), the service avoids fabricating lung volumes and transparently executes **GOLD / GINA Telemetry Triage** (`guideline_triage_only`). Providing spirometry/symptoms enables full **Hybrid ML + Guideline** scoring (`ml_prob_pct`).
- **Asthma positive recall at `P >= 0.50`:** Because population prevalence is 8.7% and non-spirometry NHANES records have moderate overlap with other respiratory profiles, `ROC-AUC` is **0.8290** while `P >= 0.50` precision/specificity favors avoiding false positives (`Specificity = 0.9780`). Combining ML with **GINA Red/Yellow triage (`>= 20%` / PEF & SpO2 thresholds)** raises sensitivity cleanly for clinical triage (`0.762`).

---

## 3. Model Comparison & Held-Out Test Performance

All 4 candidate families (`LogisticRegression`, `RandomForest`, `GradientBoosting`, `HistGradientBoosting`) were compared per disease via stratified cross-validation on `X_train` (80%) with sigmoid Platt probability calibration (`CalibratedClassifierCV(cv=3)`), then evaluated once on an independent **20% stratified held-out test split** (`random_state=42`):

| Disease | Selected Algorithm | Test N | Acc | Prec | Rec (Sens) | Spec | F1 | ROC-AUC | PR-AUC | Brier |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Heart Disease** | `LogisticRegression` | 61 | 0.8689 | 0.8125 | 0.9286 | 0.8182 | 0.8667 | **0.9513** | 0.9234 | 0.0919 |
| **Hypertension** | `GradientBoosting_Calibrated` | 848 | 0.8903 | 0.7972 | 0.8669 | 0.9009 | 0.8306 | **0.9573** | 0.9011 | 0.0761 |
| **Diabetes** | `HistGradientBoosting_Calibrated` | 19,226 | 0.9719 | 0.9825 | 0.6934 | 0.9988 | 0.8130 | **0.9772** | 0.8819 | 0.0235 |
| **CKD** | `GradientBoosting_Calibrated` | 1,209 | 0.9057 | 0.9216 | 0.4700 | 0.9921 | 0.6225 | **0.8637** | 0.7292 | 0.0783 |
| **Obesity** | `RandomForest_Calibrated` | 122 | 0.8934 | 0.9545 | 0.6364 | 0.9888 | 0.7636 | **0.8938** | 0.8574 | 0.0874 |
| **COPD** | `HistGradientBoosting_Calibrated` | 1,828 | 0.9147 | 0.7766 | 0.5615 | 0.9732 | 0.6518 | **0.9167** | 0.7148 | 0.0645 |
| **Asthma** | `GradientBoosting_Calibrated` | 2,744 | 0.9176 | 0.5565 | 0.2875 | 0.9780 | 0.3791 | **0.8290** | 0.4296 | 0.0613 |
| **Thyroid** | `RandomForest_Calibrated` | 1,389 | 0.9669 | 0.8636 | 0.8736 | 0.9802 | 0.8686 | **0.9929** | 0.9517 | 0.0266 |

Generated evaluation artifacts:
- `ml-services/evaluation/model_comparison.csv` (all 32 candidate runs)
- `ml-services/evaluation/final_metrics.csv` & `ml-services/evaluation/results.json`
- `ml-services/evaluation/confusion_matrices/{disease}_cm.png` + `all_8_diseases_summary.png`

---

## 4. Medical Guidelines & Conflict-Resolution Rules

Each condition pairs calibrated ML probabilities (`Low < 20%`, `Moderate 20–49.9%`, `High >= 50%`) with deterministic clinical guidelines inside `resolve_hybrid_risk` (`ml-services/app.py`):

1. **Heart Disease (`AHA/ACC Cardiac`):** Critical override for `trestbps >= 160`, `oldpeak >= 2.0`, `ca >= 2`, or exercise angina with asymptomatic pain. Strict-normal guard caps asymptomatic baseline biomarkers (`BP < 125`, `Chol < 200`, `oldpeak <= 0.5`, `ca == 0`) at `Moderate`.
2. **Hypertension (`AHA/ACC 2017`):** Crisis `>= 180/120` or hypotensive `< 90` systolic overrides to `High`; Stage 1/2 (`130–159/80–99`) triggers at least `Moderate`. Normotensive readings (`90–119 / 55–79`) are protected from false acute `High` alarms caused by age/cholesterol background risk.
3. **Diabetes (`ADA`):** `HbA1c >= 6.5%` or glucose `>= 200` / `< 70 mg/dL` overrides to `High`; prediabetes range (`HbA1c >= 5.7%` or glucose `>= 140`) escalates at least to `Moderate`. Strict normoglycemia (`HbA1c < 5.7%`, glucose `70–125`) caps demographic ML `High` at `Moderate`.
4. **CKD (`KDIGO 2024`):** Stages `G1–G5` from `eGFR` plus `uACR` and BP (`eGFR < 30`, `Cr >= 3.0`, `uACR >= 300`, `SBP >= 160` -> `High`; `eGFR < 60`, `Cr > 1.3`, `uACR >= 30`, `BP >= 135/85` -> `Moderate`). Normal renal panel (`eGFR >= 60`, `Cr <= 1.2`, `uACR < 30`, `SBP < 130`) caps demographic/age risk at `Moderate`.
5. **Obesity (`WHO Adult BMI`):** `BMI >= 35` -> `High` (Class II/III); `BMI 30–34.9` or `< 18.5` -> `Moderate` (Class I / Underweight); `BMI 18.5–29.9` (`strict_normal` upper guard `< 30`) prevents sedentary lifestyle ML scores from misclassifying healthy or overweight patients as acute `High`.
6. **COPD (`GOLD`):** Hypoxemia (`SpO2 < 90%`), tachypnea (`RR > 24`), tachycardia (`HR > 120`), or severe obstruction (`FEV1/FVC < 0.50` or `FEV1 < 1.2L`) -> `High`; borderline SpO2 `<= 94%` or `FEV1/FVC < 0.70` -> `Moderate`.
7. **Asthma (`GINA`):** Red Zone (`SpO2 < 92%`, `RR > 24`, `Peak Flow < 250 L/min`, `FEV1/FVC < 0.60`) -> `High`; Yellow Zone (`SpO2 <= 94%`, `Peak Flow < 350`, `FEV1/FVC < 0.75`) -> `Moderate`; Green Zone (`strict_normal`) prevents well-controlled asymptomatic profiles from firing `High`.
8. **Thyroid (`ATA`):** Overt dysfunction (`TSH < 0.1` or `> 10.0`, or extreme T3/T4) -> `High`; subclinical (`TSH 0.1–0.39` or `4.51–10.0`) -> `Moderate`; euthyroid `TSH 0.4–4.5` with normal T3/T4 caps acute risk at `Moderate`.

---

## 5. Verification & Reproducibility Commands

```bash
# 1. Re-run reproducible evaluation across all 8 diseases (held-out 20% test splits)
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 python3 ml-services/evaluate_performance.py

# 2. Run automated Python unit & API integration tests
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 python3 -m unittest ml-services/tests/test_models_and_api.py -v

# 3. Retrain all 8 models & regenerate comparison CSVs + confusion matrix PNGs
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 python3 ml-services/train_all_models.py
```
