import { closeDatabase, initializeDatabase, runInTransaction } from "../config/db.js";
import { env } from "../config/env.js";
import { saveUploadedReportFile } from "../utils/fileStorage.js";

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toJsonString(val: unknown, fallback: string): string {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") return val;
  return JSON.stringify(val);
}

async function main() {
  const sourceUrl = (process.env.SOURCE_DATABASE_URL || process.env.DATABASE_URL || "").trim();
  if (!sourceUrl) {
    console.error(
      "Missing SOURCE_DATABASE_URL (or DATABASE_URL). Provide a PostgreSQL connection string to transfer existing records into SQLite."
    );
    process.exit(1);
  }

  let pgModule: any;
  try {
    const pgPackageName = "pg";
    pgModule = await import(pgPackageName);
  } catch {
    console.error(
      "Optional 'pg' package is not installed. Run `npm install --no-save pg` temporarily before running migrate:pg-to-sqlite."
    );
    process.exit(1);
  }

  const Pool = pgModule.Pool || pgModule.default?.Pool;
  const pool = new Pool({
    connectionString: sourceUrl,
    ssl: sourceUrl.includes("localhost") || sourceUrl.includes("127.0.0.1")
      ? false
      : { rejectUnauthorized: false },
  });

  try {
    await pool.query("SELECT 1");
  } catch (err: any) {
    console.error("Failed to connect to source PostgreSQL database:", err?.message || err);
    await pool.end().catch(() => {});
    process.exit(1);
  }

  await initializeDatabase();

  const counts: Record<string, number> = {};

  try {
    const users = (await pool.query("SELECT * FROM users")).rows;
    const profiles = (await pool.query("SELECT * FROM patient_profiles")).rows;
    const conditions = (await pool.query("SELECT * FROM patient_conditions")).rows;
    const readings = (await pool.query("SELECT * FROM health_readings")).rows;
    const appointments = (await pool.query("SELECT * FROM appointments")).rows;
    const observations = (await pool.query("SELECT * FROM fhir_observations")).rows;
    const notes = (await pool.query("SELECT * FROM clinical_notes")).rows;
    const labReports = (await pool.query("SELECT * FROM lab_reports")).rows;
    const mlPredictions = (await pool.query("SELECT * FROM ml_predictions")).rows;

    runInTransaction((db) => {
      const insertUser = db.prepare(`
        INSERT INTO users (id, name, email, password_hash, role, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          email = excluded.email,
          password_hash = excluded.password_hash,
          role = excluded.role
      `);
      for (const u of users) {
        insertUser.run(
          String(u.id),
          String(u.name),
          String(u.email).toLowerCase(),
          String(u.password_hash),
          String(u.role || "patient"),
          toIsoString(u.created_at)
        );
      }
      counts.users = users.length;

      const insertProfile = db.prepare(`
        INSERT INTO patient_profiles (
          patient_id, onboarding_completed, has_no_diagnosed_conditions, demographics, general_notes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(patient_id) DO UPDATE SET
          onboarding_completed = excluded.onboarding_completed,
          has_no_diagnosed_conditions = excluded.has_no_diagnosed_conditions,
          demographics = excluded.demographics,
          general_notes = excluded.general_notes,
          updated_at = excluded.updated_at
      `);
      for (const p of profiles) {
        insertProfile.run(
          String(p.patient_id),
          p.onboarding_completed ? 1 : 0,
          p.has_no_diagnosed_conditions ? 1 : 0,
          toJsonString(p.demographics, "{}"),
          p.general_notes ?? null,
          toIsoString(p.updated_at)
        );
      }
      counts.patient_profiles = profiles.length;

      const insertCond = db.prepare(`
        INSERT INTO patient_conditions (
          id, patient_id, condition, ml_profile, source, verification_status,
          condition_details, diagnosed_notes, verified_by, verified_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);
      for (const c of conditions) {
        insertCond.run(
          String(c.id),
          String(c.patient_id),
          String(c.condition),
          c.ml_profile ? toJsonString(c.ml_profile, "{}") : null,
          String(c.source || "patient_reported"),
          String(c.verification_status || "patient_reported"),
          c.condition_details ? toJsonString(c.condition_details, "{}") : null,
          c.diagnosed_notes ?? null,
          c.verified_by ?? null,
          c.verified_at ? toIsoString(c.verified_at) : null,
          toIsoString(c.created_at)
        );
      }
      counts.patient_conditions = conditions.length;

      const insertReading = db.prepare(`
        INSERT INTO health_readings (
          id, patient_id, condition, readings, risk_level, risk_summary, missing_fields, evaluation_source, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);
      for (const r of readings) {
        insertReading.run(
          String(r.id),
          String(r.patient_id),
          String(r.condition),
          toJsonString(r.readings, "{}"),
          r.risk_level ?? null,
          r.risk_summary ?? null,
          r.missing_fields ? toJsonString(r.missing_fields, "[]") : null,
          r.evaluation_source ?? null,
          toIsoString(r.recorded_at)
        );
      }
      counts.health_readings = readings.length;

      const insertApt = db.prepare(`
        INSERT INTO appointments (id, patient_id, doctor_id, appointment_date, reason, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);
      for (const a of appointments) {
        insertApt.run(
          String(a.id),
          String(a.patient_id),
          String(a.doctor_id),
          String(a.appointment_date),
          a.reason ?? null,
          String(a.status || "pending"),
          toIsoString(a.created_at)
        );
      }
      counts.appointments = appointments.length;

      const insertObs = db.prepare(`
        INSERT INTO fhir_observations (id, patient_id, resource_type, fhir_resource, created_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);
      for (const o of observations) {
        insertObs.run(
          String(o.id),
          String(o.patient_id),
          String(o.resource_type),
          toJsonString(o.fhir_resource, "{}"),
          toIsoString(o.created_at)
        );
      }
      counts.fhir_observations = observations.length;

      const insertNote = db.prepare(`
        INSERT INTO clinical_notes (id, patient_id, doctor_id, doctor_name, note, recommendation, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);
      for (const n of notes) {
        insertNote.run(
          String(n.id),
          String(n.patient_id),
          String(n.doctor_id),
          String(n.doctor_name),
          String(n.note),
          String(n.recommendation),
          toIsoString(n.created_at)
        );
      }
      counts.clinical_notes = notes.length;

      const insertLab = db.prepare(`
        INSERT INTO lab_reports (
          id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category,
          priority, status, notes, result_summary, result_values, report_file_name,
          report_file_path, report_file_data, requested_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);
      for (const l of labReports) {
        let storedPath: string | null = l.report_file_path ?? null;
        let storedUrl: string | null = l.report_file_data ?? null;
        let storedName: string | null = l.report_file_name ?? null;

        if (!storedPath && typeof l.report_file_data === "string" && l.report_file_data.startsWith("data:")) {
          const saved = saveUploadedReportFile(
            String(l.id),
            storedName || "lab_report.pdf",
            l.report_file_data
          );
          storedPath = saved.storedFileName;
          storedName = saved.originalFileName;
          storedUrl = `/api/lab-reports/${encodeURIComponent(String(l.id))}/file`;
        }

        insertLab.run(
          String(l.id),
          String(l.patient_id),
          String(l.patient_name),
          String(l.doctor_id),
          String(l.doctor_name),
          String(l.test_name),
          String(l.test_category || "Clinical Laboratory"),
          String(l.priority || "routine"),
          String(l.status || "pending"),
          l.notes ?? null,
          l.result_summary ?? null,
          l.result_values ? toJsonString(l.result_values, "{}") : null,
          storedName,
          storedPath,
          storedUrl,
          toIsoString(l.requested_at),
          l.completed_at ? toIsoString(l.completed_at) : null
        );
      }
      counts.lab_reports = labReports.length;

      const insertMl = db.prepare(`
        INSERT INTO ml_predictions (
          id, patient_id, condition, model_name, inputs, prediction, probability, risk, message, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING
      `);
      for (const m of mlPredictions) {
        insertMl.run(
          String(m.id),
          String(m.patient_id),
          String(m.condition),
          String(m.model_name),
          toJsonString(m.inputs, "{}"),
          Number(m.prediction),
          m.probability !== null && m.probability !== undefined ? Number(m.probability) : null,
          String(m.risk),
          m.message ?? null,
          String(m.source || "python_ml_service"),
          toIsoString(m.created_at)
        );
      }
      counts.ml_predictions = mlPredictions.length;
    });

    console.log(`PG -> SQLite migration completed (${env.databasePath}):`, counts);
  } finally {
    await pool.end().catch(() => {});
    closeDatabase();
  }
}

main().catch((err) => {
  console.error("Migration script failed:", err);
  process.exit(1);
});
