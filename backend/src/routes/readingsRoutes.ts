import { Router } from "express";
import {
  createReading,
  getDoctorReadings,
  getPatientReadings,
} from "../controllers/readingsController.js";

const router = Router();

router.post("/health-readings", createReading);
router.get("/health-readings/:patientId", getPatientReadings);
router.get("/doctor/health-readings", getDoctorReadings);

export default router;
