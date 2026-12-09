import { Router } from "express";
import {
  asthmaPrediction,
  ckdPrediction,
  copdPrediction,
  diabetesPrediction,
  evaluateRiskEndpoint,
  getMlModelsMetadata,
  getMlPredictionHistory,
  heartDiseasePrediction,
  hypertensionPrediction,
  obesityPrediction,
  thyroidPrediction,
} from "../controllers/mlController.js";
import { requireAuth, requirePatientAccess } from "../middleware/auth.js";

const router = Router();

router.get("/ml/models", requireAuth, getMlModelsMetadata);
router.post("/ml/heart-disease", requireAuth, requirePatientAccess("body", "patientId"), heartDiseasePrediction);
router.post("/ml/hypertension", requireAuth, requirePatientAccess("body", "patientId"), hypertensionPrediction);
router.post("/ml/diabetes", requireAuth, requirePatientAccess("body", "patientId"), diabetesPrediction);
router.post("/ml/copd", requireAuth, requirePatientAccess("body", "patientId"), copdPrediction);
router.post("/ml/asthma", requireAuth, requirePatientAccess("body", "patientId"), asthmaPrediction);
router.post("/ml/ckd", requireAuth, requirePatientAccess("body", "patientId"), ckdPrediction);
router.post("/ml/obesity", requireAuth, requirePatientAccess("body", "patientId"), obesityPrediction);
router.post("/ml/thyroid", requireAuth, requirePatientAccess("body", "patientId"), thyroidPrediction);
router.post("/risk/evaluate", requireAuth, requirePatientAccess("body", "patientId"), evaluateRiskEndpoint);

router.get(
  "/ml/history/:patientId",
  requireAuth,
  requirePatientAccess("params", "patientId"),
  getMlPredictionHistory
);

export default router;
