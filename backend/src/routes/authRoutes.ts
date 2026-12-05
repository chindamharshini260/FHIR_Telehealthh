import { Router } from "express";
import { listDoctors, login, resetPassword, signup } from "../controllers/authController.js";

const router = Router();

router.post("/auth/signup", signup);
router.post("/auth/login", login);
router.post("/auth/reset-password", resetPassword);
router.get("/doctors", listDoctors);

export default router;
