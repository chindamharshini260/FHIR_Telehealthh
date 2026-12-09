import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  Calendar,
  CheckCircle2,
  Code2,
  FlaskConical,
  Search,
  Send,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  checkDiabetesMlReadiness,
  checkHeartDiseaseUciReadiness,
  checkHypertensionMlReadiness,
  getConditionName,
  getRoleHomeRoute,
  getVitalLabel,
  getVitalUnit,
  resolveReadingRisk,
  type RiskLevel,
} from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";
import {
  fetchDoctorPatients,
  fetchPatientProfile,
  verifyCondition,
  type DoctorPatientSummary,
  type PatientDemographics,
  type PatientProfileBundle,
} from "../services/profileService";
import {
  fetchMlHistory,
  runMlAssessment,
  type MLPredictionHistoryItem,
  type MlEndpoint,
} from "../services/mlService";

type HealthRecord = {
  id: string;
  patient_id: string;
  patient_name: string;
  condition: string;
  readings: Record<string, string | number>;
  ml_profile?: Record<string, string | number> | null;
  demographics?: PatientDemographics | null;
  risk_level?: RiskLevel | null;
  risk_summary?: string | null;
  recorded_at: string;
};

type FHIRRecord = {
  id: string;
  patient_id: string;
  resource_type: string;
  fhir_resource: unknown;
  created_at: string;
};

type ClinicalNote = {
  id: string;
  patient_id: string;
  doctor_name: string;
  note: string;
  recommendation: string;
  created_at: string;
};

type MLResult = {
  disease: string;
  prediction: number | null;
  probability: number | null;
  ml_probability?: number | null;
  ml_risk?: string;
  guideline_risk?: string;
  guideline_name?: string;
  guideline_stage?: string;
  risk: string;
  conflict_resolved?: boolean;
  conflict_reason?: string | null;
  assessment_mode?: string;
  imputed_optional_fields?: string[];
  recommendations?: string[];
  model?: string;
  message?: string;
  disclaimer?: string;
  source?: string;
};

function DoctorDashboard() {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();
  const { showToast } = useToast();

  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [doctorPatients, setDoctorPatients] = useState<DoctorPatientSummary[]>([]);
  const [selectedProfileBundle, setSelectedProfileBundle] =
    useState<PatientProfileBundle | null>(null);
  const [selectedMlHistory, setSelectedMlHistory] = useState<MLPredictionHistoryItem[]>([]);
  const [profileLoading, setProfileLoading] = useState(false);
  const [verifyingConditionId, setVerifyingConditionId] = useState<string | null>(null);

  const [fhirRecords, setFhirRecords] = useState<FHIRRecord[]>([]);
  const [notes, setNotes] = useState<ClinicalNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [fhirLoading, setFhirLoading] = useState(false);

  // Filters & search
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPatient, setSelectedPatient] = useState("all");
  const [selectedCondition, setSelectedCondition] = useState("all");

  // ML Assessments
  const [mlResult, setMlResult] = useState<MLResult | null>(null);
  const [mlLoading, setMlLoading] = useState(false);
  const [mlResultRecordId, setMlResultRecordId] = useState<string | null>(null);

  const [hypertensionMlResult, setHypertensionMlResult] = useState<MLResult | null>(null);
  const [hypertensionMlLoading, setHypertensionMlLoading] = useState(false);
  const [hypertensionMlResultRecordId, setHypertensionMlResultRecordId] = useState<string | null>(null);

  const [diabetesMlResult, setDiabetesMlResult] = useState<MLResult | null>(null);
  const [diabetesMlLoading, setDiabetesMlLoading] = useState(false);
  const [diabetesMlResultRecordId, setDiabetesMlResultRecordId] = useState<string | null>(null);

  const [conditionAssessments, setConditionAssessments] = useState<
    Record<string, { recordId: string; result: MLResult }>
  >({});
  const [conditionLoadingKey, setConditionLoadingKey] = useState<string | null>(null);

  // UCI Heart Disease Workup Modal (only prompted when real stress-test metrics are absent)
  const [uciModalRecord, setUciModalRecord] = useState<HealthRecord | null>(null);
  const [uciForm, setUciForm] = useState<Record<string, string>>({
    age: "",
    sex: "",
    cp: "",
    trestbps: "",
    chol: "",
    fbs: "",
    restecg: "",
    thalach: "",
    exang: "",
    oldpeak: "",
    slope: "",
    ca: "",
    thal: "",
  });

  // Clinical Note Form
  const [notePatientId, setNotePatientId] = useState("");
  const [noteText, setNoteText] = useState("");
  const [recommendationText, setRecommendationText] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  // Lab Order Modal
  const [labModalOpen, setLabModalOpen] = useState(false);
  const [labPatientId, setLabPatientId] = useState("");
  const [labTestName, setLabTestName] = useState("");
  const [labCategory, setLabCategory] = useState("Hematology & Chemistry");
  const [labPriority, setLabPriority] = useState<"routine" | "urgent">("routine");
  const [labNotes, setLabNotes] = useState("");
  const [submittingLab, setSubmittingLab] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/");
      return;
    }

    const userRole = (user.role || "").toLowerCase().trim();
    if (userRole !== "doctor") {
      navigate(getRoleHomeRoute(userRole, onboardingCompleted));
      return;
    }

    const loadAll = async () => {
      try {
        const [recRes, notesRes, rosterRes] = await Promise.all([
          apiFetch("/api/doctor/health-readings"),
          apiFetch("/api/clinical-notes"),
          fetchDoctorPatients().catch(() => [] as DoctorPatientSummary[]),
        ]);

        let loadedRecords: HealthRecord[] = [];
        if (recRes.ok) {
          loadedRecords = await parseJsonResponse(recRes);
          setRecords(loadedRecords);
        }
        if (notesRes.ok) {
          setNotes(await parseJsonResponse(notesRes));
        }
        setDoctorPatients(rosterRes);

        const defaultPatientId = rosterRes[0]?.id || loadedRecords[0]?.patient_id || "";
        if (defaultPatientId) {
          setNotePatientId((prev) => prev || defaultPatientId);
          setLabPatientId((prev) => prev || defaultPatientId);
        }
      } catch (error) {
        console.error("Doctor dashboard error:", error);
      } finally {
        setLoading(false);
      }
    };

    loadAll();
  }, [authLoading, navigate, onboardingCompleted, user]);

  useEffect(() => {
    if (selectedPatient === "all") {
      setSelectedProfileBundle(null);
      setSelectedMlHistory([]);
      return;
    }

    let cancelled = false;
    const loadSelectedPatientDetails = async () => {
      setProfileLoading(true);
      try {
        const [bundle, history] = await Promise.all([
          fetchPatientProfile(selectedPatient),
          fetchMlHistory(selectedPatient),
        ]);
        if (!cancelled) {
          setSelectedProfileBundle(bundle);
          setSelectedMlHistory(history);
        }
      } catch (error) {
        console.error("Selected patient profile load error:", error);
        if (!cancelled) {
          setSelectedProfileBundle(null);
          setSelectedMlHistory([]);
        }
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    };

    loadSelectedPatientDetails();
    return () => {
      cancelled = true;
    };
  }, [selectedPatient]);

  const handleVerifyCondition = async (
    conditionId: string,
    nextStatus: "doctor_verified" | "patient_reported"
  ) => {
    setVerifyingConditionId(conditionId);
    try {
      const updated = await verifyCondition(conditionId, nextStatus);
      setSelectedProfileBundle((prev) =>
        prev
          ? {
              ...prev,
              conditions: prev.conditions.map((c) =>
                c.id === conditionId
                  ? {
                      ...c,
                      verification_status: updated.verification_status || nextStatus,
                      verified_by: updated.verified_by || user?.id || null,
                      verified_at: updated.verified_at || new Date().toISOString(),
                    }
                  : c
              ),
            }
          : prev
      );
      setDoctorPatients((prev) =>
        prev.map((pat) => ({
          ...pat,
          conditions: pat.conditions.map((c) =>
            c.id === conditionId
              ? { ...c, verification_status: updated.verification_status || nextStatus }
              : c
          ),
        }))
      );
      showToast(
        nextStatus === "doctor_verified"
          ? "Condition marked as Doctor-Verified."
          : "Condition reverted to Patient-Reported.",
        "success"
      );
    } catch (error: any) {
      showToast(error?.message || "Failed to update verification status.", "error");
    } finally {
      setVerifyingConditionId(null);
    }
  };

  const fetchFHIRRecords = async () => {
    setFhirLoading(true);
    try {
      const response = await apiFetch("/api/fhir-observations");
      const data = await parseJsonResponse(response);
      if (!response.ok) {
        showToast(data.message || "Failed to fetch FHIR records.", "error");
        return;
      }
      setFhirRecords(data);
      showToast(`Loaded ${data.length} FHIR resources.`, "info");
    } catch (error) {
      console.error("FHIR fetch error:", error);
      showToast("Unable to fetch FHIR records.", "error");
    } finally {
      setFhirLoading(false);
    }
  };

  const getPatientDemoAndConditions = (record: HealthRecord) => {
    const rosterPatient = doctorPatients.find((p) => p.id === record.patient_id);
    const demo =
      record.demographics ||
      rosterPatient?.profile?.demographics ||
      (selectedPatient === record.patient_id
        ? selectedProfileBundle?.profile?.demographics
        : undefined);
    const patientRecords = records.filter((r) => r.patient_id === record.patient_id);
    const condObjs =
      rosterPatient?.conditions ||
      (selectedPatient === record.patient_id ? selectedProfileBundle?.conditions : []) ||
      [];
    return { demo, patientRecords, condObjs };
  };

  // ML Prediction Handlers (zero synthetic defaults; require real patient measurements)
  const predictHeartDisease = async (record: HealthRecord) => {
    const { demo } = getPatientDemoAndConditions(record);
    const readiness = checkHeartDiseaseUciReadiness(
      record.patient_id,
      demo,
      record.readings || {}
    );

    if (!readiness.ready || !readiness.payload) {
      const r = record.readings || {};
      const resolvedAge = r.age ?? demo?.age ?? "";
      const resolvedSex =
        r.sex !== undefined
          ? String(r.sex)
          : demo?.biological_sex === "Male"
          ? "1"
          : demo?.biological_sex === "Female"
          ? "0"
          : "";
      const resolvedBp = r.trestbps ?? r.systolic ?? "";

      setUciForm({
        age: resolvedAge !== "" && resolvedAge !== null ? String(resolvedAge) : "",
        sex: resolvedSex,
        cp: r.cp !== undefined ? String(r.cp) : "",
        trestbps: resolvedBp !== "" && resolvedBp !== null ? String(resolvedBp) : "",
        chol: r.chol !== undefined ? String(r.chol) : "",
        fbs: r.fbs !== undefined ? String(r.fbs) : "",
        restecg: r.restecg !== undefined ? String(r.restecg) : "",
        thalach: r.thalach !== undefined ? String(r.thalach) : "",
        exang: r.exang !== undefined ? String(r.exang) : "",
        oldpeak: r.oldpeak !== undefined ? String(r.oldpeak) : "",
        slope: r.slope !== undefined ? String(r.slope) : "",
        ca: r.ca !== undefined ? String(r.ca) : "",
        thal: r.thal !== undefined ? String(r.thal) : "",
      });
      setUciModalRecord(record);
      return;
    }

    try {
      setMlLoading(true);
      setMlResult(null);
      const data = await runMlAssessment("/api/ml/heart-disease", readiness.payload);
      setMlResult(data.prediction);
      setMlResultRecordId(record.id);
      if (data.savedRecord && selectedPatient === record.patient_id) {
        setSelectedMlHistory((prev) => [data.savedRecord!, ...prev]);
      }
    } catch (err: any) {
      showToast(err?.message || "Unable to calculate heart disease ML risk.", "error");
    } finally {
      setMlLoading(false);
    }
  };

  const submitUciHeartDiseaseAssessment = async (e: FormEvent) => {
    e.preventDefault();
    if (!uciModalRecord) return;

    const requiredKeys = [
      "age",
      "sex",
      "cp",
      "trestbps",
      "chol",
      "fbs",
      "restecg",
      "thalach",
      "exang",
      "oldpeak",
      "slope",
      "ca",
      "thal",
    ];
    const missing = requiredKeys.filter((k) => uciForm[k].trim() === "");
    if (missing.length > 0) {
      showToast(`Enter all required UCI cardiology inputs: ${missing.join(", ")}`, "error");
      return;
    }

    const payload: Record<string, any> = { patientId: uciModalRecord.patient_id };
    for (const k of requiredKeys) {
      payload[k] = Number(uciForm[k]);
    }

    try {
      setMlLoading(true);
      const data = await runMlAssessment("/api/ml/heart-disease", payload);
      setMlResult(data.prediction);
      setMlResultRecordId(uciModalRecord.id);
      if (data.savedRecord && selectedPatient === uciModalRecord.patient_id) {
        setSelectedMlHistory((prev) => [data.savedRecord!, ...prev]);
      }
      setUciModalRecord(null);
      showToast(`Heart Disease ML assessment completed (${data.prediction.risk} Risk).`, "success");
    } catch (err: any) {
      showToast(err?.message || "Unable to run Heart Disease ML assessment.", "error");
    } finally {
      setMlLoading(false);
    }
  };

  const runTelehealthCardiacTriage = async (record: HealthRecord) => {
    try {
      setMlLoading(true);
      const res = await apiFetch("/api/risk/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: record.patient_id,
          condition: "heart_disease",
          readings: record.readings || {},
          save: true,
        }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        throw new Error(data.message || "Telehealth triage failed");
      }
      setMlResult(data.prediction);
      setMlResultRecordId(record.id);
      if (data.savedRecord && selectedPatient === record.patient_id) {
        setSelectedMlHistory((prev) => [data.savedRecord, ...prev]);
      }
      setUciModalRecord(null);
      showToast(`Cardiac telemetry triage completed (${data.prediction.risk} Risk).`, "success");
    } catch (err: any) {
      showToast(err?.message || "Unable to evaluate cardiac telemetry.", "error");
    } finally {
      setMlLoading(false);
    }
  };

  const predictHypertension = async (record: HealthRecord) => {
    const { demo, patientRecords, condObjs } = getPatientDemoAndConditions(record);
    const hCond = condObjs.find((c) => c.condition.toLowerCase() === "hypertension");
    const readiness = checkHypertensionMlReadiness(
      record.patient_id,
      demo,
      [record, ...patientRecords.filter((r) => r.id !== record.id)],
      record.ml_profile || hCond?.ml_profile,
      condObjs.map((c) => c.condition)
    );

    if (!readiness.ready || !readiness.payload) {
      showToast(
        `Cannot run Hypertension ML without: ${readiness.missing.join(", ")}`,
        "error"
      );
      return;
    }

    try {
      setHypertensionMlLoading(true);
      setHypertensionMlResult(null);
      const data = await runMlAssessment("/api/ml/hypertension", readiness.payload);
      setHypertensionMlResult(data.prediction);
      setHypertensionMlResultRecordId(record.id);
      if (data.savedRecord && selectedPatient === record.patient_id) {
        setSelectedMlHistory((prev) => [data.savedRecord!, ...prev]);
      }
    } catch (err: any) {
      showToast(err?.message || "Unable to calculate hypertension ML risk.", "error");
    } finally {
      setHypertensionMlLoading(false);
    }
  };

  const predictDiabetes = async (record: HealthRecord) => {
    const { demo, patientRecords, condObjs } = getPatientDemoAndConditions(record);
    const readiness = checkDiabetesMlReadiness(
      record.patient_id,
      demo,
      [record, ...patientRecords.filter((r) => r.id !== record.id)],
      condObjs.map((c) => c.condition)
    );

    if (!readiness.ready || !readiness.payload) {
      showToast(
        `Cannot run Diabetes ML without: ${readiness.missing.join(", ")}`,
        "error"
      );
      return;
    }

    try {
      setDiabetesMlLoading(true);
      setDiabetesMlResult(null);
      const data = await runMlAssessment("/api/ml/diabetes", readiness.payload);
      setDiabetesMlResult(data.prediction);
      setDiabetesMlResultRecordId(record.id);
      if (data.savedRecord && selectedPatient === record.patient_id) {
        setSelectedMlHistory((prev) => [data.savedRecord!, ...prev]);
      }
    } catch (err: any) {
      showToast(err?.message || "Unable to calculate diabetes ML risk.", "error");
    } finally {
      setDiabetesMlLoading(false);
    }
  };

  const evaluateConditionEngine = async (record: HealthRecord, condKey: string) => {
    const endpointMap: Record<string, MlEndpoint> = {
      copd: "/api/ml/copd",
      asthma: "/api/ml/asthma",
      ckd: "/api/ml/ckd",
      obesity: "/api/ml/obesity",
      thyroid: "/api/ml/thyroid",
    };
    const endpoint = endpointMap[condKey];
    if (!endpoint) return;

    const { demo, condObjs } = getPatientDemoAndConditions(record);
    const matchingCond = condObjs.find((c) => c.condition.toLowerCase() === condKey);
    const payload: Record<string, any> = {
      patientId: record.patient_id,
      ...(matchingCond?.ml_profile || {}),
      ...(record.ml_profile || {}),
      ...(record.readings || {}),
    };
    if (condKey === "obesity" && !payload.bmi && demo?.weight_kg && demo?.height_cm) {
      payload.weight = payload.weight ?? demo.weight_kg;
      payload.height = payload.height ?? demo.height_cm;
    }

    setConditionLoadingKey(record.id);
    try {
      const data = await runMlAssessment(endpoint, payload);
      setConditionAssessments((prev) => ({
        ...prev,
        [condKey]: { recordId: record.id, result: data.prediction },
      }));
      if (data.savedRecord && selectedPatient === record.patient_id) {
        setSelectedMlHistory((prev) => [data.savedRecord!, ...prev]);
      }
    } catch (err: any) {
      showToast(err?.message || `Unable to evaluate ${getConditionName(condKey)} risk.`, "error");
    } finally {
      setConditionLoadingKey(null);
    }
  };

  const saveClinicalNote = async (e: FormEvent) => {
    e.preventDefault();
    const targetPatient = selectedPatient !== "all" ? selectedPatient : notePatientId;
    if (!targetPatient || !noteText.trim()) {
      showToast("Select a patient and enter a clinical observation.", "error");
      return;
    }

    setSavingNote(true);
    try {
      const res = await apiFetch("/api/clinical-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: targetPatient,
          doctorId: user?.id,
          doctorName: user?.name,
          note: noteText.trim(),
          recommendation: recommendationText.trim(),
        }),
      });
      if (!res.ok) {
        showToast("Failed to save clinical note.", "error");
        return;
      }
      const created = await parseJsonResponse(res);
      setNotes((prev) => [created, ...prev]);
      setNoteText("");
      setRecommendationText("");
      showToast("Clinical note and recommendation saved.", "success");
    } catch {
      showToast("Unable to save clinical note.", "error");
    } finally {
      setSavingNote(false);
    }
  };

  const submitLabOrder = async (e: FormEvent) => {
    e.preventDefault();
    const targetId = labPatientId || patients[0]?.id;
    const patObj = patients.find((p) => p.id === targetId);
    if (!targetId || !labTestName.trim()) {
      showToast("Select a patient and specify the diagnostic test.", "error");
      return;
    }

    setSubmittingLab(true);
    try {
      const res = await apiFetch("/api/lab-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: targetId,
          patientName: patObj?.name || "Patient",
          doctorId: user?.id,
          doctorName: user?.name,
          testName: labTestName.trim(),
          testCategory: labCategory,
          priority: labPriority,
          notes: labNotes.trim(),
        }),
      });
      if (!res.ok) {
        showToast("Unable to submit laboratory order.", "error");
        return;
      }
      showToast("Laboratory order recorded and shared with patient care team.", "success");
      setLabModalOpen(false);
      setLabTestName("");
      setLabNotes("");
    } catch {
      showToast("Network error ordering lab test.", "error");
    } finally {
      setSubmittingLab(false);
    }
  };

  const patients = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        latestRecord: HealthRecord | null;
        conditions: Set<string>;
        count: number;
        hasNoDiagnosed: boolean;
      }
    >();

    doctorPatients.forEach((p) => {
      const condSet = new Set<string>(p.conditions.map((c) => c.condition));
      map.set(p.id, {
        id: p.id,
        name: p.name,
        latestRecord: p.latestReading
          ? {
              id: p.latestReading.id,
              patient_id: p.id,
              patient_name: p.name,
              condition: p.latestReading.condition,
              readings: p.latestReading.readings,
              recorded_at: p.latestReading.recorded_at,
            }
          : null,
        conditions: condSet,
        count: p.readingCount,
        hasNoDiagnosed: p.profile?.has_no_diagnosed_conditions ?? false,
      });
    });

    records.forEach((record) => {
      const existing = map.get(record.patient_id);
      if (!existing) {
        map.set(record.patient_id, {
          id: record.patient_id,
          name: record.patient_name,
          latestRecord: record,
          conditions: new Set([record.condition]),
          count: 1,
          hasNoDiagnosed: false,
        });
      } else {
        if (!existing.latestRecord) {
          existing.latestRecord = record;
        }
        existing.conditions.add(record.condition);
        existing.count = Math.max(existing.count, 1);
      }
    });

    return Array.from(map.values());
  }, [doctorPatients, records]);

  const conditions = useMemo(() => {
    const set = new Set<string>(records.map((r) => r.condition));
    doctorPatients.forEach((p) => p.conditions.forEach((c) => set.add(c.condition)));
    return Array.from(set);
  }, [doctorPatients, records]);

  const filteredPatients = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return patients;
    return patients.filter(
      (p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    );
  }, [patients, searchQuery]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return records.filter((r) => {
      const patientMatch = selectedPatient === "all" || r.patient_id === selectedPatient;
      const conditionMatch = selectedCondition === "all" || r.condition === selectedCondition;
      const searchMatch =
        !q ||
        r.patient_name.toLowerCase().includes(q) ||
        r.patient_id.toLowerCase().includes(q) ||
        getConditionName(r.condition).toLowerCase().includes(q);
      return patientMatch && conditionMatch && searchMatch;
    });
  }, [records, selectedPatient, selectedCondition, searchQuery]);

  const highRiskRecords = useMemo(
    () => records.filter((r) => resolveReadingRisk(r) === "High").length,
    [records]
  );

  const chartData = useMemo(() => {
    return filteredRecords
      .filter((r) => r.readings?.systolic || r.readings?.glucose)
      .slice(0, 12)
      .reverse()
      .map((r) => ({
        date: new Date(r.recorded_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        patient: r.patient_name,
        systolic: r.readings?.systolic ? Number(r.readings.systolic) : null,
        diastolic: r.readings?.diastolic ? Number(r.readings.diastolic) : null,
        glucose: r.readings?.glucose ? Number(r.readings.glucose) : null,
      }));
  }, [filteredRecords]);

  const visibleNotes = useMemo(() => {
    if (selectedPatient === "all") return notes;
    return notes.filter((n) => n.patient_id === selectedPatient);
  }, [notes, selectedPatient]);

  const renderMlBox = (title: string, result: MLResult) => (
    <div className="mt-4 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-[#163B65]">
          <Activity className="h-4 w-4 text-[#2563EB]" />
          <span>{title}</span>
          {result.model && (
            <span className="rounded bg-white border border-[#BFDBFE] px-1.5 py-0.5 text-[10px] font-semibold text-[#0D9488]">
              {result.model}
            </span>
          )}
        </div>
        <StatusBadge status={result.risk} label={`${result.risk} Risk`} />
      </div>

      <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <div className="text-[11px] text-[#64748B]">Final Hybrid Tier</div>
          <div className="text-sm font-bold text-[#163B65]">{result.risk}</div>
        </div>
        <div>
          <div className="text-[11px] text-[#64748B]">ML Probability</div>
          <div className="text-sm font-bold text-[#163B65] font-mono tabular-nums">
            {result.ml_probability !== null && result.ml_probability !== undefined
              ? `${result.ml_probability}%`
              : result.probability !== null && result.probability !== undefined
              ? `${result.probability}%`
              : "Guideline Triage"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#64748B]">Guideline Stage</div>
          <div className="text-xs font-bold text-[#163B65]">
            {result.guideline_stage || result.guideline_risk || "—"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#64748B]">Classification</div>
          <div className="text-sm font-bold text-[#163B65]">
            {result.prediction === 1
              ? "Elevated"
              : result.prediction === 0
              ? "Baseline"
              : result.risk}
          </div>
        </div>
      </div>

      {result.conflict_resolved && result.conflict_reason && (
        <p className="mt-2.5 text-xs text-[#0F766E] bg-[#F0FDFA] border border-[#CCFBF1] rounded px-2.5 py-1.5">
          {result.conflict_reason}
        </p>
      )}
      {result.message && (
        <p className="mt-2.5 text-xs text-[#1E293B] leading-relaxed">{result.message}</p>
      )}
      {Array.isArray(result.imputed_optional_fields) && result.imputed_optional_fields.length > 0 && (
        <p className="mt-1.5 text-[11px] text-[#64748B]">
          Optional model features imputed via training median/mode:{" "}
          <span className="font-mono">{result.imputed_optional_fields.join(", ")}</span>
        </p>
      )}
      {Array.isArray(result.recommendations) && result.recommendations.length > 0 && (
        <ul className="mt-2.5 space-y-1 pt-2 border-t border-[#BFDBFE]/60">
          {result.recommendations.map((rec, idx) => (
            <li key={idx} className="text-xs text-[#1E293B] flex items-start gap-1.5">
              <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#2563EB] shrink-0" />
              <span>{rec}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-[#64748B]">
        {result.disclaimer ||
          "Clinical decision support only — final diagnostic judgment rests with the physician."}
      </p>
    </div>
  );

  return (
    <AppShell
      title="Doctor Workspace"
      subtitle="Patient telemetry, ML risk stratification, clinical notes, and HL7 FHIR interoperability."
      action={
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLabModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <FlaskConical className="h-4 w-4 text-[#0D9488]" />
            <span>Order Lab Test</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/doctor/appointments")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
          >
            <Calendar className="h-4 w-4" />
            <span>Appointments</span>
          </button>
        </div>
      }
    >
      {/* KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Total Health Records</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {records.length}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Synced vital observations</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Assigned Patients</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {patients.length}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Active remote monitoring</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Tracked Conditions</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {conditions.length}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Across cohort</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">High-Risk Readings</span>
          <div className="mt-2 text-2xl font-bold text-[#DC2626] font-mono tabular-nums">
            {highRiskRecords}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Flagged for clinical review</p>
        </div>
      </div>

      {/* Patient Search & Filters */}
      <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search patients by name, ID, or condition..."
            aria-label="Search patients"
            className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
          />
        </div>

        <select
          value={selectedPatient}
          onChange={(e) => {
            const val = e.target.value;
            setSelectedPatient(val);
            if (val !== "all") {
              setNotePatientId(val);
              setLabPatientId(val);
            }
          }}
          aria-label="Filter by patient"
          className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
        >
          <option value="all">All Patients ({patients.length})</option>
          {patients.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={selectedCondition}
          onChange={(e) => setSelectedCondition(e.target.value)}
          aria-label="Filter by condition"
          className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
        >
          <option value="all">All Conditions</option>
          {conditions.map((c) => (
            <option key={c} value={c}>
              {getConditionName(c)}
            </option>
          ))}
        </select>

        {(searchQuery || selectedPatient !== "all" || selectedCondition !== "all") && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setSelectedPatient("all");
              setSelectedCondition("all");
            }}
            className="rounded-lg border border-[#E2E8F0] px-3.5 py-2 text-xs font-semibold text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            Clear Filters
          </button>
        )}
      </section>

      {/* Patient Directory + Cohort Trend Chart */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Patient Roster */}
        <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-[#163B65]">Assigned Patients</h2>
            <span className="text-xs text-[#64748B] tabular-nums">{filteredPatients.length} shown</span>
          </div>

          {filteredPatients.length === 0 ? (
            <p className="text-xs text-[#64748B] py-6 text-center">No matching patients found.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {filteredPatients.map((p) => {
                const risk = p.latestRecord
                  ? resolveReadingRisk(p.latestRecord)
                  : "Monitoring";
                const isSelected = selectedPatient === p.id;
                const condSummary = p.hasNoDiagnosed
                  ? "General Wellness"
                  : p.conditions.size > 0
                  ? Array.from(p.conditions).map((c) => getConditionName(c)).join(", ")
                  : "Pending Onboarding";
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedPatient(isSelected ? "all" : p.id);
                      setNotePatientId(p.id);
                      setLabPatientId(p.id);
                    }}
                    className={`w-full text-left py-3 px-2.5 rounded-lg transition-colors flex items-center justify-between gap-3 ${
                      isSelected ? "bg-[#EFF6FF]" : "hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#163B65] truncate">{p.name}</div>
                      <div className="text-xs text-[#64748B] mt-0.5 truncate">
                        {condSummary} · {p.count} {p.count === 1 ? "log" : "logs"}
                      </div>
                    </div>
                    <StatusBadge status={risk} />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Patient Trend Chart */}
        <section className="lg:col-span-2 bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#163B65]">Clinical Vital Trends</h2>
              <p className="text-xs text-[#64748B]">
                {selectedPatient === "all"
                  ? "Cohort blood pressure & glucose timeline"
                  : `Showing readings for ${patients.find((p) => p.id === selectedPatient)?.name || selectedPatient}`}
              </p>
            </div>
          </div>

          {chartData.length < 2 ? (
            <div className="h-60 flex items-center justify-center bg-[#F8FAFC] rounded-lg text-xs text-[#64748B]">
              At least two BP or glucose records are needed to plot a trend line.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 16, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: "#64748B" }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: "#64748B" }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#E2E8F0",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Line type="monotone" dataKey="systolic" name="Systolic BP" stroke="#2563EB" strokeWidth={2.5} connectNulls dot={{ r: 3.5 }} />
                  <Line type="monotone" dataKey="diastolic" name="Diastolic BP" stroke="#0D9488" strokeWidth={2} connectNulls dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="glucose" name="Glucose" stroke="#F59E0B" strokeWidth={2} connectNulls dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Selected Patient Profile & Verification Panel */}
      {selectedPatient !== "all" && (
        <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
            <div className="flex items-center gap-2.5">
              <UserCheck className="h-5 w-5 text-[#2563EB]" />
              <div>
                <h2 className="text-base font-bold text-[#163B65]">
                  Patient Health Profile &amp; Condition Verification
                </h2>
                <p className="text-xs text-[#64748B]">
                  Review self-reported diagnoses from onboarding and confirm clinically verified conditions.
                </p>
              </div>
            </div>
            {selectedProfileBundle?.patient && (
              <span className="text-xs text-[#64748B]">
                {selectedProfileBundle.patient.name} ·{" "}
                <span className="font-mono">{selectedProfileBundle.patient.email}</span>
              </span>
            )}
          </div>

          {profileLoading ? (
            <div className="py-6 space-y-3">
              <div className="h-14 rounded-lg bg-[#F8FAFC] animate-pulse" />
              <div className="h-14 rounded-lg bg-[#F8FAFC] animate-pulse" />
            </div>
          ) : !selectedProfileBundle ? (
            <div className="py-6 text-xs text-[#64748B]">
              Unable to load detailed profile for this patient.
            </div>
          ) : (
            <div className="mt-4 space-y-5">
              {/* Demographics Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-[#64748B]">Age</div>
                  <div className="text-sm font-bold text-[#163B65] font-mono tabular-nums">
                    {selectedProfileBundle.profile.demographics?.age ?? "—"}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-[#64748B]">Biological Sex</div>
                  <div className="text-sm font-bold text-[#163B65]">
                    {selectedProfileBundle.profile.demographics?.biological_sex || "—"}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-[#64748B]">Smoking History</div>
                  <div className="text-sm font-bold text-[#163B65] capitalize">
                    {selectedProfileBundle.profile.demographics?.smoking_history || "—"}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-[#64748B]">Height</div>
                  <div className="text-sm font-bold text-[#163B65] font-mono tabular-nums">
                    {selectedProfileBundle.profile.demographics?.height_cm
                      ? `${selectedProfileBundle.profile.demographics.height_cm} cm`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <div className="text-[11px] text-[#64748B]">Weight</div>
                  <div className="text-sm font-bold text-[#163B65] font-mono tabular-nums">
                    {selectedProfileBundle.profile.demographics?.weight_kg
                      ? `${selectedProfileBundle.profile.demographics.weight_kg} kg`
                      : "—"}
                  </div>
                </div>
              </div>

              {/* Reported / Verified Conditions */}
              {selectedProfileBundle.profile.has_no_diagnosed_conditions ? (
                <div className="rounded-lg border border-[#CCFBF1] bg-[#F0FDFA] p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#163B65]">
                      No Diagnosed Chronic Condition Reported
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Patient is enrolled in general preventive wellness monitoring.
                    </p>
                  </div>
                  <StatusBadge status="completed" label="General Wellness" />
                </div>
              ) : selectedProfileBundle.conditions.length === 0 ? (
                <div className="rounded-lg bg-[#F8FAFC] p-4 text-xs text-[#64748B]">
                  Patient has not completed condition selection yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {selectedProfileBundle.conditions.map((cond) => {
                    const isVerified = cond.verification_status === "doctor_verified";
                    const details = cond.condition_details || {};
                    const detailEntries = Object.entries(details).filter(
                      ([k, v]) => k !== "custom_name" && v !== "" && v !== null && v !== undefined
                    );
                    return (
                      <div
                        key={cond.id}
                        className="rounded-xl border border-[#E2E8F0] p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-sm font-bold text-[#163B65]">
                              {getConditionName(cond.condition, cond.condition_details)}
                            </div>
                            <StatusBadge
                              status={isVerified ? "approved" : "pending"}
                              label={isVerified ? "Doctor-Verified" : "Patient-Reported"}
                            />
                          </div>

                          {cond.diagnosed_notes && (
                            <p className="mt-1.5 text-xs text-[#64748B]">
                              Patient notes: {cond.diagnosed_notes}
                            </p>
                          )}

                          {detailEntries.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#1E293B]">
                              {detailEntries.map(([k, v]) => (
                                <span key={k}>
                                  <span className="text-[#64748B] capitalize">
                                    {k.replace(/_/g, " ")}:
                                  </span>{" "}
                                  <strong className="font-medium">{String(v)}</strong>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
                          <span className="text-[11px] text-[#64748B]">
                            Source: {cond.source === "doctor_verified" ? "Clinician" : "Patient Onboarding"}
                          </span>
                          {isVerified ? (
                            <button
                              type="button"
                              disabled={verifyingConditionId === cond.id}
                              onClick={() => handleVerifyCondition(cond.id, "patient_reported")}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#64748B] hover:text-[#1E293B] disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                              <span>Verified</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={verifyingConditionId === cond.id}
                              onClick={() => handleVerifyCondition(cond.id, "doctor_verified")}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>
                                {verifyingConditionId === cond.id ? "Verifying..." : "Verify Condition"}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Saved ML Prediction History for Selected Patient */}
              {selectedMlHistory.length > 0 && (
                <div className="pt-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B] mb-2.5">
                    Saved ML Risk Stratification History
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {selectedMlHistory.slice(0, 6).map((item) => (
                      <div
                        key={item.id}
                        className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#163B65]">{item.model_name}</span>
                          <StatusBadge status={item.risk} label={`${item.risk} Risk`} />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-xs text-[#64748B]">
                          <span className="font-mono tabular-nums text-[#1E293B]">
                            {item.probability !== null && item.probability !== undefined
                              ? `Probability: ${item.probability}%`
                              : "Clinical Guideline Engine"}
                          </span>
                          <span className="tabular-nums">
                            {new Date(item.created_at).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Patient Health Records + ML Risk Stratification */}
      <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-base font-bold text-[#163B65]">Historical Readings &amp; ML Risk Triage</h2>
            <p className="text-xs text-[#64748B]">
              Run predictive risk stratification models on patient telemetry records.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#64748B] tabular-nums">
            {filteredRecords.length} records
          </span>
        </div>

        {loading ? (
          <div className="space-y-4">
            <div className="h-28 rounded-lg bg-[#F8FAFC] animate-pulse" />
            <div className="h-28 rounded-lg bg-[#F8FAFC] animate-pulse" />
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="py-10 text-center bg-[#F8FAFC] rounded-lg text-sm text-[#64748B]">
            No health records match your active search or filters.
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {filteredRecords.slice(0, 10).map((record) => {
              const risk = resolveReadingRisk(record);
              const lowerCond = record.condition.toLowerCase();
              const isClinicalEngineCondition = [
                "copd",
                "asthma",
                "ckd",
                "obesity",
                "thyroid",
              ].includes(lowerCond);
              const activeCondAssessment = conditionAssessments[lowerCond];

              return (
                <div key={record.id} className="py-5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-[#163B65]">{record.patient_name}</h3>
                        <span className="text-xs text-[#64748B] font-mono">{record.patient_id}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {getConditionName(record.condition)} ·{" "}
                        <span className="tabular-nums">
                          {new Date(record.recorded_at).toLocaleString()}
                        </span>
                      </p>
                      {record.risk_summary && (
                        <p className="mt-1 text-xs text-[#1E293B]">{record.risk_summary}</p>
                      )}
                    </div>
                    <StatusBadge
                      status={risk}
                      label={risk === "Incomplete" ? "Incomplete Data" : `${risk} Risk`}
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                    {Object.entries(record.readings || {}).map(([key, value]) => (
                      <div key={key} className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                        <div className="text-[11px] text-[#64748B]">{getVitalLabel(key)}</div>
                        <div className="text-sm font-bold text-[#1E293B] font-mono tabular-nums">
                          {String(value)}{" "}
                          <span className="text-[11px] font-normal text-[#64748B]">
                            {getVitalUnit(key)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* ML & Clinical Decision Engine Action Buttons */}
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    {lowerCond === "heart_disease" && (
                      <>
                        <button
                          type="button"
                          onClick={() => predictHeartDisease(record)}
                          disabled={mlLoading}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                        >
                          <Activity className="h-3.5 w-3.5" />
                          <span>{mlLoading ? "Analyzing..." : "Analyze Heart Disease Risk"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => runTelehealthCardiacTriage(record)}
                          disabled={mlLoading}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#163B65] hover:bg-[#F8FAFC] disabled:opacity-60"
                        >
                          <span>Run Telehealth Cardiac Triage</span>
                        </button>
                      </>
                    )}

                    {lowerCond === "hypertension" && (
                      <button
                        type="button"
                        onClick={() => predictHypertension(record)}
                        disabled={hypertensionMlLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                      >
                        <Activity className="h-3.5 w-3.5" />
                        <span>
                          {hypertensionMlLoading ? "Analyzing..." : "Analyze Hypertension Risk"}
                        </span>
                      </button>
                    )}

                    {lowerCond === "diabetes" && (
                      <button
                        type="button"
                        onClick={() => predictDiabetes(record)}
                        disabled={diabetesMlLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                      >
                        <Activity className="h-3.5 w-3.5" />
                        <span>
                          {diabetesMlLoading ? "Analyzing..." : "Analyze Diabetes Risk"}
                        </span>
                      </button>
                    )}

                    {isClinicalEngineCondition && (
                      <button
                        type="button"
                        onClick={() => evaluateConditionEngine(record, lowerCond)}
                        disabled={conditionLoadingKey === record.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                      >
                        <Activity className="h-3.5 w-3.5" />
                        <span>
                          {conditionLoadingKey === record.id
                            ? "Evaluating..."
                            : `Evaluate ${getConditionName(record.condition)} Risk`}
                        </span>
                      </button>
                    )}
                  </div>

                  {lowerCond === "heart_disease" &&
                    mlResult &&
                    mlResultRecordId === record.id &&
                    renderMlBox("Heart Disease Assessment", mlResult)}

                  {lowerCond === "hypertension" &&
                    hypertensionMlResult &&
                    hypertensionMlResultRecordId === record.id &&
                    renderMlBox("Hypertension ML Assessment", hypertensionMlResult)}

                  {lowerCond === "diabetes" &&
                    diabetesMlResult &&
                    diabetesMlResultRecordId === record.id &&
                    renderMlBox("Diabetes ML Risk Assessment", diabetesMlResult)}

                  {isClinicalEngineCondition &&
                    activeCondAssessment &&
                    activeCondAssessment.recordId === record.id &&
                    renderMlBox(
                      `${getConditionName(record.condition)} Clinical Assessment`,
                      activeCondAssessment.result
                    )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Clinical Notes & Recommendations + FHIR Interoperability */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Clinical Notes & Recommendations */}
        <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center gap-2 mb-4">
            <Stethoscope className="h-4 w-4 text-[#0D9488]" />
            <div>
              <h2 className="text-base font-bold text-[#163B65]">
                Clinical Notes &amp; Recommendations
              </h2>
              <p className="text-xs text-[#64748B]">Document assessments and patient care plans</p>
            </div>
          </div>

          <form onSubmit={saveClinicalNote} className="space-y-3 pb-5 border-b border-[#E2E8F0]">
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Patient</label>
              <select
                value={selectedPatient !== "all" ? selectedPatient : notePatientId}
                onChange={(e) => setNotePatientId(e.target.value)}
                disabled={selectedPatient !== "all"}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#1E293B]"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Clinical Observation
              </label>
              <textarea
                rows={2}
                placeholder="Summary of clinical findings..."
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Patient Recommendation
              </label>
              <input
                type="text"
                placeholder="Actionable next steps for patient..."
                value={recommendationText}
                onChange={(e) => setRecommendationText(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <button
              type="submit"
              disabled={savingNote}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{savingNote ? "Saving..." : "Save Clinical Note"}</span>
            </button>
          </form>

          <div className="mt-4 divide-y divide-[#E2E8F0] max-h-64 overflow-y-auto">
            {visibleNotes.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4">No clinical notes recorded yet.</p>
            ) : (
              visibleNotes.map((n) => (
                <div key={n.id} className="py-3">
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="font-semibold text-[#163B65]">{n.doctor_name}</span>
                    <span className="tabular-nums">{new Date(n.created_at).toLocaleDateString()}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#1E293B] leading-relaxed">{n.note}</p>
                  {n.recommendation && (
                    <p className="mt-1 text-xs text-[#0D9488] font-medium">
                      Plan: {n.recommendation}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* FHIR Interoperability Viewer */}
        <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-[#2563EB]" />
              <div>
                <h2 className="text-base font-bold text-[#163B65]">HL7 FHIR R4 Resources</h2>
                <p className="text-xs text-[#64748B]">Inspect standardized Observation &amp; Condition JSON</p>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchFHIRRecords}
              disabled={fhirLoading}
              className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] whitespace-nowrap"
            >
              {fhirLoading ? "Loading..." : "Load FHIR Records"}
            </button>
          </div>

          {fhirRecords.length === 0 ? (
            <div className="py-12 text-center bg-[#F8FAFC] rounded-lg text-xs text-[#64748B]">
              Click &ldquo;Load FHIR Records&rdquo; to inspect stored HL7 FHIR R4 payloads.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] max-h-96 overflow-y-auto">
              {fhirRecords.map((rec) => (
                <div key={rec.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#163B65]">
                      {rec.resource_type} · <span className="font-mono">{rec.patient_id}</span>
                    </div>
                    <span className="text-[11px] text-[#64748B] tabular-nums">
                      {new Date(rec.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <details className="mt-2">
                    <summary className="text-xs font-medium text-[#2563EB] cursor-pointer hover:underline">
                      View FHIR JSON
                    </summary>
                    <pre className="mt-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3 text-[11px] font-mono text-[#1E293B] overflow-x-auto max-h-56">
                      {JSON.stringify(rec.fhir_resource, null, 2)}
                    </pre>
                  </details>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Order Lab Test Modal */}
      {labModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#163B65]/30 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="text-base font-bold text-[#163B65]">Order Laboratory Test</h2>
              <button
                type="button"
                onClick={() => setLabModalOpen(false)}
                className="p-1 text-[#64748B] hover:text-[#1E293B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={submitLabOrder} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Patient</label>
                <select
                  value={labPatientId || patients[0]?.id || ""}
                  onChange={(e) => setLabPatientId(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.id})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Test Name</label>
                <input
                  type="text"
                  placeholder="e.g. HbA1c & Comprehensive Metabolic Panel"
                  value={labTestName}
                  onChange={(e) => setLabTestName(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">Category</label>
                  <select
                    value={labCategory}
                    onChange={(e) => setLabCategory(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                  >
                    <option>Hematology &amp; Chemistry</option>
                    <option>Endocrinology</option>
                    <option>Cardiology Panel</option>
                    <option>Renal &amp; Electrolytes</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">Priority</label>
                  <select
                    value={labPriority}
                    onChange={(e) => setLabPriority(e.target.value as "routine" | "urgent")}
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                  >
                    <option value="routine">Routine</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Clinical Instructions</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Patient fasting 8-12 hours..."
                  value={labNotes}
                  onChange={(e) => setLabNotes(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setLabModalOpen(false)}
                  className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-medium text-[#1E293B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingLab}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {submittingLab ? "Sending..." : "Submit Lab Order"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* UCI Cardiology Workup Modal */}
      {uciModalRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#163B65]/30 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
              <div>
                <h2 className="text-base font-bold text-[#163B65]">
                  Heart Disease Clinical Workup Inputs ({uciModalRecord.patient_name})
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  The UCI Heart Disease ML model requires clinical cardiology stress-test and lab metrics.
                  Telehealth resting vitals are prefilled where recorded; stress-test fields must be entered explicitly.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUciModalRecord(null)}
                className="p-1 text-[#64748B] hover:text-[#1E293B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={submitUciHeartDiseaseAssessment} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { key: "age", label: "Age (years)", placeholder: "54" },
                  { key: "sex", label: "Sex (1=Male, 0=Female)", placeholder: "1" },
                  { key: "cp", label: "Chest Pain Type (1-4)", placeholder: "1..4" },
                  { key: "trestbps", label: "Resting BP (mmHg)", placeholder: "120" },
                  { key: "chol", label: "Serum Cholesterol (mg/dL)", placeholder: "200" },
                  { key: "fbs", label: "Fasting Sugar >120 (0/1)", placeholder: "0" },
                  { key: "restecg", label: "Resting ECG (0-2)", placeholder: "0" },
                  { key: "thalach", label: "Stress Max HR (thalach)", placeholder: "155" },
                  { key: "exang", label: "Exercise Angina (0/1)", placeholder: "0" },
                  { key: "oldpeak", label: "ST Depression (oldpeak)", placeholder: "0.0" },
                  { key: "slope", label: "ST Slope (1-3)", placeholder: "1" },
                  { key: "ca", label: "Major Vessels (ca 0-3)", placeholder: "0" },
                  { key: "thal", label: "Thal (3=Norm,6=Fix,7=Rev)", placeholder: "3" },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-[11px] font-semibold text-[#1E293B] mb-1">
                      {f.label}
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder={f.placeholder}
                      value={uciForm[f.key] || ""}
                      onChange={(e) =>
                        setUciForm((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                      className="w-full rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  disabled={mlLoading}
                  onClick={() => runTelehealthCardiacTriage(uciModalRecord)}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#163B65] hover:bg-[#EFF6FF]"
                >
                  Use Resting Vitals Triage Instead
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUciModalRecord(null)}
                    className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-medium text-[#1E293B]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={mlLoading}
                    className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                  >
                    {mlLoading ? "Calculating..." : "Run UCI ML Assessment"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default DoctorDashboard;