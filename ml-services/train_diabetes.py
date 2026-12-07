import os
import pandas as pd
import joblib

from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.compose import ColumnTransformer
from sklearn.pipeline import Pipeline
from sklearn.linear_model import LogisticRegression
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    roc_auc_score,
    brier_score_loss,
    confusion_matrix,
    classification_report,
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.join(BASE_DIR, "data", "diabetes_prediction_dataset.csv")
MODEL_OUTPUT_PATH = os.path.join(BASE_DIR, "diabetes_model.joblib")

df = pd.read_csv(DATA_PATH)
df = df.drop_duplicates().reset_index(drop=True)
df = df[df["gender"].isin(["Female", "Male"])].reset_index(drop=True)

TARGET = "diabetes"
CATEGORICAL_FEATURES = ["gender", "smoking_history"]
NUMERIC_FEATURES = [
    "age",
    "hypertension",
    "heart_disease",
    "bmi",
    "HbA1c_level",
    "blood_glucose_level",
]
ALL_FEATURES = CATEGORICAL_FEATURES + NUMERIC_FEATURES

X = df[ALL_FEATURES]
y = df[TARGET]

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.20, random_state=42, stratify=y
)

preprocessor = ColumnTransformer(
    transformers=[
        ("num", StandardScaler(), NUMERIC_FEATURES),
        ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL_FEATURES),
    ]
)

# Natural-prior Logistic Regression with sigmoid calibration avoids prior-probability
# inflation on normal/older adults caused by uncalibrated class_weight="balanced".
base_pipeline = Pipeline(
    steps=[
        ("preprocessor", preprocessor),
        ("classifier", LogisticRegression(max_iter=1000, random_state=42, solver="lbfgs")),
    ]
)

model = CalibratedClassifierCV(base_pipeline, method="sigmoid", cv=5)
model.fit(X_train, y_train)

y_pred = model.predict(X_test)
y_prob = model.predict_proba(X_test)[:, 1]

print("\n================================")
print("DIABETES MODEL PERFORMANCE")
print("================================")
print(f"Accuracy    : {accuracy_score(y_test, y_pred):.4f}")
print(f"Precision   : {precision_score(y_test, y_pred, zero_division=0):.4f}")
print(f"Recall      : {recall_score(y_test, y_pred, zero_division=0):.4f}")
print(f"F1 Score    : {f1_score(y_test, y_pred, zero_division=0):.4f}")
print(f"ROC-AUC     : {roc_auc_score(y_test, y_prob):.4f}")
print(f"Brier Score : {brier_score_loss(y_test, y_prob):.4f}")
print("\nConfusion Matrix:\n", confusion_matrix(y_test, y_pred))
print("\nClassification Report:\n", classification_report(
    y_test, y_pred, target_names=["Non-Diabetic (0)", "Diabetic (1)"], zero_division=0
))

joblib.dump(model, MODEL_OUTPUT_PATH)
print(f"Saved calibrated Diabetes model to: {MODEL_OUTPUT_PATH}")
