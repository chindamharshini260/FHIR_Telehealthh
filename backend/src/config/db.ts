import bcrypt from "bcryptjs";
import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { env } from "./env.js";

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

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!dbInstance) {
    throw new Error("SQLite database has not been initialized. Call initializeDatabase() first.");
  }
  return dbInstance;
}

export function runInTransaction<T>(fn: (db: Database.Database) => T): T {
  const db = getDb();
  const tx = db.transaction(() => fn(db));
  return tx();
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function ensureColumnIfMissing(
  db: Database.Database,
  table: string,
  column: string,
  definition: string
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seedInitialData(db: Database.Database): void {
  const countRow = db.prepare("SELECT COUNT(*) AS cnt FROM users").get() as { cnt: number };
  if (countRow.cnt > 0) {
    return;
  }

  const defaultHash = bcrypt.hashSync("password", 10);
  const doctorTestHash = bcrypt.hashSync("123456", 10);
  const now = new Date().toISOString();
  const daysAgo = (days: number) => new Date(Date.now() - 86400000 * days).toISOString();
  const hoursAgo = (hours: number) => new Date(Date.now() - 3600000 * hours).toISOString();
  const daysAhead = (days: number) =>
    new Date(Date.now() + 86400000 * days).toISOString().slice(0, 16);

  const tx = db.transaction(() => {
    const insertUser = db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertUser.run(DEMO_PATIENT_ID, "Demo Patient", "patient@example.com", defaultHash, "patient", now);
    insertUser.run(DEMO_PATIENT_2_ID, "Rahul Kumar", "rahul@example.com", defaultHash, "patient", now);
    insertUser.run(DEMO_DOCTOR_ID, "Dr. Sarah Smith", "doctor@example.com", defaultHash, "doctor", now);
    insertUser.run(DEMO_DOCTOR_2_ID, "Dr. Robert Chen", "chen@example.com", defaultHash, "doctor", now);
    insertUser.run(DEMO_DOCTOR_3_ID, "Dr. Test Doctor", "doctor@test.com", doctorTestHash, "doctor", now);
    insertUser.run(DEMO_ADMIN_ID, "System Administrator", "admin@test.com", defaultHash, "admin", now);

    const insertProfile = db.prepare(`
      INSERT INTO patient_profiles (
        patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertProfile.run(
      DEMO_PATIENT_ID,
      1,
      0,
      JSON.stringify({
        age: 45,
        biological_sex: "Female",
        smoking_history: "never",
        height_cm: 166,
        weight_kg: 68,
      }),
      "Managing primary hypertension and monitoring occasional glucose readings.",
      now
    );
    insertProfile.run(
      DEMO_PATIENT_2_ID,
      1,
      0,
      JSON.stringify({
        age: 52,
        biological_sex: "Male",
        smoking_history: "former",
        height_cm: 175,
        weight_kg: 84,
      }),
      "Type 2 diabetes care plan with HbA1c monitoring.",
      now
    );

    const insertCond = db.prepare(`
      INSERT INTO patient_conditions (
        id, patient_id, condition, ml_profile, source, verification_status,
        condition_details, diagnosed_notes, verified_by, verified_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertCond.run(
      "e0000001-0000-0000-0000-000000000001",
      DEMO_PATIENT_ID,
      "hypertension",
      JSON.stringify({
        male: 0,
        age: 45,
        currentSmoker: 0,
        cigsPerDay: 0,
        BPMeds: 0,
        diabetes: 0,
        totChol: 195,
        sysBP: 138,
        diaBP: 88,
        BMI: 24.5,
        heartRate: 72,
        glucose: 90,
      }),
      "doctor_verified",
      "doctor_verified",
      JSON.stringify({
        bp_medication: "No",
        history_notes: "Primary hypertension diagnosed 2 years ago.",
      }),
      "Confirmed essential hypertension on home telemetry.",
      "Dr. Test Doctor",
      daysAgo(3),
      now
    );
    insertCond.run(
      "e0000001-0000-0000-0000-000000000002",
      DEMO_PATIENT_ID,
      "diabetes",
      null,
      "patient_reported",
      "patient_reported",
      JSON.stringify({
        diabetes_type: "Type 2",
        history_notes: "Self-reported borderline fasting glucose.",
      }),
      "Self-reported during onboarding",
      null,
      null,
      now
    );
    insertCond.run(
      "e0000001-0000-0000-0000-000000000003",
      DEMO_PATIENT_2_ID,
      "diabetes",
      null,
      "doctor_verified",
      "doctor_verified",
      JSON.stringify({
        diabetes_type: "Type 2",
        history_notes: "Managed with metformin and dietary changes.",
      }),
      "Confirmed Type 2 diabetes mellitus.",
      "Dr. Test Doctor",
      daysAgo(5),
      now
    );

    const insertReading = db.prepare(`
      INSERT INTO health_readings (
        id, patient_id, condition, readings, risk_level, risk_summary, missing_fields, evaluation_source, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertReading.run(
      "reading-seed-1",
      DEMO_PATIENT_ID,
      "hypertension",
      JSON.stringify({ systolic: "120", diastolic: "80", heartRate: "70" }),
      "Low",
      "All recorded vital signs are within normal clinical thresholds.",
      null,
      "node_calibrated_fallback",
      daysAgo(5)
    );
    insertReading.run(
      "reading-seed-2",
      DEMO_PATIENT_ID,
      "diabetes",
      JSON.stringify({
        glucose: "118",
        hba1c: "6.1",
        weight: "68",
        height: "166",
        smoking_history: "never",
      }),
      "Moderate",
      "Monitor closely: Prediabetes HbA1c 6.1%.",
      null,
      "node_calibrated_fallback",
      daysAgo(4)
    );
    insertReading.run(
      "reading-seed-3",
      DEMO_PATIENT_ID,
      "hypertension",
      JSON.stringify({ systolic: "134", diastolic: "86", heartRate: "72" }),
      "Moderate",
      "Monitor closely: Elevated Systolic BP 134 mmHg, Borderline Diastolic BP 86 mmHg.",
      null,
      "node_calibrated_fallback",
      daysAgo(2)
    );
    insertReading.run(
      "reading-seed-4",
      DEMO_PATIENT_ID,
      "hypertension",
      JSON.stringify({ systolic: "136", diastolic: "88", heartRate: "75" }),
      "Moderate",
      "Monitor closely: Elevated Systolic BP 136 mmHg, Borderline Diastolic BP 88 mmHg.",
      null,
      "node_calibrated_fallback",
      now
    );
    insertReading.run(
      "reading-seed-5",
      DEMO_PATIENT_2_ID,
      "diabetes",
      JSON.stringify({
        glucose: "184",
        hba1c: "7.6",
        weight: "84",
        height: "175",
        smoking_history: "former",
      }),
      "High",
      "Elevated glycemic profile (HbA1c 7.6%, Glucose 184 mg/dL).",
      null,
      "node_calibrated_fallback",
      hoursAgo(5)
    );

    const insertMl = db.prepare(`
      INSERT INTO ml_predictions (
        id, patient_id, condition, model_name, inputs, prediction, probability, risk, message, source, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertMl.run(
      "ml-pred-seed-1",
      DEMO_PATIENT_ID,
      "hypertension",
      "Hypertension Risk Classifier",
      JSON.stringify({ sysBP: 136, diaBP: 88, heartRate: 75, age: 45, BMI: 24.5 }),
      0,
      14.2,
      "Low",
      "Calibrated 10-year hypertension risk 14.2% (Elevated / Stage 1 BP Range: 136/88 mmHg).",
      "python_ml_service",
      hoursAgo(12)
    );

    const insertApt = db.prepare(`
      INSERT INTO appointments (id, patient_id, doctor_id, appointment_date, reason, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertApt.run(
      "apt-seed-1",
      DEMO_PATIENT_ID,
      DEMO_DOCTOR_3_ID,
      daysAhead(3),
      "Hypertension follow-up consultation",
      "approved",
      now
    );
    insertApt.run(
      "apt-seed-2",
      DEMO_PATIENT_2_ID,
      DEMO_DOCTOR_3_ID,
      daysAhead(2),
      "Glycemic review and HbA1c panel discussion",
      "pending",
      now
    );

    const insertNote = db.prepare(`
      INSERT INTO clinical_notes (id, patient_id, doctor_id, doctor_name, note, recommendation, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertNote.run(
      "note-seed-1",
      DEMO_PATIENT_ID,
      DEMO_DOCTOR_3_ID,
      "Dr. Test Doctor",
      "Home blood pressure averages 134/86 mmHg over the last 7 days with stable resting pulse.",
      "Continue low-sodium DASH meal plan, log morning and evening BP for 14 days, and complete lipid panel prior to follow-up.",
      daysAgo(1)
    );

    const insertLab = db.prepare(`
      INSERT INTO lab_reports (
        id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category,
        priority, status, notes, result_summary, result_values, report_file_name,
        report_file_path, report_file_data, requested_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertLab.run(
      "lab-rep-seed-1",
      DEMO_PATIENT_ID,
      "Demo Patient",
      DEMO_DOCTOR_3_ID,
      "Dr. Test Doctor",
      "HbA1c & Fasting Lipid Panel",
      "Endocrinology / Metabolic",
      "routine",
      "pending",
      "Patient fasting 10 hours prior to venous draw.",
      null,
      null,
      null,
      null,
      null,
      hoursAgo(18),
      null
    );
    insertLab.run(
      "lab-rep-seed-2",
      DEMO_PATIENT_2_ID,
      "Rahul Kumar",
      DEMO_DOCTOR_3_ID,
      "Dr. Test Doctor",
      "Comprehensive Metabolic Panel (CMP) + eGFR",
      "Renal & Electrolytes",
      "urgent",
      "in_progress",
      "Assess renal clearance and baseline serum creatinine.",
      null,
      null,
      null,
      null,
      null,
      hoursAgo(8),
      null
    );
    insertLab.run(
      "lab-rep-seed-3",
      DEMO_PATIENT_ID,
      "Demo Patient",
      DEMO_DOCTOR_ID,
      "Dr. Sarah Smith",
      "Thyroid Stimulating Hormone (TSH, Free T4)",
      "Endocrinology",
      "routine",
      "completed",
      "Baseline thyroid screening.",
      "Within normal euthyroid reference limits.",
      JSON.stringify({ TSH: "2.14 mIU/L", FreeT4: "1.18 ng/dL" }),
      "tsh_panel_patient_001.pdf",
      null,
      null,
      daysAgo(6),
      daysAgo(5)
    );
  });

  tx();
  console.log("[Database] Initialized clean SQLite database with default clinical seed records.");
}

export async function initializeDatabase(): Promise<Database.Database> {
  if (dbInstance) return dbInstance;

  const dbDir = path.dirname(env.databasePath);
  fs.mkdirSync(dbDir, { recursive: true });
  fs.mkdirSync(env.uploadsDir, { recursive: true });

  const db = new Database(env.databasePath, { timeout: 5000 });
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'patient' CHECK (role IN ('patient', 'doctor', 'admin')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      email TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patient_profiles (
      patient_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      has_no_diagnosed_conditions INTEGER NOT NULL DEFAULT 0,
      demographics TEXT NOT NULL DEFAULT '{}',
      general_notes TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patient_conditions (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      condition TEXT NOT NULL,
      ml_profile TEXT,
      source TEXT NOT NULL DEFAULT 'patient_reported',
      verification_status TEXT NOT NULL DEFAULT 'patient_reported',
      condition_details TEXT,
      diagnosed_notes TEXT,
      verified_by TEXT,
      verified_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (patient_id, condition)
    );

    CREATE TABLE IF NOT EXISTS health_readings (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      condition TEXT NOT NULL,
      readings TEXT NOT NULL,
      risk_level TEXT,
      risk_summary TEXT,
      missing_fields TEXT,
      evaluation_source TEXT,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doctor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      appointment_date TEXT NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fhir_observations (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      resource_type TEXT NOT NULL,
      fhir_resource TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clinical_notes (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doctor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doctor_name TEXT NOT NULL,
      note TEXT NOT NULL,
      recommendation TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_reports (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patient_name TEXT NOT NULL,
      doctor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doctor_name TEXT NOT NULL,
      test_name TEXT NOT NULL,
      test_category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'routine',
      status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT,
      result_summary TEXT,
      result_values TEXT,
      report_file_name TEXT,
      report_file_path TEXT,
      report_file_data TEXT,
      requested_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS ml_predictions (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      condition TEXT NOT NULL,
      model_name TEXT NOT NULL,
      inputs TEXT NOT NULL,
      prediction INTEGER NOT NULL,
      probability REAL,
      risk TEXT NOT NULL,
      message TEXT,
      source TEXT NOT NULL DEFAULT 'python_ml_service',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
    CREATE INDEX IF NOT EXISTS idx_pc_patient ON patient_conditions(patient_id);
    CREATE INDEX IF NOT EXISTS idx_hr_patient_time ON health_readings(patient_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_apt_patient ON appointments(patient_id, appointment_date DESC);
    CREATE INDEX IF NOT EXISTS idx_apt_doctor ON appointments(doctor_id, appointment_date DESC);
    CREATE INDEX IF NOT EXISTS idx_fhir_patient ON fhir_observations(patient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notes_patient ON clinical_notes(patient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_labs_patient ON lab_reports(patient_id, requested_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ml_patient ON ml_predictions(patient_id, created_at DESC);
  `);

  ensureColumnIfMissing(db, "lab_reports", "report_file_path", "TEXT");
  ensureColumnIfMissing(db, "health_readings", "missing_fields", "TEXT");
  ensureColumnIfMissing(db, "health_readings", "evaluation_source", "TEXT");

  seedInitialData(db);

  dbInstance = db;
  console.log(`[Database] SQLite ready at ${env.databasePath} (uploads: ${env.uploadsDir})`);
  return db;
}

export const ensureExtraTables = initializeDatabase;
