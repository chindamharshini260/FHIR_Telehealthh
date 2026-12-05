import { Router } from "express";
import {
  createAdminUser,
  getAdminUsers,
  getHealth,
  getNotifications,
  testDb,
} from "../controllers/adminController.js";
import { requireRoles } from "../middleware/auth.js";

const router = Router();

router.get("/health", getHealth);
router.get("/test-db", testDb);
router.get("/admin/users", requireRoles(["admin", "doctor"]), getAdminUsers);
router.post("/admin/users", requireRoles(["admin"]), createAdminUser);
router.get("/notifications", getNotifications);

export default router;
