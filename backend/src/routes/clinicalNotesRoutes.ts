import { Router } from "express";
import {
  createClinicalNote,
  getClinicalNotes,
} from "../controllers/clinicalNotesController.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";

const router = Router();

router.get("/clinical-notes", requireAuth, getClinicalNotes);
router.post("/clinical-notes", requireAuth, requireRoles(["doctor", "admin"]), createClinicalNote);

export default router;
