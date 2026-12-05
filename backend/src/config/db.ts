import bcrypt from "bcryptjs";
import { Pool } from "pg";
import { env } from "./env.js";

let pool: Pool | null = null;
let useMockDb = false;

if (env.databaseUrl) {
  try {
    pool = new Pool({ connectionString: env.databaseUrl });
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
    `);

    const labUser = await pool.query("SELECT id FROM users WHERE LOWER(email) = 'lab@test.com' LIMIT 1");
    if (labUser.rows.length === 0) {
      const hash = await bcrypt.hash("password", 10);
      await pool.query(
        "INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)",
        ["Maya Patel, CLS", "lab@test.com", hash, "lab_technician"]
      );
    }

    const labCount = await pool.query("SELECT COUNT(*)::int AS cnt FROM lab_reports");
    if (labCount.rows[0]?.cnt === 0) {
      const patRes = await pool.query(
        "SELECT id, name FROM users WHERE role = 'patient' ORDER BY created_at ASC LIMIT 2"
      );
      const docRes = await pool.query(
        "SELECT id, name FROM users WHERE role = 'doctor' ORDER BY created_at ASC LIMIT 1"
      );
      if (patRes.rows.length > 0 && docRes.rows.length > 0) {
        const p1 = patRes.rows[0];
        const p2 = patRes.rows[1] || patRes.rows[0];
        const doc = docRes.rows[0];
        await pool.query(
          `INSERT INTO lab_reports (id, patient_id, patient_name, doctor_id, doctor_name, test_name, test_category, priority, status, notes, result_summary, result_values, requested_at, completed_at)
           VALUES
           ($1, $2, $3, $4, $5, 'HbA1c & Fasting Lipid Panel', 'Endocrinology / Metabolic', 'routine', 'pending', 'Patient fasting 10 hours prior to venous draw.', NULL, NULL, NOW() - INTERVAL '18 hours', NULL),
           ($6, $7, $8, $4, $5, 'Comprehensive Metabolic Panel (CMP) + eGFR', 'Renal & Electrolytes', 'urgent', 'in_progress', 'Assess renal clearance and baseline serum creatinine.', NULL, NULL, NOW() - INTERVAL '8 hours', NULL),
           ($9, $2, $3, $4, $5, 'Thyroid Stimulating Hormone (TSH, Free T4)', 'Endocrinology', 'routine', 'completed', 'Baseline thyroid screening.', 'Within normal euthyroid reference limits.', '{"TSH":"2.14 mIU/L","FreeT4":"1.18 ng/dL"}'::jsonb, NOW() - INTERVAL '6 days', NOW() - INTERVAL '5 days')
           ON CONFLICT (id) DO NOTHING`,
          [
            "lab-rep-seed-1",
            String(p1.id),
            p1.name,
            String(doc.id),
            doc.name,
            "lab-rep-seed-2",
            String(p2.id),
            p2.name,
            "lab-rep-seed-3",
          ]
        );
      }
    }
  } catch (err) {
    console.warn("Could not ensure extra PG tables:", err);
  }
}
