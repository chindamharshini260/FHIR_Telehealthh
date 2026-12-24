import { Router } from "express";
import {
  changePassword,
  doctorSignup,
  getAdminSetupStatus,
  getMe,
  listDoctors,
  login,
  logout,
  requestPasswordReset,
  resetPassword,
  setupInitialAdmin,
  signup,
} from "../controllers/authController.js";
import { createRateLimiter, requireAuth } from "../middleware/auth.js";

const router = Router();
const authLimiter = createRateLimiter("auth", 60_000, 30);
const resetLimiter = createRateLimiter("auth-reset", 60_000, 15);
const setupLimiter = createRateLimiter("admin-setup", 60_000, 10);

router.post("/auth/signup", authLimiter, signup);
router.post("/auth/doctor/signup", authLimiter, doctorSignup);
router.post("/auth/login", authLimiter, login);
router.post("/auth/logout", logout);
router.get("/auth/me", requireAuth, getMe);
router.post("/auth/change-password", requireAuth, authLimiter, changePassword);
router.get("/auth/admin/status", getAdminSetupStatus);
router.post("/auth/admin/setup", setupLimiter, setupInitialAdmin);
router.post("/auth/forgot-password", resetLimiter, requestPasswordReset);
router.post("/auth/reset-password", resetLimiter, resetPassword);
router.get("/doctors", requireAuth, listDoctors);

export default router;
