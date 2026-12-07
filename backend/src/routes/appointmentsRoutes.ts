import { Router } from "express";
import {
  createAppointment,
  getDoctorAppointments,
  getPatientAppointments,
  updateAppointmentStatus,
} from "../controllers/appointmentsController.js";
import { requireAuth, requirePatientAccess, requireRoles } from "../middleware/auth.js";

const router = Router();

router.post(
  "/appointments",
  requireAuth,
  requirePatientAccess("body", "patientId"),
  createAppointment
);
router.get(
  "/appointments/patient/:patientId",
  requireAuth,
  requirePatientAccess("params", "patientId"),
  getPatientAppointments
);
router.get(
  "/appointments/doctor/:doctorId",
  requireAuth,
  requireRoles(["doctor", "admin"]),
  getDoctorAppointments
);
router.patch(
  "/appointments/:appointmentId/status",
  requireAuth,
  requireRoles(["doctor", "admin"]),
  updateAppointmentStatus
);

export default router;
