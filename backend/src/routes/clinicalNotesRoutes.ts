import { Router } from "express";
import {
  createClinicalNote,
  getClinicalNotes,
} from "../controllers/clinicalNotesController.js";

const router = Router();

router.get("/clinical-notes", getClinicalNotes);
router.post("/clinical-notes", createClinicalNote);

export default router;
