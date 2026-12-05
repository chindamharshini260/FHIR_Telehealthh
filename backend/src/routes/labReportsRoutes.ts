import { Router } from "express";
import {
  createLabReport,
  getLabReports,
  updateLabReport,
} from "../controllers/labReportsController.js";

const router = Router();

router.get("/lab-reports", getLabReports);
router.post("/lab-reports", createLabReport);
router.patch("/lab-reports/:reportId", updateLabReport);

export default router;
