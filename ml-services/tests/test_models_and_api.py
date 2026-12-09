"""
Automated Unit & Integration Tests for the 8-Disease Hybrid ML + Guideline Service.

Run via:
    python3 -m unittest ml-services/tests/test_models_and_api.py -v
"""

import json
import os
import sys
import unittest

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

import app as ml_app  # noqa: E402


EXPECTED_MODELS = {
    "heart_disease",
    "hypertension",
    "diabetes",
    "ckd",
    "obesity",
    "copd",
    "asthma",
    "thyroid",
}


class TestAllEightModelsAndHybridApi(unittest.TestCase):
    def test_all_8_joblib_models_loaded_and_healthy(self):
        health = ml_app.health_payload()
        self.assertEqual(health["status"], "ML service is running")
        for key in EXPECTED_MODELS:
            self.assertTrue(
                health["modelsLoaded"].get(key),
                f"Expected trained pipeline for {key} to be loaded",
            )
            self.assertIn(key, ml_app.LOADED_PIPELINES)
            meta = ml_app.MODEL_REGISTRY["models"][key]
            self.assertGreater(meta["test_metrics"]["roc_auc"], 0.80)

    def test_heart_disease_normal_and_high_and_validation(self):
        normal_res = ml_app.predict_heart_disease_payload({
            "age": 38, "sex": 0, "cp": 1, "trestbps": 115, "chol": 175,
            "fbs": 0, "restecg": 0, "thalach": 172, "exang": 0,
            "oldpeak": 0.0, "slope": 1, "ca": 0, "thal": 3,
        })
        self.assertEqual(normal_res["risk"], "Low")
        self.assertIn("AHA/ACC", normal_res["model"])

        high_res = ml_app.predict_heart_disease_payload({
            "age": 66, "sex": 1, "cp": 4, "trestbps": 168, "chol": 295,
            "fbs": 1, "restecg": 2, "thalach": 108, "exang": 1,
            "oldpeak": 3.2, "slope": 3, "ca": 3, "thal": 7,
        })
        self.assertEqual(high_res["risk"], "High")

        with self.assertRaises(ml_app.ValidationError):
            ml_app.predict_heart_disease_payload({"age": 50, "trestbps": ""})

    def test_hypertension_normal_conflict_guard_and_crisis(self):
        normal_res = ml_app.predict_hypertension_payload({
            "male": 0, "age": 34, "currentSmoker": 0, "cigsPerDay": 0,
            "BPMeds": 0, "diabetes": 0, "totChol": 178,
            "sysBP": 116, "diaBP": 74, "BMI": 22.1, "heartRate": 68, "glucose": 88,
        })
        self.assertEqual(normal_res["risk"], "Low")

        # High BP crisis overrides any ML score
        crisis_res = ml_app.predict_hypertension_payload({
            "male": 1, "age": 48, "currentSmoker": 0, "cigsPerDay": 0,
            "BPMeds": 0, "diabetes": 0, "totChol": 195,
            "sysBP": 185, "diaBP": 118, "BMI": 24.0, "heartRate": 74, "glucose": 92,
        })
        self.assertEqual(crisis_res["risk"], "High")

        # Elderly patient with strictly normal 114/72 BP cannot be false-alarmed High acute risk
        older_normotensive = ml_app.predict_hypertension_payload({
            "male": 1, "age": 68, "currentSmoker": 0, "cigsPerDay": 0,
            "BPMeds": 0, "diabetes": 0, "totChol": 185,
            "sysBP": 114, "diaBP": 72, "BMI": 23.8, "heartRate": 70, "glucose": 92,
        })
        self.assertIn(older_normotensive["risk"], ("Low", "Moderate"))

    def test_diabetes_normal_and_high_and_invalid_empty(self):
        normal_res = ml_app.predict_diabetes_payload({
            "gender": "Female", "age": 32, "hypertension": 0, "heart_disease": 0,
            "smoking_history": "never", "bmi": 22.4, "HbA1c_level": 5.1, "blood_glucose_level": 92,
        })
        self.assertEqual(normal_res["risk"], "Low")

        high_res = ml_app.predict_diabetes_payload({
            "gender": "Male", "age": 61, "hypertension": 1, "heart_disease": 0,
            "smoking_history": "former", "bmi": 32.8, "HbA1c_level": 8.4, "blood_glucose_level": 235,
        })
        self.assertEqual(high_res["risk"], "High")

        with self.assertRaises(ml_app.ValidationError):
            ml_app.predict_diabetes_payload({"gender": "Female", "age": 32, "HbA1c_level": ""})

    def test_ckd_kdigo_hybrid_and_incomplete(self):
        normal_res = ml_app.evaluate_ckd_payload({
            "creatinine": 0.9, "egfr": 98, "systolic": 118, "diastolic": 76,
            "age": 35, "male": 1,
        })
        self.assertEqual(normal_res["risk"], "Low")
        self.assertIsNotNone(normal_res["ml_probability"])
        self.assertIn("KDIGO G1", normal_res["guideline_stage"])

        # Strict normal renal guard when elderly patient has normal labs
        older_normal = ml_app.evaluate_ckd_payload({
            "creatinine": 0.95, "egfr": 88, "systolic": 118, "diastolic": 74,
            "age": 72, "male": 1,
        })
        self.assertIn(older_normal["risk"], ("Low", "Moderate"))

        high_res = ml_app.evaluate_ckd_payload({
            "creatinine": 3.4, "egfr": 21, "systolic": 158, "diastolic": 94,
            "age": 65, "male": 1, "diab": 1,
        })
        self.assertEqual(high_res["risk"], "High")

        incomplete_res = ml_app.evaluate_ckd_payload({"systolic": 120})
        self.assertEqual(incomplete_res["risk"], "Incomplete")

    def test_obesity_who_and_lifestyle_hybrid_and_overweight_guard(self):
        healthy_res = ml_app.evaluate_obesity_payload({
            "weight": 68, "height": 175,
            "family_history_with_overweight": "no", "FAVC": "no", "FCVC": 3, "FAF": 3, "CH2O": 2.5,
        })
        self.assertEqual(healthy_res["risk"], "Low")
        self.assertIsNotNone(healthy_res["ml_probability"])

        # Overweight BMI 28.5 with sedentary habits must NOT emit false acute High alarm
        overweight_guard = ml_app.evaluate_obesity_payload({
            "bmi": 28.5,
            "family_history_with_overweight": "yes", "FAVC": "yes", "FCVC": 1, "FAF": 0,
            "MTRANS": "Automobile",
        })
        self.assertIn(overweight_guard["risk"], ("Low", "Moderate"))

        severe_res = ml_app.evaluate_obesity_payload({"weight": 118, "height": 170})
        self.assertEqual(severe_res["risk"], "High")

    def test_copd_telemetry_and_spirometry_hybrid(self):
        telemetry_low = ml_app.evaluate_copd_payload({
            "spo2": 97, "respiratoryRate": 16, "heartRate": 72,
        })
        self.assertEqual(telemetry_low["risk"], "Low")
        self.assertEqual(telemetry_low["assessment_mode"], "guideline_triage_only")

        spirometry_high = ml_app.evaluate_copd_payload({
            "spo2": 88, "respiratoryRate": 26, "heartRate": 108,
            "fev1_l": 1.05, "fvc_l": 2.4, "wheezing": 1, "cough": 1, "ever_smoked": 1, "age": 66,
        })
        self.assertEqual(spirometry_high["risk"], "High")
        self.assertIsNotNone(spirometry_high["ml_probability"])

        incomplete_res = ml_app.evaluate_copd_payload({"heartRate": 72})
        self.assertEqual(incomplete_res["risk"], "Incomplete")

    def test_asthma_gina_and_ml_hybrid(self):
        green_res = ml_app.evaluate_asthma_payload({
            "spo2": 98, "respiratoryRate": 16, "peakFlow": 480, "wheezing": 0, "cough": 0,
        })
        self.assertEqual(green_res["risk"], "Low")
        self.assertIsNotNone(green_res["ml_probability"])

        red_res = ml_app.evaluate_asthma_payload({
            "spo2": 89, "respiratoryRate": 28, "peakFlow": 210, "wheezing": 1, "night_cough": 1,
        })
        self.assertEqual(red_res["risk"], "High")

    def test_thyroid_ata_and_ml_hybrid(self):
        euthyroid_res = ml_app.evaluate_thyroid_payload({
            "tsh": 2.1, "t3": 115, "t4": 8.1, "age": 36, "male": 0,
        })
        self.assertEqual(euthyroid_res["risk"], "Low")
        self.assertIsNotNone(euthyroid_res["ml_probability"])

        overt_hypo_res = ml_app.evaluate_thyroid_payload({
            "tsh": 24.5, "t3": 62, "t4": 3.1, "age": 48, "male": 0,
        })
        self.assertEqual(overt_hypo_res["risk"], "High")

        incomplete_res = ml_app.evaluate_thyroid_payload({"age": 40})
        self.assertEqual(incomplete_res["risk"], "Incomplete")

    def test_unified_evaluate_endpoint_and_bad_json_dispatch(self):
        status, body = ml_app.dispatch_post("/evaluate", {
            "condition": "obesity",
            "readings": {"weight": 72, "height": 175},
            "demographics": {"age": 31, "biological_sex": "Male"},
            "mlProfile": {"family_history_with_overweight": "no", "FAF": 3, "FAVC": "no"},
        })
        self.assertEqual(status, 200)
        self.assertEqual(body["risk"], "Low")
        self.assertIsNotNone(body["ml_probability"])

        status_400, _ = ml_app.dispatch_post("/predict/diabetes", {"gender": "Female", "age": ""})
        self.assertEqual(status_400, 400)


if __name__ == "__main__":
    unittest.main()
