import { Router } from "express";
import {
  getMyProfile,
  getPatientProfileById,
  listDoctorPatients,
  savePatientProfile,
} from "../controllers/profileController.js";
import { requireAuth, requirePatientAccess, requireRoles } from "../middleware/auth.js";

const router = Router();

router.get("/patient-profile", requireAuth, getMyProfile);
router.put("/patient-profile", requireAuth, savePatientProfile);
router.post("/patient-profile/onboarding", requireAuth, savePatientProfile);
router.get(
  "/patient-profile/:patientId",
  requireAuth,
  requirePatientAccess("params", "patientId"),
  getPatientProfileById
);
router.get("/doctor/patients", requireAuth, requireRoles(["doctor", "admin"]), listDoctorPatients);

export default router;
