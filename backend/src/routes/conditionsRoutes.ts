import { Router } from "express";
import {
  getPatientConditions,
  upsertPatientCondition,
} from "../controllers/conditionsController.js";

const router = Router();

router.get("/patient-conditions/:patientId", getPatientConditions);
router.post("/patient-conditions", upsertPatientCondition);

export default router;
