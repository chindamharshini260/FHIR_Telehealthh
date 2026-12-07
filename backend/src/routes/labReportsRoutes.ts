import { Router } from "express";
import {
  createLabReport,
  downloadLabReportFile,
  getLabReports,
  updateLabReport,
  uploadLabReportFile,
} from "../controllers/labReportsController.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";

const router = Router();

router.get("/lab-reports", requireAuth, getLabReports);
router.post("/lab-reports", requireAuth, requireRoles(["doctor", "admin"]), createLabReport);
router.patch(
  "/lab-reports/:reportId",
  requireAuth,
  requireRoles(["doctor", "admin"]),
  updateLabReport
);
router.post(
  "/lab-reports/:reportId/upload",
  requireAuth,
  requireRoles(["doctor", "admin"]),
  uploadLabReportFile
);
router.get("/lab-reports/:reportId/file", requireAuth, downloadLabReportFile);

export default router;
