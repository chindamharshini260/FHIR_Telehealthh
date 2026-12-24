-- ============================================================================
-- FHIR Telehealth — Supabase PostgreSQL Initial Schema, RLS & Private Storage
-- ============================================================================
-- Safe to run multiple times (idempotent).
-- Architecture:
--   • The Express backend connects to Supabase PostgreSQL via DATABASE_URL
--     (server-side only, SSL enabled) and enforces bcrypt + HMAC-signed
--     HttpOnly cookie / Bearer token authentication and RBAC.
--   • Row Level Security (RLS) is ENABLED on every table with default-deny
--     for Supabase `anon` and `authenticated` roles so direct PostgREST access
--     cannot expose PHI. Full access is restricted to `service_role` and the
--     backend's server-side PostgreSQL connection role.
--   • Lab report uploads are stored in the private `medical-documents` bucket
--     in Supabase Storage (server-side access via SUPABASE_SERVICE_ROLE_KEY).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'patient' CHECK (role IN ('patient', 'doctor', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.password_resets (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.patient_profiles (
  patient_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  has_no_diagnosed_conditions BOOLEAN NOT NULL DEFAULT FALSE,
  demographics JSONB NOT NULL DEFAULT '{}'::jsonb,
  general_notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.doctor_profiles (
  doctor_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  specialty TEXT,
  license_number TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.patient_conditions (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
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
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  condition TEXT NOT NULL,
  readings JSONB NOT NULL DEFAULT '{}'::jsonb,
  risk_level TEXT,
  risk_summary TEXT,
  missing_fields JSONB,
  evaluation_source TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.appointments (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  appointment_date TIMESTAMPTZ NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'cancelled', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.fhir_observations (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL,
  fhir_resource JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.clinical_notes (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  doctor_name TEXT NOT NULL,
  note TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.lab_reports (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  patient_name TEXT NOT NULL,
  doctor_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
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
  patient_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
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

-- ----------------------------------------------------------------------------
-- 2. Indexes & Integrity Constraints
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON public.users(LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_admin ON public.users(role) WHERE role = 'admin';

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

-- ----------------------------------------------------------------------------
-- 3. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
-- Default-deny all direct client/anon PostgREST access.
-- Backend server-side queries run as the privileged PostgreSQL role or
-- Supabase `service_role`, enforcing application RBAC before every query.

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_conditions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fhir_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ml_predictions ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
  all_tables TEXT[] := ARRAY[
    'users',
    'password_resets',
    'patient_profiles',
    'doctor_profiles',
    'patient_conditions',
    'health_readings',
    'appointments',
    'fhir_observations',
    'clinical_notes',
    'lab_reports',
    'ml_predictions'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS service_role_full_access ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY service_role_full_access ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      tbl
    );
    -- Explicit deny for anon and unmapped direct JWT clients
    EXECUTE format('DROP POLICY IF EXISTS deny_anon_access ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY deny_anon_access ON public.%I FOR ALL TO anon USING (false) WITH CHECK (false)',
      tbl
    );
  END LOOP;
END $$;

-- Defense-in-depth SQL revoke for PostgREST anon role
REVOKE ALL ON TABLE
  public.users,
  public.password_resets,
  public.patient_profiles,
  public.doctor_profiles,
  public.patient_conditions,
  public.health_readings,
  public.appointments,
  public.fhir_observations,
  public.clinical_notes,
  public.lab_reports,
  public.ml_predictions
FROM anon;

-- ----------------------------------------------------------------------------
-- 4. Private Supabase Storage Bucket for Lab Reports & Medical Documents
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'medical-documents',
  'medical-documents',
  false,
  8388608,
  ARRAY[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'text/plain',
    'text/csv',
    'application/json'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "medical_documents_service_role_all" ON storage.objects;
CREATE POLICY "medical_documents_service_role_all"
  ON storage.objects
  FOR ALL
  TO service_role
  USING (bucket_id = 'medical-documents')
  WITH CHECK (bucket_id = 'medical-documents');

DROP POLICY IF EXISTS "medical_documents_deny_public" ON storage.objects;
CREATE POLICY "medical_documents_deny_public"
  ON storage.objects
  FOR ALL
  TO anon
  USING (false)
  WITH CHECK (false);
