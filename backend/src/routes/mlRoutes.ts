import { Router } from "express";
import {
  diabetesPrediction,
  heartDiseasePrediction,
  hypertensionPrediction,
} from "../controllers/mlController.js";

const router = Router();

router.post("/ml/heart-disease", heartDiseasePrediction);
router.post("/ml/hypertension", hypertensionPrediction);
router.post("/ml/diabetes", diabetesPrediction);

export default router;
