import bcrypt from "bcryptjs";
import { Pool } from "pg";
import { env } from "./env.js";

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEMO_PATIENT_ID = "d0000001-0000-0000-0000-000000000001";
export const DEMO_PATIENT_2_ID = "d0000001-0000-0000-0000-000000000002";
export const DEMO_DOCTOR_ID = "d0000002-0000-0000-0000-000000000001";
export const DEMO_DOCTOR_2_ID = "d0000002-0000-0000-0000-000000000002";
export const DEMO_DOCTOR_3_ID = "8f325b75-def6-464c-89a0-e6b693b31bff";
export const DEMO_ADMIN_ID = "d0000003-0000-0000-0000-000000000001";
export const DEMO_LAB_ID = "d0000004-0000-0000-0000-000000000001";

export const LEGACY_ID_MAP: Record<string, string> = {
  "patient-001": DEMO_PATIENT_ID,
  "patient-002": DEMO_PATIENT_2_ID,
  "doctor-001": DEMO_DOCTOR_ID,
  "doctor-002": DEMO_DOCTOR_2_ID,
  "doctor-003": DEMO_DOCTOR_3_ID,
  "admin-001": DEMO_ADMIN_ID,
  "lab-001": DEMO_LAB_ID,
};

export function toValidUuid(rawId: unknown): string | null {
  if (!rawId || typeof rawId !== "string") return null;
  const trimmed = rawId.trim();
  if (LEGACY_ID_MAP[trimmed]) return LEGACY_ID_MAP[trimmed];
  if (UUID_REGEX.test(trimmed)) return trimmed;
  return null;
}

export function normalizePatientIdForQuery(rawId: string): string {
  return toValidUuid(rawId) || rawId;
}

let pool: Pool | null = null;
let useMockDb = false;

if (env.databaseUrl) {
  try {
    pool = new Pool({
      connectionString: env.databaseUrl,
      connectionTimeoutMillis: 4000,
    });
    pool.on("error", (err) => {
      console.warn("[Database] Idle client error, switching to mock store:", err);
      useMockDb = true;
    });
  } catch (err) {
    console.warn("[Database] Failed to init PG pool, falling back to mock:", err);
    useMockDb = true;
  }
} else {
  useMockDb = true;
  console.log("[Database] DATABASE_URL not set — running with in-memory database mock");
}

export { pool, useMockDb };

export async function ensureExtraTables(): Promise<void> {
  if (useMockDb || !pool) return;
  try {
    await pool.query(`
      CREATE EXTENSION IF NOT EXISTS pgcrypto;

      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'patient',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS patient_profiles (
        patient_id TEXT PRIMARY KEY,
        onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
        has_no_diagnosed_conditions BOOLEAN NOT NULL DEFAULT FALSE,
        demographics JSONB NOT NULL DEFAULT '{}'::jsonb,
        general_notes TEXT,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS patient_conditions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id UUID NOT NULL,
        condition TEXT NOT NULL,
        ml_profile JSONB,
        source TEXT NOT NULL DEFAULT 'patient_reported',
        verification_status TEXT NOT NULL DEFAULT 'patient_reported',
        condition_details JSONB,
        diagnosed_notes TEXT,
        verified_by TEXT,
        verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (patient_id, condition)
      );

      ALTER TABLE patient_conditions ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'patient_reported';
      ALTER TABLE patient_conditions ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'patient_reported';
      ALTER TABLE patient_conditions ADD COLUMN IF NOT EXISTS condition_details JSONB;
      ALTER TABLE patient_conditions ADD COLUMN IF NOT EXISTS diagnosed_notes TEXT;
      ALTER TABLE patient_conditions ADD COLUMN IF NOT EXISTS verified_by TEXT;
      ALTER TABLE patient_conditions ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

      CREATE TABLE IF NOT EXISTS health_readings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id UUID NOT NULL,
        condition TEXT NOT NULL,
        readings JSONB NOT NULL,
        recorded_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS appointments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id UUID NOT NULL,
        doctor_id UUID NOT NULL,
        appointment_date TIMESTAMPTZ NOT NULL,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fhir_observations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id UUID NOT NULL,
        resource_type TEXT NOT NULL,
        fhir_resource JSONB NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS clinical_notes (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        doctor_id TEXT NOT NULL,
        doctor_name TEXT NOT NULL,
        note TEXT NOT NULL,
        recommendation TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS lab_reports (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        patient_name TEXT NOT NULL,
        doctor_id TEXT NOT NULL,
        doctor_name TEXT NOT NULL,
        test_name TEXT NOT NULL,
        test_category TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'routine',
        status TEXT NOT NULL DEFAULT 'pending',
        notes TEXT,
        result_summary TEXT,
        result_values JSONB,
        report_file_name TEXT,
        report_file_data TEXT,
        requested_at TIMESTAMPTZ DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS ml_predictions (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        condition TEXT NOT NULL,
        model_name TEXT NOT NULL,
        inputs JSONB NOT NULL,
        prediction INTEGER NOT NULL,
        probability NUMERIC NOT NULL,
        risk TEXT NOT NULL,
        message TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    const defaultHash = await bcrypt.hash("password", 10);
    const doctorTestHash = await bcrypt.hash("123456", 10);

    await pool.query(
      `
      INSERT INTO users (id, name, email, password_hash, role, created_at)
      VALUES
        ($1, 'Demo Patient', 'patient@example.com', $8, 'patient', NOW()),
        ($2, 'Rahul Kumar', 'rahul@example.com', $8, 'patient', NOW()),
        ($3, 'Dr. Sarah Smith', 'doctor@example.com', $8, 'doctor', NOW()),
        ($4, 'Dr. Robert Chen', 'chen@example.com', $8, 'doctor', NOW()),
        ($5, 'Dr. Test Doctor', 'doctor@test.com', $9, 'doctor', NOW()),
        ($6, 'System Administrator', 'admin@test.com', $8, 'admin', NOW()),
        ($7, 'Maya Patel, CLS', 'lab@test.com', $8, 'lab_technician', NOW())
      ON CONFLICT (email) DO NOTHING;
      `,
      [
        DEMO_PATIENT_ID,
        DEMO_PATIENT_2_ID,
        DEMO_DOCTOR_ID,
        DEMO_DOCTOR_2_ID,
        DEMO_DOCTOR_3_ID,
        DEMO_ADMIN_ID,
        DEMO_LAB_ID,
        defaultHash,
        doctorTestHash,
      ]
    );

    await pool.query(
      `
      INSERT INTO patient_profiles (patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes)
      VALUES
        ($1, TRUE, FALSE, $3::jsonb, 'Managing hypertension and pre-diabetic glucose trends.'),
        ($2, TRUE, FALSE, $4::jsonb, 'Type 2 diabetes monitoring.')
      ON CONFLICT (patient_id) DO NOTHING;
      `,
      [
        DEMO_PATIENT_ID,
        DEMO_PATIENT_2_ID,
        JSON.stringify({
          age: 45,
          biological_sex: "Female",
          smoking_history: "never",
          height_cm: 166,
          weight_kg: 68,
        }),
        JSON.stringify({
          age: 52,
          biological_sex: "Male",
          smoking_history: "former",
          height_cm: 175,
          weight_kg: 84,
        }),
      ]
    );

    await pool.query(
      `
      INSERT INTO patient_conditions (id, patient_id, condition, ml_profile, source, verification_status, condition_details, verified_by, verified_at, created_at)
      VALUES (
        'e0000001-0000-0000-0000-000000000001',
        $1,
        'hypertension',
        $2::jsonb,
        'doctor_verified',
        'doctor_verified',
        '{"bp_medication":"Yes","diagnosed_years":"3 years"}'::jsonb,
        'Dr. Test Doctor',
        NOW(),
        NOW()
      )
      ON CONFLICT (patient_id, condition) DO NOTHING;
      `,
      [
        DEMO_PATIENT_ID,
        JSON.stringify({
          male: 0,
          age: 45,
          currentSmoker: 0,
          cigsPerDay: 0,
          BPMeds: 0,
          diabetes: 0,
          totChol: 195,
          BMI: 24.5,
          glucose: 90,
        }),
      ]
    );

    const readingCount = await pool.query("SELECT COUNT(*)::int AS cnt FROM health_readings");
    if (readingCount.rows[0]?.cnt === 0) {
      await pool.query(
        `
        INSERT INTO health_readings (patient_id, condition, readings, recorded_at)
        VALUES
          ($1, 'hypertension', '{"systolic":"134","diastolic":"86","heartRate":"72"}'::jsonb, NOW() - INTERVAL '2 days'),
          ($1, 'hypertension', '{"systolic":"136","diastolic":"88","heartRate":"75"}'::jsonb, NOW())
        `,
        [DEMO_PATIENT_ID]
      );
    }

    const labCount = await pool.query("SELECT COUNT(*)::int AS cnt FROM lab_reports");
    if (labCount.rows[0]?.cnt === 0) {
      await pool.query(
        `INSERT INTO lab_reports (id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category, priority, status, notes, result_summary, result_values, requested_at, completed_at)
         VALUES
         ('lab-rep-seed-1', $1, 'Demo Patient', $3, 'Dr. Test Doctor', 'HbA1c & Fasting Lipid Panel', 'Endocrinology / Metabolic', 'routine', 'pending', 'Patient fasting 10 hours prior to venous draw.', NULL, NULL, NOW() - INTERVAL '18 hours', NULL),
         ('lab-rep-seed-2', $2, 'Rahul Kumar', $3, 'Dr. Test Doctor', 'Comprehensive Metabolic Panel (CMP) + eGFR', 'Renal & Electrolytes', 'urgent', 'in_progress', 'Assess renal clearance and baseline serum creatinine.', NULL, NULL, NOW() - INTERVAL '8 hours', NULL),
         ('lab-rep-seed-3', $1, 'Demo Patient', $3, 'Dr. Sarah Smith', 'Thyroid Stimulating Hormone (TSH, Free T4)', 'Endocrinology', 'routine', 'completed', 'Baseline thyroid screening.', 'Within normal euthyroid reference limits.', '{"TSH":"2.14 mIU/L","FreeT4":"1.18 ng/dL"}'::jsonb, NOW() - INTERVAL '6 days', NOW() - INTERVAL '5 days')
         ON CONFLICT (id) DO NOTHING`,
        [DEMO_PATIENT_ID, DEMO_PATIENT_2_ID, DEMO_DOCTOR_3_ID]
      );
    }
  } catch (err) {
    console.warn("Could not ensure extra PG tables:", err);
  }
}
