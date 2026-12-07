"""
Zero-dependency calibrated model trainer reading directly from the real datasets in ml-services/data/.
Produces ml-services/calibrated_models.json with standardized feature parameters,
natural-prior calibrated Logistic Regression weights, and held-out test metrics.
"""
import csv
import json
import math
import os
import random

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
OUTPUT_PATH = os.path.join(BASE_DIR, "calibrated_models.json")


def standardize_fit(rows):
    d = len(rows[0])
    n = len(rows)
    means = [sum(r[j] for r in rows) / n for j in range(d)]
    stds = []
    for j in range(d):
        var = sum((r[j] - means[j]) ** 2 for r in rows) / n
        stds.append(math.sqrt(var) or 1.0)
    return means, stds


def standardize_apply(rows, means, stds):
    return [[(r[j] - means[j]) / stds[j] for j in range(len(means))] for r in rows]


def train_logreg(X, y, lr=0.25, epochs=400, l2=1.0):
    n = len(X)
    d = len(X[0])
    w = [0.0] * d
    b = 0.0
    for _ in range(epochs):
        dw = [0.0] * d
        db = 0.0
        for row, yi in zip(X, y):
            z = max(-30.0, min(30.0, b + sum(wj * xj for wj, xj in zip(w, row))))
            p = 1.0 / (1.0 + math.exp(-z))
            err = p - yi
            db += err
            for j in range(d):
                dw[j] += err * row[j]
        step = lr / n
        b -= step * db
        for j in range(d):
            w[j] -= step * (dw[j] + l2 * w[j])
    return w, b


def predict_probs(X, w, b):
    probs = []
    for row in X:
        z = max(-30.0, min(30.0, b + sum(wj * xj for wj, xj in zip(w, row))))
        probs.append(1.0 / (1.0 + math.exp(-z)))
    return probs


def evaluate_metrics(y_true, probs, thresh=0.5):
    tp = fp = tn = fn = 0
    brier = 0.0
    for yt, p in zip(y_true, probs):
        brier += (p - yt) ** 2
        yp = 1 if p >= thresh else 0
        if yt == 1 and yp == 1:
            tp += 1
        elif yt == 0 and yp == 1:
            fp += 1
        elif yt == 0 and yp == 0:
            tn += 1
        else:
            fn += 1
    n = len(y_true)
    acc = (tp + tn) / n
    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
    paired = sorted(zip(probs, y_true), key=lambda item: item[0])
    pos_ranks = sum(i + 1 for i, (_, yt) in enumerate(paired) if yt == 1)
    n1 = sum(y_true)
    n0 = n - n1
    auc = (pos_ranks - n1 * (n1 + 1) / 2.0) / (n1 * n0) if (n1 and n0) else 0.0
    return {
        "samples": n,
        "positive_rate": round(n1 / n, 4),
        "accuracy": round(acc, 4),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "roc_auc": round(auc, 4),
        "brier_score": round(brier / n, 4),
        "confusion_matrix": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
    }


def stratified_split(y, test_ratio=0.2, seed=42):
    rng = random.Random(seed)
    pos_idx = [i for i, v in enumerate(y) if v == 1]
    neg_idx = [i for i, v in enumerate(y) if v == 0]
    rng.shuffle(pos_idx)
    rng.shuffle(neg_idx)
    n_pos_te = max(1, int(len(pos_idx) * test_ratio))
    n_neg_te = max(1, int(len(neg_idx) * test_ratio))
    test_idx = pos_idx[:n_pos_te] + neg_idx[:n_neg_te]
    train_idx = pos_idx[n_pos_te:] + neg_idx[n_neg_te:]
    rng.shuffle(train_idx)
    rng.shuffle(test_idx)
    return train_idx, test_idx


def train_heart_disease():
    features = [
        "age", "sex", "cp", "trestbps", "chol", "fbs", "restecg",
        "thalach", "exang", "oldpeak", "slope", "ca", "thal",
    ]
    raw_rows = []
    with open(os.path.join(DATA_DIR, "processed.cleveland.data"), "r", encoding="utf-8") as f:
        for row in csv.reader(f):
            if len(row) == 14:
                raw_rows.append(row)

    cols = list(zip(*raw_rows))
    medians = []
    for j in range(13):
        vals = sorted(float(v) for v in cols[j] if v != "?")
        medians.append(vals[len(vals) // 2])

    X, y = [], []
    for row in raw_rows:
        X.append([medians[j] if row[j] == "?" else float(row[j]) for j in range(13)])
        y.append(1 if float(row[13]) > 0 else 0)

    train_idx, test_idx = stratified_split(y)
    X_tr = [X[i] for i in train_idx]
    y_tr = [y[i] for i in train_idx]
    X_te = [X[i] for i in test_idx]
    y_te = [y[i] for i in test_idx]

    means, stds = standardize_fit(X_tr)
    w, b = train_logreg(standardize_apply(X_tr, means, stds), y_tr, lr=0.2, epochs=700, l2=1.0)
    probs = predict_probs(standardize_apply(X_te, means, stds), w, b)
    metrics = evaluate_metrics(y_te, probs)
    return {
        "dataset": "processed.cleveland.data",
        "features": features,
        "means": dict(zip(features, means)),
        "stds": dict(zip(features, stds)),
        "medians": dict(zip(features, medians)),
        "weights": w,
        "bias": b,
        "metrics": metrics,
    }


def train_hypertension():
    features = [
        "male", "age", "currentSmoker", "cigsPerDay", "BPMeds", "diabetes",
        "totChol", "sysBP", "diaBP", "BMI", "heartRate", "glucose",
    ]
    with open(os.path.join(DATA_DIR, "hypertension.csv"), "r", encoding="utf-8") as f:
        raw_rows = list(csv.DictReader(f))

    medians = {}
    for k in features:
        vals = sorted(float(r[k]) for r in raw_rows if r[k] not in ("", "NA", None))
        medians[k] = vals[len(vals) // 2]

    X, y = [], []
    for r in raw_rows:
        X.append([medians[k] if r[k] in ("", "NA", None) else float(r[k]) for k in features])
        y.append(int(r["Risk"]))

    train_idx, test_idx = stratified_split(y)
    X_tr = [X[i] for i in train_idx]
    y_tr = [y[i] for i in train_idx]
    X_te = [X[i] for i in test_idx]
    y_te = [y[i] for i in test_idx]

    means, stds = standardize_fit(X_tr)
    w, b = train_logreg(standardize_apply(X_tr, means, stds), y_tr, lr=0.25, epochs=600, l2=1.0)
    probs = predict_probs(standardize_apply(X_te, means, stds), w, b)
    metrics = evaluate_metrics(y_te, probs)
    return {
        "dataset": "hypertension.csv",
        "features": features,
        "means": dict(zip(features, means)),
        "stds": dict(zip(features, stds)),
        "medians": medians,
        "weights": w,
        "bias": b,
        "metrics": metrics,
    }


def train_diabetes():
    num_keys = ["age", "hypertension", "heart_disease", "bmi", "HbA1c_level", "blood_glucose_level"]
    gender_cats = ["Female", "Male"]
    smoking_cats = ["No Info", "current", "ever", "former", "never", "not current"]

    seen = set()
    rows = []
    with open(os.path.join(DATA_DIR, "diabetes_prediction_dataset.csv"), "r", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["gender"] not in ("Female", "Male"):
                continue
            key = (
                r["gender"], r["age"], r["hypertension"], r["heart_disease"],
                r["smoking_history"], r["bmi"], r["HbA1c_level"], r["blood_glucose_level"], r["diabetes"],
            )
            if key in seen:
                continue
            seen.add(key)
            rows.append(r)

    y = [int(r["diabetes"]) for r in rows]
    train_idx, test_idx = stratified_split(y)

    X_tr_num = [[float(rows[i][k]) for k in num_keys] for i in train_idx]
    means, stds = standardize_fit(X_tr_num)

    def encode(row):
        vec = [(float(row[k]) - means[j]) / stds[j] for j, k in enumerate(num_keys)]
        vec.extend(1.0 if row["gender"] == g else 0.0 for g in gender_cats)
        vec.extend(1.0 if row["smoking_history"] == s else 0.0 for s in smoking_cats)
        return vec

    X_tr = [encode(rows[i]) for i in train_idx]
    y_tr = [y[i] for i in train_idx]
    X_te = [encode(rows[i]) for i in test_idx]
    y_te = [y[i] for i in test_idx]

    w, b = train_logreg(X_tr, y_tr, lr=0.4, epochs=300, l2=1.0)
    probs = predict_probs(X_te, w, b)
    metrics = evaluate_metrics(y_te, probs)
    return {
        "dataset": "diabetes_prediction_dataset.csv",
        "numKeys": num_keys,
        "genderCats": gender_cats,
        "smokingCats": smoking_cats,
        "means": dict(zip(num_keys, means)),
        "stds": dict(zip(num_keys, stds)),
        "weights": w,
        "bias": b,
        "metrics": metrics,
    }


def main():
    print("Training calibrated models from real CSV datasets...")
    heart = train_heart_disease()
    print("Heart Disease:", json.dumps(heart["metrics"]))
    hyp = train_hypertension()
    print("Hypertension:", json.dumps(hyp["metrics"]))
    diab = train_diabetes()
    print("Diabetes:", json.dumps(diab["metrics"]))

    bundle = {
        "heart_disease": heart,
        "hypertension": hyp,
        "diabetes": diab,
    }
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(bundle, f, indent=2)
    print(f"Saved calibrated models to {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
