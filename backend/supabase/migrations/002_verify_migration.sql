-- ============================================================================
-- FHIR Telehealth — Supabase PostgreSQL Post-Migration Verification Queries
-- ============================================================================

-- 1. Row counts across all application tables
SELECT 'users' AS table_name, COUNT(*) AS row_count FROM public.users
UNION ALL SELECT 'password_resets', COUNT(*) FROM public.password_resets
UNION ALL SELECT 'patient_profiles', COUNT(*) FROM public.patient_profiles
UNION ALL SELECT 'doctor_profiles', COUNT(*) FROM public.doctor_profiles
UNION ALL SELECT 'patient_conditions', COUNT(*) FROM public.patient_conditions
UNION ALL SELECT 'health_readings', COUNT(*) FROM public.health_readings
UNION ALL SELECT 'appointments', COUNT(*) FROM public.appointments
UNION ALL SELECT 'fhir_observations', COUNT(*) FROM public.fhir_observations
UNION ALL SELECT 'clinical_notes', COUNT(*) FROM public.clinical_notes
UNION ALL SELECT 'lab_reports', COUNT(*) FROM public.lab_reports
UNION ALL SELECT 'ml_predictions', COUNT(*) FROM public.ml_predictions
ORDER BY table_name;

-- 2. Verify Row Level Security (RLS) is enabled on every public app table
SELECT
  tablename,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'users', 'password_resets', 'patient_profiles', 'doctor_profiles',
    'patient_conditions', 'health_readings', 'appointments',
    'fhir_observations', 'clinical_notes', 'lab_reports', 'ml_predictions'
  )
ORDER BY tablename;

-- 3. Verify private Storage bucket exists and is NOT public
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'medical-documents';

-- 4. Verify zero duplicate emails (case-insensitive) and at most 1 admin
SELECT LOWER(email) AS email_lower, COUNT(*) AS duplicates
FROM public.users
GROUP BY LOWER(email)
HAVING COUNT(*) > 1;

SELECT role, COUNT(*) AS admin_count
FROM public.users
WHERE role = 'admin'
GROUP BY role;

-- 5. Verify zero orphan foreign keys
SELECT 'patient_profiles' AS child_table, COUNT(*) AS orphans
FROM public.patient_profiles p LEFT JOIN public.users u ON u.id = p.patient_id WHERE u.id IS NULL
UNION ALL
SELECT 'doctor_profiles', COUNT(*)
FROM public.doctor_profiles d LEFT JOIN public.users u ON u.id = d.doctor_id WHERE u.id IS NULL
UNION ALL
SELECT 'patient_conditions', COUNT(*)
FROM public.patient_conditions c LEFT JOIN public.users u ON u.id = c.patient_id WHERE u.id IS NULL
UNION ALL
SELECT 'health_readings', COUNT(*)
FROM public.health_readings h LEFT JOIN public.users u ON u.id = h.patient_id WHERE u.id IS NULL
UNION ALL
SELECT 'appointments_patient', COUNT(*)
FROM public.appointments a LEFT JOIN public.users u ON u.id = a.patient_id WHERE u.id IS NULL
UNION ALL
SELECT 'appointments_doctor', COUNT(*)
FROM public.appointments a LEFT JOIN public.users u ON u.id = a.doctor_id WHERE u.id IS NULL
UNION ALL
SELECT 'fhir_observations', COUNT(*)
FROM public.fhir_observations f LEFT JOIN public.users u ON u.id = f.patient_id WHERE u.id IS NULL
UNION ALL
SELECT 'clinical_notes', COUNT(*)
FROM public.clinical_notes n LEFT JOIN public.users u ON u.id = n.patient_id WHERE u.id IS NULL
UNION ALL
SELECT 'lab_reports', COUNT(*)
FROM public.lab_reports l LEFT JOIN public.users u ON u.id = l.patient_id WHERE u.id IS NULL
UNION ALL
SELECT 'ml_predictions', COUNT(*)
FROM public.ml_predictions m LEFT JOIN public.users u ON u.id = m.patient_id WHERE u.id IS NULL;
