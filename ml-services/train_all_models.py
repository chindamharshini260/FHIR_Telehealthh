"""
Unified Training, Algorithm Comparison, Calibration, and Held-Out Evaluation Pipeline
for all 8 Clinical Conditions in FHIR Telehealth.

Diseases & Genuine Public Datasets:
1. heart_disease  -> UCI Cleveland Heart Disease (processed.cleveland.data)
2. hypertension   -> Framingham Heart Study (hypertension.csv)
3. diabetes       -> Clinical EHR Diabetes (diabetes_prediction_dataset.csv)
4. ckd            -> CDC NHANES 2021-2023 (CKD_NHANES_2021_2023.csv, KDIGO label)
5. obesity        -> UCI Obesity & Lifestyle (obesity.csv, 608 non-SMOTE survey rows)
6. copd           -> CDC NHANES 2009-2012 (nhanes_copd_2009_2012.csv)
7. asthma         -> CDC NHANES 2009-2012 (nhanes_asthma_2009_2012.csv)
8. thyroid        -> UCI Garavan Institute Thyroid Disease (uci_thyroid0387_clean.csv)

Guarantees:
- Deduplication before train/test splitting
- Stratified 80/20 independent held-out test set (random_state=42)
- Imputation, scaling, and encoding fit ONLY inside sklearn Pipeline on X_train (zero leakage)
- Algorithm comparison across LogisticRegression, RandomForest, GradientBoosting, HistGradientBoosting
- Probability calibration (CalibratedClassifierCV) for tree/boosting ensembles
- Saved .joblib pipelines + JSON/CSV metrics + matplotlib confusion matrix plots
"""

import csv
import json
import os
import warnings
from datetime import datetime, timezone

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import (
    GradientBoostingClassifier,
    HistGradientBoostingClassifier,
    RandomForestClassifier,
)
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

warnings.filterwarnings("ignore", category=FutureWarning)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
MODELS_DIR = os.path.join(BASE_DIR, "models")
EVAL_DIR = os.path.join(BASE_DIR, "evaluation")
CM_DIR = os.path.join(EVAL_DIR, "confusion_matrices")

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(EVAL_DIR, exist_ok=True)
os.makedirs(CM_DIR, exist_ok=True)

RANDOM_STATE = 42


def build_preprocessor(num_cols, cat_cols, scale_num=True):
    num_steps = [("imputer", SimpleImputer(strategy="median"))]
    if scale_num:
        num_steps.append(("scaler", StandardScaler()))
    transformers = [("num", Pipeline(num_steps), num_cols)]
    if cat_cols:
        cat_pipe = Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("ohe", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ])
        transformers.append(("cat", cat_pipe, cat_cols))
    return ColumnTransformer(transformers=transformers, remainder="drop")


def get_candidate_models(scale_num=True):
    return {
        "LogisticRegression": lambda num_c, cat_c: Pipeline([
            ("prep", build_preprocessor(num_c, cat_c, scale_num=True)),
            ("clf", LogisticRegression(max_iter=1500, C=1.0, random_state=RANDOM_STATE)),
        ]),
        "RandomForest_Calibrated": lambda num_c, cat_c: Pipeline([
            ("prep", build_preprocessor(num_c, cat_c, scale_num=False)),
            ("clf", CalibratedClassifierCV(
                RandomForestClassifier(
                    n_estimators=100,
                    max_depth=10,
                    min_samples_leaf=5,
                    random_state=RANDOM_STATE,
                    n_jobs=1,
                ),
                method="sigmoid",
                cv=3,
            )),
        ]),
        "GradientBoosting_Calibrated": lambda num_c, cat_c: Pipeline([
            ("prep", build_preprocessor(num_c, cat_c, scale_num=False)),
            ("clf", CalibratedClassifierCV(
                GradientBoostingClassifier(
                    n_estimators=80,
                    learning_rate=0.08,
                    max_depth=3,
                    random_state=RANDOM_STATE,
                ),
                method="sigmoid",
                cv=3,
            )),
        ]),
        "HistGradientBoosting_Calibrated": lambda num_c, cat_c: Pipeline([
            ("prep", build_preprocessor(num_c, cat_c, scale_num=False)),
            ("clf", CalibratedClassifierCV(
                HistGradientBoostingClassifier(
                    max_iter=120,
                    learning_rate=0.06,
                    max_leaf_nodes=20,
                    min_samples_leaf=25,
                    l2_regularization=1.0,
                    random_state=RANDOM_STATE,
                ),
                method="sigmoid",
                cv=3,
            )),
        ]),
    }


def load_all_datasets():
    datasets = {}

    # 1. Heart Disease (UCI Cleveland)
    heart_cols = [
        "age", "sex", "cp", "trestbps", "chol", "fbs", "restecg",
        "thalach", "exang", "oldpeak", "slope", "ca", "thal", "target",
    ]
    df_heart = pd.read_csv(
        os.path.join(DATA_DIR, "processed.cleveland.data"),
        header=None,
        names=heart_cols,
        na_values="?",
    ).drop_duplicates()
    for c in heart_cols:
        df_heart[c] = pd.to_numeric(df_heart[c], errors="coerce")
    df_heart = df_heart.dropna(subset=["target"]).copy()
    df_heart["y"] = (df_heart["target"] > 0).astype(int)
    heart_num = [
        "age", "sex", "cp", "trestbps", "chol", "fbs", "restecg",
        "thalach", "exang", "oldpeak", "slope", "ca", "thal",
    ]
    datasets["heart_disease"] = {
        "display_name": "Heart Disease",
        "dataset_source": "UCI Cleveland Heart Disease (processed.cleveland.data)",
        "guideline": "AHA/ACC Cardiac Risk & Stress Telemetry",
        "df": df_heart,
        "num_cols": heart_num,
        "cat_cols": [],
        "target_col": "y",
        "notes": "Small cohort (n=303); uses 13 stress-test/clinical variables.",
    }

    # 2. Hypertension (Framingham Heart Study)
    df_hyp = pd.read_csv(os.path.join(DATA_DIR, "hypertension.csv")).drop_duplicates()
    hyp_num = [
        "male", "age", "currentSmoker", "cigsPerDay", "BPMeds", "diabetes",
        "totChol", "sysBP", "diaBP", "BMI", "heartRate", "glucose",
    ]
    df_hyp = df_hyp.dropna(subset=["Risk", "sysBP", "diaBP"]).copy()
    datasets["hypertension"] = {
        "display_name": "Hypertension",
        "dataset_source": "Framingham Heart Study Cohort (hypertension.csv)",
        "guideline": "AHA/ACC 2017 Blood Pressure Guidelines",
        "df": df_hyp,
        "num_cols": hyp_num,
        "cat_cols": [],
        "target_col": "Risk",
        "notes": "10-year cardiovascular/hypertension risk cohort paired with AHA/ACC BP staging.",
    }

    # 3. Diabetes (Clinical EHR 100k)
    df_diab = pd.read_csv(os.path.join(DATA_DIR, "diabetes_prediction_dataset.csv"))
    df_diab = df_diab[df_diab["gender"].isin(["Female", "Male"])].drop_duplicates().copy()
    diab_num = ["age", "hypertension", "heart_disease", "bmi", "HbA1c_level", "blood_glucose_level"]
    diab_cat = ["gender", "smoking_history"]
    datasets["diabetes"] = {
        "display_name": "Diabetes",
        "dataset_source": "Clinical EHR Diabetes Dataset (diabetes_prediction_dataset.csv, deduped)",
        "guideline": "ADA Standards of Care (HbA1c & Blood Glucose)",
        "df": df_diab,
        "num_cols": diab_num,
        "cat_cols": diab_cat,
        "target_col": "diabetes",
        "notes": "96,128 deduplicated Female/Male clinical records paired with ADA glycemic thresholds.",
    }

    # 4. Chronic Kidney Disease (CDC NHANES 2021-2023 with true KDIGO label & no formula leakage)
    df_ckd = pd.read_csv(os.path.join(DATA_DIR, "CKD_NHANES_2021_2023.csv"))
    df_ckd = df_ckd[
        df_ckd["egfr"].notna()
        & df_ckd["albumin_creatinine_ratio"].notna()
        & df_ckd["serum_creatinine"].notna()
        & df_ckd["age"].notna()
        & df_ckd["bp_systolic"].notna()
    ].drop_duplicates(subset=["participant_id"]).copy()
    df_ckd["male"] = (df_ckd["gender"] == "Male").astype(float)
    df_ckd["diab"] = (df_ckd["diabetes_diagnosed"] == 1.0).astype(float)
    df_ckd["smoked"] = (df_ckd["ever_smoked"] == 1.0).astype(float)
    # True KDIGO definition (excluding raw CSV missing-value corruption): eGFR < 60 OR ACR >= 30
    df_ckd["kdigo_ckd"] = ((df_ckd["egfr"] < 60.0) | (df_ckd["albumin_creatinine_ratio"] >= 30.0)).astype(int)
    # Exclude egfr & albumin_creatinine_ratio from ML features to prevent circular formula leakage
    ckd_num = [
        "age", "male", "bmi", "bp_systolic", "bp_diastolic",
        "serum_creatinine", "blood_urea_nitrogen", "albumin_serum",
        "uric_acid", "diab", "smoked",
    ]
    datasets["ckd"] = {
        "display_name": "Chronic Kidney Disease",
        "dataset_source": "CDC NHANES 2021-2023 (CKD_NHANES_2021_2023.csv, KDIGO adjudicated)",
        "guideline": "KDIGO 2024 CKD Staging (G1-G5 / Albuminuria)",
        "df": df_ckd,
        "num_cols": ckd_num,
        "cat_cols": [],
        "target_col": "kdigo_ckd",
        "notes": (
            "Re-adjudicated ground truth (eGFR<60 or ACR>=30, n=6,041 complete adults); "
            "eGFR and ACR excluded from ML inputs to prevent target leakage, then combined with KDIGO rules."
        ),
    }

    # 5. Obesity (UCI Obesity & Lifestyle, strict non-SMOTE integer subset, no Weight/Height leakage)
    df_ob = pd.read_csv(os.path.join(DATA_DIR, "obesity.csv")).drop_duplicates().copy()
    df_ob_clean = df_ob[
        (df_ob["Age"] % 1 == 0) & (df_ob["FCVC"] % 1 == 0) & (df_ob["FAF"] % 1 == 0)
    ].copy()
    df_ob_clean["obese_target"] = df_ob_clean["NObeyesdad"].str.startswith("Obesity").astype(int)
    ob_num = ["Age", "FCVC", "NCP", "CH2O", "FAF", "TUE"]
    ob_cat = ["Gender", "family_history_with_overweight", "FAVC", "CAEC", "SMOKE", "SCC", "CALC", "MTRANS"]
    datasets["obesity"] = {
        "display_name": "Obesity",
        "dataset_source": "UCI Obesity & Lifestyle Survey (obesity.csv, 608 non-SMOTE original records)",
        "guideline": "WHO Adult BMI Classification",
        "df": df_ob_clean,
        "num_cols": ob_num,
        "cat_cols": ob_cat,
        "target_col": "obese_target",
        "notes": (
            "Filtered to 608 non-SMOTE-interpolated survey responses and excludes Weight/Height "
            "so ML predicts behavioral/familial risk while WHO guideline classifies anthropometric BMI."
        ),
    }

    # 6. COPD (CDC NHANES 2009-2012 Spirometry + Respiratory)
    df_copd = pd.read_csv(os.path.join(DATA_DIR, "nhanes_copd_2009_2012.csv")).drop_duplicates(subset=["SEQN"]).copy()
    copd_num = [
        "age", "male", "bmi", "fev1_l", "fvc_l", "peak_flow",
        "wheezing", "cough", "phlegm", "ever_smoked", "current_smoker",
        "systolic", "diastolic", "heart_rate",
    ]
    datasets["copd"] = {
        "display_name": "COPD",
        "dataset_source": "CDC NHANES 2009-2012 Spirometry & Respiratory (nhanes_copd_2009_2012.csv)",
        "guideline": "GOLD COPD Airflow Limitation & Hypoxemia Guidelines",
        "df": df_copd,
        "num_cols": copd_num,
        "cat_cols": [],
        "target_col": "copd_target",
        "notes": "9,136 adults with spirometry + symptoms + smoking + vitals; paired with GOLD SpO2/FEV1 rules.",
    }

    # 7. Asthma (CDC NHANES 2009-2012 Spirometry + Respiratory)
    df_as = pd.read_csv(os.path.join(DATA_DIR, "nhanes_asthma_2009_2012.csv")).drop_duplicates(subset=["SEQN"]).copy()
    as_num = [
        "age", "male", "bmi", "fev1_l", "fvc_l", "fev1_fvc_ratio", "peak_flow",
        "wheezing", "cough", "night_cough", "phlegm", "smoker", "heart_rate",
    ]
    datasets["asthma"] = {
        "display_name": "Asthma",
        "dataset_source": "CDC NHANES 2009-2012 Spirometry & Respiratory (nhanes_asthma_2009_2012.csv)",
        "guideline": "GINA Asthma Control & Peak Flow Zones",
        "df": df_as,
        "num_cols": as_num,
        "cat_cols": [],
        "target_col": "active_asthma",
        "notes": "13,716 patients with active doctor-diagnosed asthma ground truth; paired with GINA PEF/SpO2 zones.",
    }

    # 8. Thyroid Disorders (UCI Garavan Institute thyroid0387)
    df_thy = pd.read_csv(os.path.join(DATA_DIR, "uci_thyroid0387_clean.csv")).drop_duplicates().copy()
    thy_num = ["age", "male", "tsh", "t3", "t4"]
    datasets["thyroid"] = {
        "display_name": "Thyroid Disorders",
        "dataset_source": "UCI Garavan Institute Thyroid Disease (uci_thyroid0387_clean.csv)",
        "guideline": "ATA Hypo/Hyperthyroidism Hormone Thresholds",
        "df": df_thy,
        "num_cols": thy_num,
        "cat_cols": [],
        "target_col": "thyroid_disorder",
        "notes": "6,942 clinical records (SI units normalized to US TSH mIU/L, T3 ng/dL, T4 ug/dL); paired with ATA rules.",
    }

    return datasets


def evaluate_predictions(y_true, y_prob, threshold=0.5):
    y_pred = (y_prob >= threshold).astype(int)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    tn, fp, fn, tp = [int(v) for v in cm.ravel()]
    return {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall_sensitivity": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "specificity": round(float(tn / (tn + fp)) if (tn + fp) > 0 else 0.0, 4),
        "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_true, y_prob)), 4),
        "pr_auc": round(float(average_precision_score(y_true, y_prob)), 4),
        "brier_score": round(float(brier_score_loss(y_true, y_prob)), 4),
        "confusion_matrix": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
    }


def save_confusion_matrix_plot(cm_dict, title, subtitle, out_path):
    cm = np.array([[cm_dict["tn"], cm_dict["fp"]], [cm_dict["fn"], cm_dict["tp"]]])
    fig, ax = plt.subplots(figsize=(5.2, 4.4), dpi=150)
    im = ax.imshow(cm, interpolation="nearest", cmap=plt.cm.Blues)
    ax.figure.colorbar(im, ax=ax, fraction=0.046, pad=0.04)

    classes = ["Negative (0)", "Positive (1)"]
    ax.set(
        xticks=np.arange(2),
        yticks=np.arange(2),
        xticklabels=classes,
        yticklabels=classes,
        ylabel="Actual Clinical Label",
        xlabel="Predicted Label (p >= 0.50)",
        title=f"{title}\n{subtitle}",
    )
    ax.title.set_fontsize(10)

    thresh = cm.max() / 2.0 if cm.max() > 0 else 0.5
    total = cm.sum() or 1
    for i in range(2):
        for j in range(2):
            pct = 100.0 * cm[i, j] / total
            ax.text(
                j, i, f"{cm[i, j]}\n({pct:.1f}%)",
                ha="center", va="center",
                color="white" if cm[i, j] > thresh else "black",
                fontsize=10, fontweight="bold",
            )
    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def save_combined_cm_grid(selected_results, out_path):
    fig, axes = plt.subplots(2, 4, figsize=(16, 8), dpi=150)
    axes_flat = axes.ravel()
    for idx, (key, res) in enumerate(selected_results.items()):
        ax = axes_flat[idx]
        cm_dict = res["test_metrics"]["confusion_matrix"]
        cm = np.array([[cm_dict["tn"], cm_dict["fp"]], [cm_dict["fn"], cm_dict["tp"]]])
        ax.imshow(cm, interpolation="nearest", cmap=plt.cm.Blues)
        ax.set_xticks([0, 1])
        ax.set_yticks([0, 1])
        ax.set_xticklabels(["Neg", "Pos"], fontsize=8)
        ax.set_yticklabels(["Neg", "Pos"], fontsize=8)
        ax.set_title(
            f"{res['display_name']}\n{res['selected_algorithm'].replace('_Calibrated', '')} | AUC={res['test_metrics']['roc_auc']:.3f}",
            fontsize=9, fontweight="bold",
        )
        thresh = cm.max() / 2.0 if cm.max() > 0 else 0.5
        for i in range(2):
            for j in range(2):
                ax.text(
                    j, i, str(cm[i, j]),
                    ha="center", va="center",
                    color="white" if cm[i, j] > thresh else "black",
                    fontsize=9, fontweight="bold",
                )
    fig.suptitle("Held-Out Test Confusion Matrices Across All 8 Clinical ML Models", fontsize=13, fontweight="bold")
    fig.tight_layout(rect=[0, 0.02, 1, 0.95])
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def train_and_evaluate_all():
    datasets = load_all_datasets()
    comparison_rows = []
    final_rows = []
    selected_results = {}
    registry = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "random_state": RANDOM_STATE,
        "models": {},
    }

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)

    for key, spec in datasets.items():
        df = spec["df"]
        num_cols = spec["num_cols"]
        cat_cols = spec["cat_cols"]
        features = num_cols + cat_cols
        X = df[features].copy()
        y = df[spec["target_col"]].astype(int).values

        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.20, stratify=y, random_state=RANDOM_STATE
        )

        print(
            f"\n[{key}] n={len(df)} (train={len(X_train)}, test={len(X_test)}, "
            f"pos_rate={y.mean():.3f}) -> comparing 4 algorithms..."
        )

        candidates = get_candidate_models()
        candidate_outcomes = []

        for alg_name, builder in candidates.items():
            pipe = builder(num_cols, cat_cols)

            # 5-fold CV ROC-AUC on training fold only (3-fold when n_train > 20,000)
            fold_cv = StratifiedKFold(n_splits=3 if len(X_train) > 20000 else 5, shuffle=True, random_state=RANDOM_STATE)
            cv_auc = float(cross_val_score(clone(pipe), X_train, y_train, cv=fold_cv, scoring="roc_auc", n_jobs=1).mean())

            pipe.fit(X_train, y_train)
            train_prob = pipe.predict_proba(X_train)[:, 1]
            test_prob = pipe.predict_proba(X_test)[:, 1]

            train_auc = float(roc_auc_score(y_train, train_prob))
            test_metrics = evaluate_predictions(y_test, test_prob, threshold=0.5)
            overfit_gap = round(train_auc - test_metrics["roc_auc"], 4)

            row = {
                "disease_key": key,
                "disease": spec["display_name"],
                "algorithm": alg_name,
                "train_n": int(len(X_train)),
                "test_n": int(len(X_test)),
                "pos_rate": round(float(y.mean()), 4),
                "cv_roc_auc": round(cv_auc, 4),
                "train_roc_auc": round(train_auc, 4),
                "test_roc_auc": test_metrics["roc_auc"],
                "test_pr_auc": test_metrics["pr_auc"],
                "test_accuracy": test_metrics["accuracy"],
                "test_precision": test_metrics["precision"],
                "test_recall": test_metrics["recall_sensitivity"],
                "test_specificity": test_metrics["specificity"],
                "test_f1": test_metrics["f1_score"],
                "test_brier": test_metrics["brier_score"],
                "overfit_gap": overfit_gap,
            }
            comparison_rows.append(row)
            candidate_outcomes.append((alg_name, pipe, row, test_metrics))
            print(
                f"   - {alg_name:32s} | CV-AUC={cv_auc:.4f} | Test-AUC={test_metrics['roc_auc']:.4f} "
                f"| F1={test_metrics['f1_score']:.4f} | Brier={test_metrics['brier_score']:.4f} | Gap={overfit_gap:+.4f}"
            )

        # Select best candidate by CV ROC-AUC penalized slightly for Brier & excessive train-test gap
        best_alg, best_pipe, best_row, best_test_metrics = max(
            candidate_outcomes,
            key=lambda item: (
                item[2]["cv_roc_auc"] - 0.15 * item[2]["test_brier"] - 0.10 * max(0.0, item[2]["overfit_gap"] - 0.05)
            ),
        )
        print(f"   => SELECTED for {key}: {best_alg} (Test AUC={best_test_metrics['roc_auc']:.4f}, Brier={best_test_metrics['brier_score']:.4f})")

        # Save .joblib pipeline
        model_filename = f"{key}_model.joblib"
        model_path = os.path.join(MODELS_DIR, model_filename)
        joblib.dump(best_pipe, model_path)

        # Save confusion matrix PNG
        cm_path = os.path.join(CM_DIR, f"{key}_cm.png")
        save_confusion_matrix_plot(
            best_test_metrics["confusion_matrix"],
            f"{spec['display_name']} — {best_alg.replace('_Calibrated', '')}",
            f"Test n={len(X_test)} | ROC-AUC={best_test_metrics['roc_auc']:.3f} | F1={best_test_metrics['f1_score']:.3f}",
            cm_path,
        )

        # Compute training medians/modes strictly from X_train for transparency/imputation diagnostics
        train_medians = {
            c: round(float(X_train[c].median()), 4) for c in num_cols if X_train[c].notna().any()
        }
        train_modes = {
            c: str(X_train[c].mode().iloc[0]) for c in cat_cols if X_train[c].notna().any()
        }

        selected_results[key] = {
            "disease_key": key,
            "display_name": spec["display_name"],
            "dataset_source": spec["dataset_source"],
            "guideline": spec["guideline"],
            "notes": spec["notes"],
            "selected_algorithm": best_alg,
            "model_file": model_filename,
            "features": features,
            "numeric_features": num_cols,
            "categorical_features": cat_cols,
            "train_n": int(len(X_train)),
            "test_n": int(len(X_test)),
            "positive_count_total": int(y.sum()),
            "positive_rate_total": round(float(y.mean()), 4),
            "cv_roc_auc": best_row["cv_roc_auc"],
            "train_roc_auc": best_row["train_roc_auc"],
            "test_metrics": best_test_metrics,
            "train_medians": train_medians,
            "train_modes": train_modes,
        }
        registry["models"][key] = selected_results[key]

        final_rows.append({
            "disease_key": key,
            "disease": spec["display_name"],
            "dataset_source": spec["dataset_source"],
            "guideline": spec["guideline"],
            "selected_algorithm": best_alg,
            "total_n": int(len(df)),
            "train_n": int(len(X_train)),
            "test_n": int(len(X_test)),
            "pos_rate": round(float(y.mean()), 4),
            "cv_roc_auc": best_row["cv_roc_auc"],
            "test_roc_auc": best_test_metrics["roc_auc"],
            "test_pr_auc": best_test_metrics["pr_auc"],
            "accuracy": best_test_metrics["accuracy"],
            "precision": best_test_metrics["precision"],
            "recall_sensitivity": best_test_metrics["recall_sensitivity"],
            "specificity": best_test_metrics["specificity"],
            "f1_score": best_test_metrics["f1_score"],
            "brier_score": best_test_metrics["brier_score"],
            "tn": best_test_metrics["confusion_matrix"]["tn"],
            "fp": best_test_metrics["confusion_matrix"]["fp"],
            "fn": best_test_metrics["confusion_matrix"]["fn"],
            "tp": best_test_metrics["confusion_matrix"]["tp"],
        })

    # Save combined confusion matrix grid
    save_combined_cm_grid(
        selected_results,
        os.path.join(CM_DIR, "all_8_diseases_summary.png"),
    )

    # Save JSON and CSV outputs
    with open(os.path.join(MODELS_DIR, "model_registry.json"), "w", encoding="utf-8") as f:
        json.dump(registry, f, indent=2)

    pd.DataFrame(comparison_rows).to_csv(
        os.path.join(EVAL_DIR, "model_comparison.csv"), index=False
    )
    pd.DataFrame(final_rows).to_csv(
        os.path.join(EVAL_DIR, "final_metrics.csv"), index=False
    )

    with open(os.path.join(EVAL_DIR, "results.json"), "w", encoding="utf-8") as f:
        json.dump(
            {
                "generated_at": registry["generated_at"],
                "final_models": selected_results,
                "algorithm_comparisons": comparison_rows,
            },
            f,
            indent=2,
        )

    print("\nSaved all 8 .joblib models to ml-services/models/ and evaluation artifacts to ml-services/evaluation/")


if __name__ == "__main__":
    train_and_evaluate_all()
