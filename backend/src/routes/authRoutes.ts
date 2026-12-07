import { Router } from "express";
import {
  getMe,
  listDoctors,
  login,
  logout,
  requestPasswordReset,
  resetPassword,
  signup,
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.post("/auth/signup", signup);
router.post("/auth/login", login);
router.post("/auth/logout", logout);
router.get("/auth/me", requireAuth, getMe);
router.post("/auth/forgot-password", requestPasswordReset);
router.post("/auth/reset-password", resetPassword);
router.get("/doctors", requireAuth, listDoctors);

export default router;
