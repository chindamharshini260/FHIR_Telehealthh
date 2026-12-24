import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, "../../..");

// Load backend/.env and root .env without overriding runtime environment variables
dotenv.config({ path: path.resolve(REPO_ROOT, "backend", ".env"), override: false });
dotenv.config({ path: path.resolve(REPO_ROOT, ".env"), override: false });

function normalizeFlaskUrl(raw: string | undefined): string {
  const value = (raw || "http://127.0.0.1:5001").trim().replace(/\/+$/, "");
  if (!value) return "http://127.0.0.1:5001";
  if (/^https?:\/\//i.test(value)) return value;
  return `http://${value}`;
}

export function getDatabaseUrl(): string {
  return (process.env.DATABASE_URL || "").trim();
}

export function isDatabaseConfigured(): boolean {
  const url = getDatabaseUrl();
  return Boolean(url && /^postgres(ql)?:\/\//i.test(url));
}

export function isLocalDatabaseUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

export function getSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
}

export function getSupabaseServiceRoleKey(): string {
  return (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

export function getSupabaseStorageBucket(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || "medical-documents").trim() || "medical-documents";
}

export function isStorageConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseServiceRoleKey());
}

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || "development",
  databaseUrl: getDatabaseUrl(),
  supabaseUrl: getSupabaseUrl(),
  supabaseServiceRoleKey: getSupabaseServiceRoleKey(),
  supabaseStorageBucket: getSupabaseStorageBucket(),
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
