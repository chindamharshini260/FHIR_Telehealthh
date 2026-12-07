import { Router } from "express";
import { createObservation, getObservations } from "../controllers/fhirController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.post("/observations", requireAuth, createObservation);
router.get("/fhir-observations", requireAuth, getObservations);

export default router;
