"""
Export held-out test labels and predicted probabilities for all 8 FHIR Telehealth
disease prediction models into a single CSV (`ml-services/evaluation/roc_curve_data.csv`)
with columns: disease, y_true, y_score.

- Reuses the exact data loading, deduplication, target definitions, and stratified
  80/20 held-out test split (random_state=42) from `train_all_models.py`.
- Loads existing trained pipelines from `ml-services/models/{disease_key}_model.joblib`
  whenever present; only fits the selected pipeline from `final_metrics.csv` if a
  serialized `.joblib` file is missing (e.g., because `ml-services/models/` is gitignored).
- Does NOT modify `final_metrics.csv`, `model_comparison.csv`, `results.json`, or
  `confusion_matrices/`.
- Verifies that every exported disease's test count, ROC-AUC, PR-AUC, accuracy,
  precision, recall, specificity, F1, Brier score, and confusion matrix match
  `ml-services/evaluation/final_metrics.csv`.
"""

import csv
import json
import os
import sys

import joblib
import numpy as np
from sklearn.model_selection import train_test_split

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from train_all_models import (  # noqa: E402
    EVAL_DIR,
    MODELS_DIR,
    RANDOM_STATE,
    evaluate_predictions,
    get_candidate_models,
    load_all_datasets,
)


def main():
    final_metrics_path = os.path.join(EVAL_DIR, "final_metrics.csv")
    results_json_path = os.path.join(EVAL_DIR, "results.json")
    out_csv_path = os.path.join(EVAL_DIR, "roc_curve_data.csv")

    with open(final_metrics_path, newline="", encoding="utf-8") as f:
        saved_metrics = {row["disease_key"]: row for row in csv.DictReader(f)}

    datasets = load_all_datasets()
    candidates = get_candidate_models()

    os.makedirs(MODELS_DIR, exist_ok=True)

    rows_written = 0
    retrained_keys = []
    loaded_keys = []
    mismatches = []

    with open(out_csv_path, "w", newline="", encoding="utf-8") as out_f:
        writer = csv.writer(out_f)
        writer.writerow(["disease", "y_true", "y_score"])

        for key, spec in datasets.items():
            saved = saved_metrics[key]
            selected_alg = saved["selected_algorithm"]
            display_name = saved["disease"]

            df = spec["df"]
            num_cols = spec["num_cols"]
            cat_cols = spec["cat_cols"]
            features = num_cols + cat_cols
            X = df[features].copy()
            y = df[spec["target_col"]].astype(int).values

            X_train, X_test, y_train, y_test = train_test_split(
                X, y, test_size=0.20, stratify=y, random_state=RANDOM_STATE
            )

            model_path = os.path.join(MODELS_DIR, f"{key}_model.joblib")
            if os.path.exists(model_path):
                pipe = joblib.load(model_path)
                loaded_keys.append(key)
                source_tag = "loaded"
            else:
                pipe = candidates[selected_alg](num_cols, cat_cols)
                pipe.fit(X_train, y_train)
                joblib.dump(pipe, model_path)
                retrained_keys.append(key)
                source_tag = "retrained"

            y_score = pipe.predict_proba(X_test)[:, 1]
            if not np.all(np.isfinite(y_score)):
                raise ValueError(f"Non-finite predicted probabilities for {key}")

            metrics = evaluate_predictions(y_test, y_score, threshold=0.5)
            checks = {
                "test_n": (len(y_test), int(saved["test_n"])),
                "test_roc_auc": (metrics["roc_auc"], float(saved["test_roc_auc"])),
                "test_pr_auc": (metrics["pr_auc"], float(saved["test_pr_auc"])),
                "accuracy": (metrics["accuracy"], float(saved["accuracy"])),
                "precision": (metrics["precision"], float(saved["precision"])),
                "recall_sensitivity": (metrics["recall_sensitivity"], float(saved["recall_sensitivity"])),
                "specificity": (metrics["specificity"], float(saved["specificity"])),
                "f1_score": (metrics["f1_score"], float(saved["f1_score"])),
                "brier_score": (metrics["brier_score"], float(saved["brier_score"])),
                "tn": (metrics["confusion_matrix"]["tn"], int(saved["tn"])),
                "fp": (metrics["confusion_matrix"]["fp"], int(saved["fp"])),
                "fn": (metrics["confusion_matrix"]["fn"], int(saved["fn"])),
                "tp": (metrics["confusion_matrix"]["tp"], int(saved["tp"])),
            }
            diff = {k: v for k, v in checks.items() if v[0] != v[1]}
            if diff:
                mismatches.append((key, diff))

            for yt, ys in zip(y_test, y_score):
                writer.writerow([display_name, int(yt), repr(float(ys))])
                rows_written += 1

            status = "EXACT MATCH" if not diff else f"DIFF: {diff}"
            print(
                f"[{key:13s}] ({source_tag:9s}) {selected_alg:31s} | "
                f"n={len(y_test):5d} | pos={int(y_test.sum()):4d} | "
                f"ROC-AUC={metrics['roc_auc']:.4f} | {status}"
            )

    # Restore model_registry.json from results.json if missing so app.py can load the models too
    registry_path = os.path.join(MODELS_DIR, "model_registry.json")
    if not os.path.exists(registry_path) and os.path.exists(results_json_path):
        with open(results_json_path, encoding="utf-8") as rf:
            results_data = json.load(rf)
        registry = {
            "generated_at": results_data.get("generated_at"),
            "random_state": RANDOM_STATE,
            "models": results_data.get("final_models", {}),
        }
        with open(registry_path, "w", encoding="utf-8") as wf:
            json.dump(registry, wf, indent=2)

    print(f"\nExported {rows_written} rows across {len(datasets)} diseases to {out_csv_path}")
    print(f"Loaded: {len(loaded_keys)}, Refit (missing .joblib): {len(retrained_keys)}")
    if mismatches:
        print("MISMATCHES FOUND:", mismatches)
        sys.exit(1)
    print("All metrics match ml-services/evaluation/final_metrics.csv identically.")


if __name__ == "__main__":
    main()
