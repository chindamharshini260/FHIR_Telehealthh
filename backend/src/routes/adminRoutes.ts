import { Router } from "express";
import {
  createAdminUser,
  getAdminUsers,
  getHealth,
  getNotifications,
  testDb,
} from "../controllers/adminController.js";
import { requireAuth, requireRoles } from "../middleware/auth.js";

const router = Router();

router.get("/health", getHealth);
router.get("/test-db", testDb);
router.get("/admin/users", requireAuth, requireRoles(["admin", "doctor"]), getAdminUsers);
router.post("/admin/users", requireAuth, requireRoles(["admin"]), createAdminUser);
router.get("/notifications", requireAuth, getNotifications);

export default router;
