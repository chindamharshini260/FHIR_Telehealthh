import { Router } from "express";
import {
  diabetesPrediction,
  getMlPredictionHistory,
  heartDiseasePrediction,
  hypertensionPrediction,
} from "../controllers/mlController.js";
import { requireAuth, requirePatientAccess } from "../middleware/auth.js";

const router = Router();

router.post("/ml/heart-disease", requireAuth, heartDiseasePrediction);
router.post("/ml/hypertension", requireAuth, hypertensionPrediction);
router.post("/ml/diabetes", requireAuth, diabetesPrediction);
router.get(
  "/ml/history/:patientId",
  requireAuth,
  requirePatientAccess("params", "patientId"),
  getMlPredictionHistory
);

export default router;
