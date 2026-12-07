import { Router } from "express";
import {
  createLabReport,
  getLabReports,
  updateLabReport,
} from "../controllers/labReportsController.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";

const router = Router();

router.get("/lab-reports", requireAuth, getLabReports);
router.post("/lab-reports", requireAuth, requireRoles(["doctor", "admin"]), createLabReport);
router.patch(
  "/lab-reports/:reportId",
  requireAuth,
  requireRoles(["lab_technician", "doctor", "admin"]),
  updateLabReport
);

export default router;
