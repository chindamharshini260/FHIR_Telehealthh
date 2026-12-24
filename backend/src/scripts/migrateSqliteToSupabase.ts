import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { REPO_ROOT, getDatabaseUrl, isDatabaseConfigured, isLocalDatabaseUrl, isStorageConfigured } from "../config/env.js";
import { uploadReportToSupabase } from "../utils/supabaseStorage.js";

const DRY_RUN = process.argv.includes("--dry-run");
const SOURCE_PATH = path.resolve(
  REPO_ROOT,
  process.env.SOURCE_SQLITE_PATH || path.join("backend", "data", "telehealth.db")
);
const UPLOADS_DIR = path.resolve(
  REPO_ROOT,
  process.env.UPLOADS_DIR || path.join("backend", "data", "uploads")
);
const BACKUPS_DIR = path.resolve(REPO_ROOT, "backend", "data", "backups");

const TABLE_ORDER = [
  "users",
  "password_resets",
  "patient_profiles",
  "doctor_profiles",
  "patient_conditions",
  "health_readings",
  "appointments",
  "fhir_observations",
  "clinical_notes",
  "lab_reports",
  "ml_predictions",
] as const;

function safeJson(raw: unknown, fallback: string | null = null): string | null {
  if (raw === null || raw === undefined || raw === "") return fallback;
  if (typeof raw === "object") return JSON.stringify(raw);
  if (typeof raw === "string") {
    try {
      JSON.parse(raw);
      return raw;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function safeTimestamp(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function backupSqliteSource(sourcePath: string): string {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const backupBase = path.join(BACKUPS_DIR, `telehealth.db.pre-supabase-${ts}`);
  fs.copyFileSync(sourcePath, backupBase);
  for (const suffix of ["-wal", "-shm"]) {
    const sidecar = `${sourcePath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.copyFileSync(sidecar, `${backupBase}${suffix}`);
    }
  }
  return backupBase;
}

function tableExists(sqlite: Database.Database, tableName: string): boolean {
  const row = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
    .get(tableName);
  return Boolean(row);
}

async function main() {
  console.log("=== SQLite -> Supabase PostgreSQL Migration Tool ===");
  console.log(`Source SQLite DB : ${SOURCE_PATH}`);
  console.log(`Uploads directory: ${UPLOADS_DIR}`);
  console.log(`Mode             : ${DRY_RUN ? "DRY RUN (no writes to Supabase)" : "LIVE MIGRATION"}`);

  if (!fs.existsSync(SOURCE_PATH)) {
    console.error(`Error: Source SQLite file not found at ${SOURCE_PATH}`);
    process.exitCode = 1;
    return;
  }

  const backupPath = backupSqliteSource(SOURCE_PATH);
  console.log(`Backup created   : ${backupPath} (original SQLite file left untouched)`);

  const sqlite = new Database(SOURCE_PATH, { readonly: true });
  const sourceCounts: Record<string, number> = {};
  const sourceRows: Record<string, any[]> = {};

  try {
    for (const table of TABLE_ORDER) {
      if (!tableExists(sqlite, table)) {
        sourceCounts[table] = 0;
        sourceRows[table] = [];
        continue;
      }
      const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all();
      sourceCounts[table] = rows.length;
      sourceRows[table] = rows;
    }
  } finally {
    sqlite.close();
  }

  console.log("\nSource SQLite row counts:");
  let totalSourceRows = 0;
  for (const table of TABLE_ORDER) {
    totalSourceRows += sourceCounts[table];
    console.log(`  - ${table}: ${sourceCounts[table]}`);
  }
  console.log(`Total source rows: ${totalSourceRows}`);

  const localFiles = fs.existsSync(UPLOADS_DIR)
    ? fs.readdirSync(UPLOADS_DIR).filter((f) => fs.statSync(path.join(UPLOADS_DIR, f)).isFile())
    : [];
  console.log(`Local upload files detected: ${localFiles.length}`);

  if (DRY_RUN) {
    console.log("\nDry run completed. No data was modified in SQLite or Supabase.");
    return;
  }

  if (!isDatabaseConfigured()) {
    console.error(
      "\nError: DATABASE_URL is not configured. Set your Supabase PostgreSQL DATABASE_URL in .env or backend/.env and retry."
    );
    process.exitCode = 1;
    return;
  }

  const connectionString = getDatabaseUrl();
  const pool = new Pool({
    connectionString,
    ssl: isLocalDatabaseUrl(connectionString) ? false : { rejectUnauthorized: false },
  });

  try {
    await pool.query("SELECT 1");
    console.log("\nConnected to Supabase PostgreSQL.");

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      for (const r of sourceRows.users) {
        await client.query(
          `INSERT INTO public.users (id, name, email, password_hash, role, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING`,
          [r.id, r.name, String(r.email).toLowerCase(), r.password_hash, r.role, safeTimestamp(r.created_at) || new Date().toISOString()]
        );
      }

      for (const r of sourceRows.password_resets) {
        await client.query(
          `INSERT INTO public.password_resets (email, code_hash, expires_at, created_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (email) DO NOTHING`,
          [String(r.email).toLowerCase(), r.code_hash, Number(r.expires_at), safeTimestamp(r.created_at) || new Date().toISOString()]
        );
      }

      for (const r of sourceRows.patient_profiles) {
        await client.query(
          `INSERT INTO public.patient_profiles (
            patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
          ) VALUES ($1, $2, $3, $4::jsonb, $5, $6)
          ON CONFLICT (patient_id) DO NOTHING`,
          [
            r.patient_id,
            Boolean(r.onboarding_completed),
            Boolean(r.has_no_diagnosed_conditions),
            safeJson(r.demographics, "{}"),
            r.general_notes ?? null,
            safeTimestamp(r.updated_at) || new Date().toISOString(),
          ]
        );
      }

      for (const r of sourceRows.doctor_profiles) {
        await client.query(
          `INSERT INTO public.doctor_profiles (doctor_id, specialty, license_number, updated_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (doctor_id) DO NOTHING`,
          [r.doctor_id, r.specialty ?? null, r.license_number ?? null, safeTimestamp(r.updated_at) || new Date().toISOString()]
        );
      }

      for (const r of sourceRows.patient_conditions) {
        await client.query(
          `INSERT INTO public.patient_conditions (
            id, patient_id, condition, ml_profile, source, verification_status,
            condition_details, diagnosed_notes, verified_by, verified_at, created_at
          ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, $9, $10, $11)
          ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.patient_id,
            r.condition,
            safeJson(r.ml_profile, null),
            r.source || "patient_reported",
            r.verification_status || "patient_reported",
            safeJson(r.condition_details, null),
            r.diagnosed_notes ?? null,
            r.verified_by ?? null,
            safeTimestamp(r.verified_at),
            safeTimestamp(r.created_at) || new Date().toISOString(),
          ]
        );
      }

      for (const r of sourceRows.health_readings) {
        await client.query(
          `INSERT INTO public.health_readings (
            id, patient_id, condition, readings, risk_level, risk_summary, missing_fields, evaluation_source, recorded_at
          ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, $9)
          ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.patient_id,
            r.condition,
            safeJson(r.readings, "{}"),
            r.risk_level ?? null,
            r.risk_summary ?? null,
            safeJson(r.missing_fields, null),
            r.evaluation_source ?? null,
            safeTimestamp(r.recorded_at) || new Date().toISOString(),
          ]
        );
      }

      for (const r of sourceRows.appointments) {
        await client.query(
          `INSERT INTO public.appointments (id, patient_id, doctor_id, appointment_date, reason, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.patient_id,
            r.doctor_id,
            safeTimestamp(r.appointment_date) || new Date().toISOString(),
            r.reason ?? null,
            r.status || "pending",
            safeTimestamp(r.created_at) || new Date().toISOString(),
          ]
        );
      }

      for (const r of sourceRows.fhir_observations) {
        await client.query(
          `INSERT INTO public.fhir_observations (id, patient_id, resource_type, fhir_resource, created_at)
           VALUES ($1, $2, $3, $4::jsonb, $5)
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.patient_id,
            r.resource_type,
            safeJson(r.fhir_resource, "{}"),
            safeTimestamp(r.created_at) || new Date().toISOString(),
          ]
        );
      }

      for (const r of sourceRows.clinical_notes) {
        await client.query(
          `INSERT INTO public.clinical_notes (id, patient_id, doctor_id, doctor_name, note, recommendation, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.patient_id,
            r.doctor_id,
            r.doctor_name,
            r.note,
            r.recommendation || "",
            safeTimestamp(r.created_at) || new Date().toISOString(),
          ]
        );
      }

      let migratedFiles = 0;
      let skippedFiles = 0;
      for (const r of sourceRows.lab_reports) {
        let nextFilePath: string | null = r.report_file_path ?? null;
        let nextFileData: string | null = r.report_file_data ?? null;

        if (isStorageConfigured()) {
          if (r.report_file_path) {
            const diskPath = path.join(UPLOADS_DIR, path.basename(String(r.report_file_path)));
            if (fs.existsSync(diskPath)) {
              const buffer = fs.readFileSync(diskPath);
              const uploaded = await uploadReportToSupabase(
                r.patient_id,
                r.id,
                r.report_file_name || path.basename(diskPath),
                buffer
              );
              nextFilePath = uploaded.objectPath;
              nextFileData = `/api/lab-reports/${encodeURIComponent(r.id)}/file`;
              migratedFiles += 1;
            }
          } else if (typeof r.report_file_data === "string" && r.report_file_data.startsWith("data:")) {
            const uploaded = await uploadReportToSupabase(
              r.patient_id,
              r.id,
              r.report_file_name || "lab_report.pdf",
              r.report_file_data
            );
            nextFilePath = uploaded.objectPath;
            nextFileData = `/api/lab-reports/${encodeURIComponent(r.id)}/file`;
            migratedFiles += 1;
          }
        } else if (r.report_file_path || (typeof r.report_file_data === "string" && r.report_file_data.startsWith("data:"))) {
          skippedFiles += 1;
        }

        await client.query(
          `INSERT INTO public.lab_reports (
            id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category,
            priority, status, notes, result_summary, result_values, report_file_name,
            report_file_path, report_file_data, requested_at, completed_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15, $16, $17)
          ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.patient_id,
            r.patient_name,
            r.doctor_id,
            r.doctor_name,
            r.test_name,
            r.test_category,
            r.priority || "routine",
            r.status || "pending",
            r.notes ?? null,
            r.result_summary ?? null,
            safeJson(r.result_values, null),
            r.report_file_name ?? null,
            nextFilePath,
            nextFileData,
            safeTimestamp(r.requested_at) || new Date().toISOString(),
            safeTimestamp(r.completed_at),
          ]
        );
      }

      for (const r of sourceRows.ml_predictions) {
        await client.query(
          `INSERT INTO public.ml_predictions (
            id, patient_id, condition, model_name, inputs, prediction, probability, risk, message, source, created_at
          ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11)
          ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.patient_id,
            r.condition,
            r.model_name,
            safeJson(r.inputs, "{}"),
            Number(r.prediction),
            r.probability !== null && r.probability !== undefined ? Number(r.probability) : null,
            r.risk,
            r.message ?? null,
            r.source || "python_ml_service",
            safeTimestamp(r.created_at) || new Date().toISOString(),
          ]
        );
      }

      await client.query("COMMIT");
      console.log(`Transaction committed. Storage files migrated: ${migratedFiles}, skipped (storage unconfigured): ${skippedFiles}.`);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    console.log("\nDestination Supabase PostgreSQL row counts:");
    for (const table of TABLE_ORDER) {
      const res = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM public.${table}`);
      const destCount = Number(res.rows[0]?.cnt || 0);
      const srcCount = sourceCounts[table];
      const matchNote = destCount >= srcCount ? "OK" : "MISMATCH";
      console.log(`  - ${table}: source=${srcCount}, destination=${destCount} [${matchNote}]`);
    }

    console.log("\nMigration complete. Original SQLite DB and backup were preserved untouched.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
