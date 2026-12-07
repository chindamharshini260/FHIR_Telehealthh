import { Router } from "express";
import {
  createReading,
  getDoctorReadings,
  getPatientReadings,
} from "../controllers/readingsController.js";
import { requireAuth, requirePatientAccess, requireRoles } from "../middleware/auth.js";

const router = Router();

router.post(
  "/health-readings",
  requireAuth,
  requirePatientAccess("body", "patientId"),
  createReading
);
router.get(
  "/health-readings/:patientId",
  requireAuth,
  requirePatientAccess("params", "patientId"),
  getPatientReadings
);
router.get(
  "/doctor/health-readings",
  requireAuth,
  requireRoles(["doctor", "admin"]),
  getDoctorReadings
);

export default router;
