import { Router } from "express";
import {
  createAdminUser,
  getAdminUsers,
  getHealth,
  getNotifications,
  resetUserPasswordByAdmin,
  testDb,
} from "../controllers/adminController.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";

const router = Router();

router.get("/health", getHealth);
router.get("/test-db", testDb);
router.get("/admin/users", requireAuth, requireRoles(["admin"]), getAdminUsers);
router.post("/admin/users", requireAuth, requireRoles(["admin"]), createAdminUser);
router.patch(
  "/admin/users/:id/password",
  requireAuth,
  requireRoles(["admin"]),
  resetUserPasswordByAdmin
);
router.get("/notifications", requireAuth, getNotifications);

export default router;
