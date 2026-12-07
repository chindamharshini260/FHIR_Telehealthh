import { Router } from "express";
import {
  deletePatientCondition,
  getPatientConditions,
  upsertPatientCondition,
  verifyPatientCondition,
} from "../controllers/conditionsController.js";
import { requireAuth, requirePatientAccess, requireRoles } from "../middleware/auth.js";

const router = Router();

router.get(
  "/patient-conditions/:patientId",
  requireAuth,
  requirePatientAccess("params", "patientId"),
  getPatientConditions
);
router.post(
  "/patient-conditions",
  requireAuth,
  requirePatientAccess("body", "patientId"),
  upsertPatientCondition
);
router.delete(
  "/patient-conditions/:condition",
  requireAuth,
  deletePatientCondition
);
router.patch(
  "/patient-conditions/:conditionId/verify",
  requireAuth,
  requireRoles(["doctor", "admin"]),
  verifyPatientCondition
);

export default router;
