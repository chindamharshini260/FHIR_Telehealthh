import bcrypt from "bcryptjs";
import crypto from "crypto";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import {
  getAdminEmail,
  getAdminName,
  getAdminPassword,
  getDatabaseUrl,
  getDemoUserPassword,
  isDatabaseConfigured,
  isDemoSeedingEnabled,
  isLocalDatabaseUrl,
} from "./env.js";

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEMO_PATIENT_ID = "d0000001-0000-0000-0000-000000000001";
export const DEMO_PATIENT_2_ID = "d0000001-0000-0000-0000-000000000002";
export const DEMO_DOCTOR_ID = "d0000002-0000-0000-0000-000000000001";
export const DEMO_DOCTOR_2_ID = "d0000002-0000-0000-0000-000000000002";
export const DEMO_DOCTOR_3_ID = "8f325b75-def6-464c-89a0-e6b693b31bff";
export const DEMO_ADMIN_ID = "d0000003-0000-0000-0000-000000000001";

export const LEGACY_ID_MAP: Record<string, string> = {
  "patient-001": DEMO_PATIENT_ID,
  "patient-002": DEMO_PATIENT_2_ID,
  "doctor-001": DEMO_DOCTOR_ID,
  "doctor-002": DEMO_DOCTOR_2_ID,
  "doctor-003": DEMO_DOCTOR_3_ID,
  "admin-001": DEMO_ADMIN_ID,
};

export class DatabaseNotConfiguredError extends Error {
  constructor(
    message = "Supabase PostgreSQL database is not configured. Set DATABASE_URL in your backend environment and restart the server."
  ) {
    super(message);
    this.name = "DatabaseNotConfiguredError";
  }
}

export function toValidUuid(rawId: unknown): string | null {
  if (!rawId || typeof rawId !== "string") return null;
  const trimmed = rawId.trim();
  if (LEGACY_ID_MAP[trimmed]) return LEGACY_ID_MAP[trimmed];
  if (UUID_REGEX.test(trimmed)) return trimmed;
  return null;
}

export function normalizePatientIdForQuery(rawId: string): string {
  const trimmed = String(rawId || "").trim();
  return LEGACY_ID_MAP[trimmed] || toValidUuid(trimmed) || trimmed;
}

export function parseJsonColumn<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "object") return raw as T;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  const str = String(val);
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str : parsed.toISOString();
}

export function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code || "";
  return code === "23505";
}

export function isForeignKeyViolation(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code || "";
  return code === "23503";
}

let poolInstance: Pool | null = null;
let lastInitError: string | null = null;
let dbInitialized = false;

export function getPool(): Pool {
  if (!poolInstance) {
    if (!isDatabaseConfigured()) {
      throw new DatabaseNotConfiguredError();
    }
    throw new DatabaseNotConfiguredError(
      lastInitError
        ? `Supabase PostgreSQL connection unavailable: ${lastInitError}`
        : "Supabase PostgreSQL database is not initialized yet. Check DATABASE_URL and restart the server."
    );
  }
  return poolInstance;
}

export function isDatabaseReady(): boolean {
  return Boolean(poolInstance && dbInitialized);
}

export function getDatabaseStatus(): {
  configured: boolean;
  ready: boolean;
  engine: "supabase_postgresql";
  error: string | null;
} {
  return {
    configured: isDatabaseConfigured(),
    ready: isDatabaseReady(),
    engine: "supabase_postgresql",
    error: lastInitError,
  };
}

export async function query<T extends QueryResultRow = any>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  return pool.query<T>(text, params);
}

export async function queryOne<T extends QueryResultRow = any>(
  text: string,
  params?: unknown[]
): Promise<T | null> {
  const res = await query<T>(text, params);
  return res.rows[0] ?? null;
}

export async function queryAll<T extends QueryResultRow = any>(
  text: string,
  params?: unknown[]
): Promise<T[]> {
  const res = await query<T>(text, params);
  return res.rows;
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDatabase(): Promise<void> {
  if (poolInstance) {
    const closing = poolInstance;
    poolInstance = null;
    dbInitialized = false;
    await closing.end();
  }
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function createSchemaIfNeeded(pool: Pool): Promise<void> {
  // Ensure users table exists first
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'patient' CHECK (role IN ('patient', 'doctor', 'admin')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Match the existing public.users.id column type (UUID on legacy Supabase schemas, TEXT on fresh schemas)
  const idTypeRes = await pool.query<{ data_type: string }>(
    `SELECT data_type FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id' LIMIT 1`
  );
  const userIdSqlType = idTypeRes.rows[0]?.data_type === "uuid" ? "UUID" : "TEXT";
  console.log(`[Database] Detected public.users.id type: ${userIdSqlType}`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.password_resets (
      email TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.patient_profiles (
      patient_id ${userIdSqlType} PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
      onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
      has_no_diagnosed_conditions BOOLEAN NOT NULL DEFAULT FALSE,
      demographics JSONB NOT NULL DEFAULT '{}'::jsonb,
      general_notes TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.doctor_profiles (
      doctor_id ${userIdSqlType} PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
      specialty TEXT,
      license_number TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.patient_conditions (
      id ${userIdSqlType} PRIMARY KEY,
      patient_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      condition TEXT NOT NULL,
      ml_profile JSONB,
      source TEXT NOT NULL DEFAULT 'patient_reported' CHECK (source IN ('patient_reported', 'doctor_verified')),
      verification_status TEXT NOT NULL DEFAULT 'patient_reported' CHECK (verification_status IN ('patient_reported', 'doctor_verified')),
      condition_details JSONB,
      diagnosed_notes TEXT,
      verified_by TEXT,
      verified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (patient_id, condition)
    );

    CREATE TABLE IF NOT EXISTS public.health_readings (
      id ${userIdSqlType === "UUID" ? "UUID" : "TEXT"} PRIMARY KEY,
      patient_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      condition TEXT NOT NULL,
      readings JSONB NOT NULL DEFAULT '{}'::jsonb,
      risk_level TEXT,
      risk_summary TEXT,
      missing_fields JSONB,
      evaluation_source TEXT,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.appointments (
      id ${userIdSqlType === "UUID" ? "UUID" : "TEXT"} PRIMARY KEY,
      patient_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      doctor_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      appointment_date TIMESTAMPTZ NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'cancelled', 'completed')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.fhir_observations (
      id ${userIdSqlType === "UUID" ? "UUID" : "TEXT"} PRIMARY KEY,
      patient_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      resource_type TEXT NOT NULL,
      fhir_resource JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.clinical_notes (
      id TEXT PRIMARY KEY,
      patient_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      doctor_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      doctor_name TEXT NOT NULL,
      note TEXT NOT NULL,
      recommendation TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.lab_reports (
      id TEXT PRIMARY KEY,
      patient_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      patient_name TEXT NOT NULL,
      doctor_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      doctor_name TEXT NOT NULL,
      test_name TEXT NOT NULL,
      test_category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine', 'urgent')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed')),
      notes TEXT,
      result_summary TEXT,
      result_values JSONB,
      report_file_name TEXT,
      report_file_path TEXT,
      report_file_data TEXT,
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS public.ml_predictions (
      id TEXT PRIMARY KEY,
      patient_id ${userIdSqlType} NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      condition TEXT NOT NULL,
      model_name TEXT NOT NULL,
      inputs JSONB NOT NULL DEFAULT '{}'::jsonb,
      prediction INTEGER NOT NULL,
      probability DOUBLE PRECISION,
      risk TEXT NOT NULL,
      message TEXT,
      source TEXT NOT NULL DEFAULT 'python_ml_service',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
    CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);
    CREATE INDEX IF NOT EXISTS idx_pc_patient ON public.patient_conditions(patient_id);
    CREATE INDEX IF NOT EXISTS idx_hr_patient_time ON public.health_readings(patient_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_apt_patient ON public.appointments(patient_id, appointment_date DESC);
    CREATE INDEX IF NOT EXISTS idx_apt_doctor ON public.appointments(doctor_id, appointment_date DESC);
    CREATE INDEX IF NOT EXISTS idx_fhir_patient ON public.fhir_observations(patient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_fhir_resource_type ON public.fhir_observations(resource_type);
    CREATE INDEX IF NOT EXISTS idx_notes_patient ON public.clinical_notes(patient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notes_doctor ON public.clinical_notes(doctor_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_labs_patient ON public.lab_reports(patient_id, requested_at DESC);
    CREATE INDEX IF NOT EXISTS idx_labs_doctor ON public.lab_reports(doctor_id, requested_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ml_patient ON public.ml_predictions(patient_id, created_at DESC);
  `);

  const dupEmailRes = await pool.query<{ cnt: string }>(
    "SELECT COUNT(*)::text AS cnt FROM (SELECT LOWER(email) FROM public.users GROUP BY LOWER(email) HAVING COUNT(*) > 1) t"
  );
  if (Number(dupEmailRes.rows[0]?.cnt || 0) === 0) {
    await pool.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON public.users(LOWER(email))"
    );
  }

  const adminCountRes = await pool.query<{ cnt: string }>(
    "SELECT COUNT(*)::text AS cnt FROM public.users WHERE role = 'admin'"
  );
  const adminCount = Number(adminCountRes.rows[0]?.cnt || 0);
  if (adminCount <= 1) {
    await pool.query(
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_admin ON public.users(role) WHERE role = 'admin'"
    );
  } else {
    console.warn(
      `[Database] Detected ${adminCount} administrator accounts; skipping single-admin unique index.`
    );
  }
}

export async function syncAdminAccount(pool: Pool): Promise<void> {
  const adminPassword = getAdminPassword();
  if (!adminPassword) return;
  if (adminPassword.length < 8 || adminPassword.length > 128) {
    console.warn(
      "[Database] ADMIN_PASSWORD must be between 8 and 128 characters. Skipping automatic admin synchronization."
    );
    return;
  }

  const configuredEmail = getAdminEmail();
  const hasValidConfiguredEmail = Boolean(
    configuredEmail && BASIC_EMAIL_REGEX.test(configuredEmail)
  );
  if (configuredEmail && !hasValidConfiguredEmail) {
    console.warn(
      "[Database] ADMIN_EMAIL is not a valid email address; keeping default/existing admin email."
    );
  }
  const adminName = getAdminName();
  const hasConfiguredName = Boolean((process.env.ADMIN_NAME || "").trim());

  const existingByEmail = hasValidConfiguredEmail
    ? (
        await pool.query<{
          id: string;
          name: string;
          email: string;
          password_hash: string;
          role: string;
        }>(
          "SELECT id, name, email, password_hash, role FROM public.users WHERE role = 'admin' AND LOWER(email) = LOWER($1) LIMIT 1",
          [configuredEmail]
        )
      ).rows[0]
    : undefined;

  const existingAdmin =
    existingByEmail ||
    (
      await pool.query<{
        id: string;
        name: string;
        email: string;
        password_hash: string;
        role: string;
      }>(
        "SELECT id, name, email, password_hash, role FROM public.users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
      )
    ).rows[0];

  if (existingAdmin) {
    const alreadyMatches =
      typeof existingAdmin.password_hash === "string" &&
      existingAdmin.password_hash.startsWith("$2") &&
      (await bcrypt.compare(adminPassword, existingAdmin.password_hash));
    const nextHash = alreadyMatches
      ? existingAdmin.password_hash
      : await bcrypt.hash(adminPassword, 12);
    const nextName = hasConfiguredName ? adminName : existingAdmin.name;

    let nextEmail = existingAdmin.email;
    if (
      hasValidConfiguredEmail &&
      configuredEmail.toLowerCase() !== existingAdmin.email.toLowerCase()
    ) {
      const collision = await pool.query(
        "SELECT id FROM public.users WHERE LOWER(email) = LOWER($1) AND id != $2 LIMIT 1",
        [configuredEmail, existingAdmin.id]
      );
      if (collision.rowCount === 0) {
        nextEmail = configuredEmail;
      } else {
        console.warn(
          "[Database] ADMIN_EMAIL matches another existing user; keeping current admin email."
        );
      }
    }

    if (
      nextHash !== existingAdmin.password_hash ||
      nextName !== existingAdmin.name ||
      nextEmail !== existingAdmin.email
    ) {
      await pool.query(
        "UPDATE public.users SET name = $1, email = $2, password_hash = $3 WHERE id = $4",
        [nextName, nextEmail, nextHash, existingAdmin.id]
      );
      await pool.query("DELETE FROM public.password_resets WHERE LOWER(email) = LOWER($1)", [
        existingAdmin.email,
      ]);
      console.log("[Database] Synchronized administrator account from environment configuration.");
    }
    return;
  }

  const targetEmail = hasValidConfiguredEmail ? configuredEmail : "admin@test.com";
  const emailOwner = await pool.query(
    "SELECT id, role FROM public.users WHERE LOWER(email) = LOWER($1) LIMIT 1",
    [targetEmail]
  );
  if ((emailOwner.rowCount || 0) > 0) {
    console.warn(
      "[Database] Cannot create administrator account because ADMIN_EMAIL is already assigned to another user."
    );
    return;
  }

  const preferredIdTaken = await pool.query("SELECT id FROM public.users WHERE id = $1 LIMIT 1", [
    DEMO_ADMIN_ID,
  ]);
  const adminId = (preferredIdTaken.rowCount || 0) > 0 ? crypto.randomUUID() : DEMO_ADMIN_ID;
  const passwordHash = await bcrypt.hash(adminPassword, 12);
  const now = new Date().toISOString();

  await pool.query(
    "INSERT INTO public.users (id, name, email, password_hash, role, created_at) VALUES ($1, $2, $3, $4, 'admin', $5)",
    [adminId, adminName, targetEmail, passwordHash, now]
  );
  console.log("[Database] Provisioned administrator account from environment configuration.");
}

async function seedInitialData(pool: Pool): Promise<void> {
  const countRes = await pool.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM public.users");
  if (Number(countRes.rows[0]?.cnt || 0) > 0) return;

  if (!isDemoSeedingEnabled()) return;

  const demoPassword = getDemoUserPassword();
  if (demoPassword.length < 8 || demoPassword.length > 128) {
    console.warn(
      "[Database] SEED_DEMO_DATA=true requires DEMO_USER_PASSWORD (8-128 characters). Skipping sample seed."
    );
    return;
  }

  const demoHash = await bcrypt.hash(demoPassword, 12);
  const now = new Date().toISOString();
  const daysAgo = (days: number) => new Date(Date.now() - 86400000 * days).toISOString();
  const hoursAgo = (hours: number) => new Date(Date.now() - 3600000 * hours).toISOString();
  const daysAhead = (days: number) => new Date(Date.now() + 86400000 * days).toISOString();

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO public.users (id, name, email, password_hash, role, created_at)
       VALUES
         ($1, 'Demo Patient', 'patient@example.com', $6, 'patient', $7),
         ($2, 'Rahul Kumar', 'rahul@example.com', $6, 'patient', $7),
         ($3, 'Dr. Sarah Smith', 'doctor@example.com', $6, 'doctor', $7),
         ($4, 'Dr. Robert Chen', 'chen@example.com', $6, 'doctor', $7),
         ($5, 'Dr. Test Doctor', 'doctor@test.com', $6, 'doctor', $7)
       ON CONFLICT (id) DO NOTHING`,
      [DEMO_PATIENT_ID, DEMO_PATIENT_2_ID, DEMO_DOCTOR_ID, DEMO_DOCTOR_2_ID, DEMO_DOCTOR_3_ID, demoHash, now]
    );

    await client.query(
      `INSERT INTO public.patient_profiles (patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at)
       VALUES ($1, TRUE, FALSE, $2::jsonb, $3, $4)
       ON CONFLICT (patient_id) DO NOTHING`,
      [
        DEMO_PATIENT_ID,
        JSON.stringify({
          age: 45,
          biological_sex: "Female",
          smoking_history: "never",
          height_cm: 166,
          weight_kg: 68,
        }),
        "Managing primary hypertension and monitoring occasional glucose readings.",
        now,
      ]
    );
    await client.query(
      `INSERT INTO public.patient_profiles (patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at)
       VALUES ($1, TRUE, FALSE, $2::jsonb, $3, $4)
       ON CONFLICT (patient_id) DO NOTHING`,
      [
        DEMO_PATIENT_2_ID,
        JSON.stringify({
          age: 52,
          biological_sex: "Male",
          smoking_history: "former",
          height_cm: 175,
          weight_kg: 84,
        }),
        "Type 2 diabetes care plan with HbA1c monitoring.",
        now,
      ]
    );

    await client.query(
      `INSERT INTO public.appointments (id, patient_id, doctor_id, appointment_date, reason, status, created_at)
       VALUES
         ('apt-seed-1', $1, $3, $4, 'Hypertension follow-up consultation', 'approved', $5),
         ('apt-seed-2', $2, $3, $6, 'Glycemic review and HbA1c panel discussion', 'pending', $5)
       ON CONFLICT (id) DO NOTHING`,
      [DEMO_PATIENT_ID, DEMO_PATIENT_2_ID, DEMO_DOCTOR_3_ID, daysAhead(3), now, daysAhead(2)]
    );

    await client.query(
      `INSERT INTO public.clinical_notes (id, patient_id, doctor_id, doctor_name, note, recommendation, created_at)
       VALUES ($1, $2, $3, 'Dr. Test Doctor', $4, $5, $6)
       ON CONFLICT (id) DO NOTHING`,
      [
        "note-seed-1",
        DEMO_PATIENT_ID,
        DEMO_DOCTOR_3_ID,
        "Home blood pressure averages 134/86 mmHg over the last 7 days with stable resting pulse.",
        "Continue low-sodium DASH meal plan and complete lipid panel prior to follow-up.",
        daysAgo(1),
      ]
    );

    await client.query(
      `INSERT INTO public.lab_reports (id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category, priority, status, notes, requested_at)
       VALUES ($1, $2, 'Demo Patient', $3, 'Dr. Test Doctor', 'HbA1c & Fasting Lipid Panel', 'Endocrinology / Metabolic', 'routine', 'pending', 'Patient fasting 10 hours prior to venous draw.', $4)
       ON CONFLICT (id) DO NOTHING`,
      ["lab-rep-seed-1", DEMO_PATIENT_ID, DEMO_DOCTOR_3_ID, hoursAgo(18)]
    );
  });

  console.log("[Database] Seeded sample clinical records (SEED_DEMO_DATA enabled).");
}

export async function initializeDatabase(): Promise<Pool | null> {
  if (poolInstance && dbInitialized) return poolInstance;

  if (!isDatabaseConfigured()) {
    lastInitError =
      "DATABASE_URL is not configured. Set your Supabase PostgreSQL connection string in .env or backend/.env.";
    console.warn(`[Database] ${lastInitError}`);
    return null;
  }

  const connectionString = getDatabaseUrl();
  const useSsl = !isLocalDatabaseUrl(connectionString);
  const rejectUnauthorized =
    (process.env.PGSSLMODE || "").toLowerCase() === "verify-full" ||
    process.env.DB_SSL_REJECT_UNAUTHORIZED === "true";

  const pool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized } : false,
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  pool.on("error", (err) => {
    console.error("[Database] Unexpected PostgreSQL pool error:", err.message);
  });

  try {
    await pool.query("SELECT 1");
    poolInstance = pool;
    await createSchemaIfNeeded(pool);
    await seedInitialData(pool);
    await syncAdminAccount(pool);
    dbInitialized = true;
    lastInitError = null;
    console.log("[Database] Connected to Supabase PostgreSQL successfully.");
    return pool;
  } catch (error) {
    lastInitError = error instanceof Error ? error.message : String(error);
    poolInstance = null;
    dbInitialized = false;
    await pool.end().catch(() => undefined);
    console.error(`[Database] Failed to connect to Supabase PostgreSQL: ${lastInitError}`);
    return null;
  }
}

export const ensureExtraTables = initializeDatabase;
