import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, "../../..");

// Load backend/.env and root .env without overriding runtime environment variables
dotenv.config({ path: path.resolve(REPO_ROOT, "backend", ".env"), override: false });
dotenv.config({ path: path.resolve(REPO_ROOT, ".env"), override: false });

function resolveAppPath(rawValue: string | undefined, defaultRelativeParts: string[]): string {
  const trimmed = (rawValue || "").trim();
  if (!trimmed) {
    return path.resolve(REPO_ROOT, ...defaultRelativeParts);
  }
  if (path.isAbsolute(trimmed)) {
    return path.normalize(trimmed);
  }
  return path.resolve(REPO_ROOT, trimmed);
}

function normalizeFlaskUrl(raw: string | undefined): string {
  const value = (raw || "http://127.0.0.1:5001").trim().replace(/\/+$/, "");
  if (!value) return "http://127.0.0.1:5001";
  if (/^https?:\/\//i.test(value)) return value;
  return `http://${value}`;
}

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || "development",
  databasePath: resolveAppPath(process.env.DATABASE_PATH, ["backend", "data", "telehealth.db"]),
  uploadsDir: resolveAppPath(process.env.UPLOADS_DIR, ["backend", "data", "uploads"]),
  flaskUrl: normalizeFlaskUrl(process.env.FLASK_URL),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};

export function getAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
}

export function getAdminPassword(): string {
  return typeof process.env.ADMIN_PASSWORD === "string" ? process.env.ADMIN_PASSWORD : "";
}

export function getAdminName(): string {
  return (process.env.ADMIN_NAME || "").trim() || "System Administrator";
}

export function isDemoSeedingEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.SEED_DEMO_DATA === "true";
}

export function getDemoUserPassword(): string {
  return typeof process.env.DEMO_USER_PASSWORD === "string" ? process.env.DEMO_USER_PASSWORD : "";
}

