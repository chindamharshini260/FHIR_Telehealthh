import { Router } from "express";
import { createObservation, getObservations } from "../controllers/fhirController.js";

const router = Router();

router.post("/observations", createObservation);
router.get("/fhir-observations", getObservations);

export default router;
