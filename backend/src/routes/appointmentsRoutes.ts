import { Router } from "express";
import {
  createAppointment,
  getDoctorAppointments,
  getPatientAppointments,
  updateAppointmentStatus,
} from "../controllers/appointmentsController.js";

const router = Router();

router.post("/appointments", createAppointment);
router.get("/appointments/patient/:patientId", getPatientAppointments);
router.get("/appointments/doctor/:doctorId", getDoctorAppointments);
router.patch("/appointments/:appointmentId/status", updateAppointmentStatus);

export default router;
