import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Droplet,
  FileText,
  HeartPulse,
  Plus,
  Settings2,
  ShieldCheck,
  Stethoscope,
  Wind,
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
import { apiFetch, parseJsonResponse } from "../services/api";
import {
  fetchMlHistory,
  runMlAssessment,
  type MLAssessmentResult,
  type MLPredictionHistoryItem,
  type MlEndpoint,
} from "../services/mlService";
import {
  fetchMyProfile,
  type PatientConditionRecord,
  type PatientProfile,
} from "../services/profileService";
import {
  fetchPatientReadings,
  type HealthReadingRecord,
} from "../services/readingsService";
import {
  CONDITION_GUIDELINE_META,
  checkDiabetesMlReadiness,
  checkHypertensionMlReadiness,
  getConditionName,
  getPatientFriendlyRecommendations,
  getRoleHomeRoute,
  getVitalLabel,
  getVitalUnit,
  resolveReadingRisk,
} from "../utils/clinical";

type Appointment = {
  id: string;
  appointment_date: string;
  reason: string | null;
  status: string;
  doctor_name: string;
};

type ClinicalNote = {
  id: string;
  doctor_name: string;
  note: string;
  recommendation: string;
  created_at: string;
};

type LabReport = {
  id: string;
  test_name: string;
  status: string;
  result_summary: string | null;
  completed_at: string | null;
  requested_at: string;
};

function Dashboard() {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();
  const { showToast } = useToast();

  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [conditions, setConditions] = useState<PatientConditionRecord[]>([]);
  const [readings, setReadings] = useState<HealthReadingRecord[]>([]);
  const [mlHistory, setMlHistory] = useState<MLPredictionHistoryItem[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [notes, setNotes] = useState<ClinicalNote[]>([]);
  const [labReports, setLabReports] = useState<LabReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningModel, setRunningModel] = useState<string>("");
  const [liveMlResults, setLiveMlResults] = useState<Record<string, MLAssessmentResult>>({});

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/");
      return;
    }

    const userRole = (user.role || "").toLowerCase().trim();
    if (userRole !== "patient") {
      navigate(getRoleHomeRoute(userRole));
      return;
    }

    if (!onboardingCompleted) {
      navigate("/onboarding");
      return;
    }

    const loadPatientOverview = async () => {
      try {
        const [profileBundle, readingsList, historyList, aptsRes, notesRes, labsRes] =
          await Promise.all([
            fetchMyProfile(),
            fetchPatientReadings(user.id),
            fetchMlHistory(user.id),
            apiFetch(`/api/appointments/patient/${encodeURIComponent(user.id)}`),
            apiFetch(`/api/clinical-notes?patientId=${encodeURIComponent(user.id)}`),
            apiFetch(`/api/lab-reports?patientId=${encodeURIComponent(user.id)}`),
          ]);

        setProfile(profileBundle.profile);
        setConditions(profileBundle.conditions || []);
        setReadings(readingsList);
        setMlHistory(historyList);
        if (aptsRes.ok) setAppointments(await parseJsonResponse(aptsRes));
        if (notesRes.ok) setNotes(await parseJsonResponse(notesRes));
        if (labsRes.ok) setLabReports(await parseJsonResponse(labsRes));
      } catch (error) {
        console.error("Error loading patient dashboard:", error);
      } finally {
        setLoading(false);
      }
    };

    loadPatientOverview();
  }, [authLoading, user, onboardingCompleted, navigate]);

  const lowerConditions = useMemo(
    () => conditions.map((c) => c.condition.toLowerCase()),
    [conditions]
  );

  const isGeneralWellness =
    Boolean(profile?.has_no_diagnosed_conditions) && conditions.length === 0;

  // Extract latest actual readings across saved records (no synthetic data)
  const latestVitals = useMemo(() => {
    const findLatest = (predicate: (r: HealthReadingRecord) => boolean) =>
      readings.find(predicate);

    const bpRec = findLatest((r) => Boolean(r.readings?.systolic && r.readings?.diastolic));
    const glucoseRec = findLatest((r) => Boolean(r.readings?.glucose));
    const hba1cRec = findLatest((r) => Boolean(r.readings?.hba1c));
    const hrRec = findLatest((r) => Boolean(r.readings?.heartRate));
    const spo2Rec = findLatest((r) => Boolean(r.readings?.spo2));
    const bmiRec = findLatest((r) => Boolean(r.readings?.bmi));
    const peakRec = findLatest((r) => Boolean(r.readings?.peakFlow));
    const crRec = findLatest((r) => Boolean(r.readings?.creatinine || r.readings?.egfr));
    const tshRec = findLatest((r) => Boolean(r.readings?.tsh));

    return {
      bp: bpRec ? `${bpRec.readings.systolic}/${bpRec.readings.diastolic}` : "--",
      bpDate: bpRec?.recorded_at,
      glucose: glucoseRec ? String(glucoseRec.readings.glucose) : "--",
      glucoseDate: glucoseRec?.recorded_at,
      hba1c: hba1cRec ? String(hba1cRec.readings.hba1c) : "--",
      hba1cDate: hba1cRec?.recorded_at,
      hr: hrRec ? String(hrRec.readings.heartRate) : "--",
      hrDate: hrRec?.recorded_at,
      spo2: spo2Rec ? String(spo2Rec.readings.spo2) : "--",
      spo2Date: spo2Rec?.recorded_at,
      bmi: bmiRec
        ? String(bmiRec.readings.bmi)
        : profile?.demographics?.weight_kg && profile?.demographics?.height_cm
        ? (
            profile.demographics.weight_kg /
            Math.pow(profile.demographics.height_cm / 100, 2)
          ).toFixed(1)
        : "--",
      bmiDate: bmiRec?.recorded_at,
      peakFlow: peakRec ? String(peakRec.readings.peakFlow) : "--",
      peakDate: peakRec?.recorded_at,
      egfr: crRec ? String(crRec.readings.egfr || crRec.readings.creatinine) : "--",
      egfrDate: crRec?.recorded_at,
      tsh: tshRec ? String(tshRec.readings.tsh) : "--",
      tshDate: tshRec?.recorded_at,
    };
  }, [readings, profile]);

  // Dynamically pick up to 4 personalized vital cards matching the patient's conditions
  const vitalCards = useMemo(() => {
    const cards: Array<{
      key: string;
      label: string;
      value: string;
      unit: string;
      date?: string;
      emptyText: string;
      icon: "heart" | "droplet" | "activity" | "wind";
    }> = [];
    const pushUnique = (card: (typeof cards)[number]) => {
      if (!cards.some((c) => c.key === card.key) && cards.length < 4) {
        cards.push(card);
      }
    };

    if (lowerConditions.includes("hypertension") || lowerConditions.includes("heart_disease")) {
      pushUnique({
        key: "bp",
        label: "Blood Pressure",
        value: latestVitals.bp,
        unit: "mmHg",
        date: latestVitals.bpDate,
        emptyText: "No BP logged yet",
        icon: "heart",
      });
    }
    if (lowerConditions.includes("diabetes")) {
      pushUnique({
        key: "glucose",
        label: "Blood Glucose",
        value: latestVitals.glucose,
        unit: "mg/dL",
        date: latestVitals.glucoseDate,
        emptyText: "No glucose logged yet",
        icon: "droplet",
      });
      pushUnique({
        key: "hba1c",
        label: "HbA1c",
        value: latestVitals.hba1c,
        unit: "%",
        date: latestVitals.hba1cDate,
        emptyText: "No HbA1c logged yet",
        icon: "droplet",
      });
    }
    if (lowerConditions.includes("copd") || lowerConditions.includes("asthma")) {
      pushUnique({
        key: "spo2",
        label: "Blood Oxygen (SpO2)",
        value: latestVitals.spo2,
        unit: "%",
        date: latestVitals.spo2Date,
        emptyText: "No SpO2 logged yet",
        icon: "wind",
      });
    }
    if (lowerConditions.includes("asthma")) {
      pushUnique({
        key: "peakFlow",
        label: "Peak Expiratory Flow",
        value: latestVitals.peakFlow,
        unit: "L/min",
        date: latestVitals.peakDate,
        emptyText: "No peak flow logged yet",
        icon: "wind",
      });
    }
    if (lowerConditions.includes("ckd")) {
      pushUnique({
        key: "egfr",
        label: "Kidney eGFR / Cr",
        value: latestVitals.egfr,
        unit: "mL/min",
        date: latestVitals.egfrDate,
        emptyText: "No renal labs yet",
        icon: "activity",
      });
    }
    if (lowerConditions.includes("thyroid")) {
      pushUnique({
        key: "tsh",
        label: "Thyroid TSH",
        value: latestVitals.tsh,
        unit: "mIU/L",
        date: latestVitals.tshDate,
        emptyText: "No TSH logged yet",
        icon: "activity",
      });
    }
    if (lowerConditions.includes("obesity")) {
      pushUnique({
        key: "bmi",
        label: "Body Mass Index",
        value: latestVitals.bmi,
        unit: "kg/m2",
        date: latestVitals.bmiDate,
        emptyText: "No weight/height yet",
        icon: "activity",
      });
    }

    // Fill remaining slots up to 4 with core general vitals
    pushUnique({
      key: "bp",
      label: "Blood Pressure",
      value: latestVitals.bp,
      unit: "mmHg",
      date: latestVitals.bpDate,
      emptyText: "No BP logged yet",
      icon: "heart",
    });
    pushUnique({
      key: "hr",
      label: "Heart Rate",
      value: latestVitals.hr,
      unit: "BPM",
      date: latestVitals.hrDate,
      emptyText: "No heart rate logged yet",
      icon: "activity",
    });
    pushUnique({
      key: "spo2",
      label: "Blood Oxygen (SpO2)",
      value: latestVitals.spo2,
      unit: "%",
      date: latestVitals.spo2Date,
      emptyText: "No oxygen reading yet",
      icon: "wind",
    });
    pushUnique({
      key: "bmi",
      label: "Body Mass Index",
      value: latestVitals.bmi,
      unit: "kg/m2",
      date: latestVitals.bmiDate,
      emptyText: "Add height & weight",
      icon: "droplet",
    });

    return cards;
  }, [lowerConditions, latestVitals]);

  const latest = readings[0];
  const risk = latest ? resolveReadingRisk(latest) : "Monitoring";
  const recommendations = getPatientFriendlyRecommendations(
    risk,
    latest?.condition || conditions[0]?.condition
  );

  // Condition-adapted trend chart series
  const trendData = useMemo(() => {
    return readings
      .filter(
        (r) =>
          r.readings?.systolic ||
          r.readings?.glucose ||
          r.readings?.spo2 ||
          r.readings?.heartRate
      )
      .slice(0, 10)
      .reverse()
      .map((r) => ({
        date: new Date(r.recorded_at).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        }),
        systolic: r.readings?.systolic ? Number(r.readings.systolic) : null,
        diastolic: r.readings?.diastolic ? Number(r.readings.diastolic) : null,
        glucose: r.readings?.glucose ? Number(r.readings.glucose) : null,
        spo2: r.readings?.spo2 ? Number(r.readings.spo2) : null,
      }));
  }, [readings]);

  // ML Readiness checks (only for saved ML-supported conditions)
  const diabetesCheck = useMemo(() => {
    if (!user || !lowerConditions.includes("diabetes")) return null;
    return checkDiabetesMlReadiness(
      user.id,
      profile?.demographics,
      readings,
      conditions.map((c) => c.condition)
    );
  }, [user, lowerConditions, profile, readings, conditions]);

  const hypertensionCheck = useMemo(() => {
    if (!user || !lowerConditions.includes("hypertension")) return null;
    const hCond = conditions.find((c) => c.condition.toLowerCase() === "hypertension");
    return checkHypertensionMlReadiness(
      user.id,
      profile?.demographics,
      readings,
      hCond?.ml_profile,
      conditions.map((c) => c.condition)
    );
  }, [user, lowerConditions, profile, readings, conditions]);

  const handleRunMl = async (
    modelKey: string,
    endpoint: MlEndpoint,
    payload: Record<string, any>
  ) => {
    setRunningModel(modelKey);
    try {
      const res = await runMlAssessment(endpoint, payload);
      setLiveMlResults((prev) => ({ ...prev, [modelKey.toLowerCase()]: res.prediction }));
      if (res.savedRecord) {
        setMlHistory((prev) => [res.savedRecord!, ...prev]);
      } else if (user) {
        const refreshed = await fetchMlHistory(user.id);
        setMlHistory(refreshed);
      }
      showToast(
        `${getConditionName(modelKey)} risk assessment completed (${res.prediction.risk} Risk).`,
        "success"
      );
    } catch (err: any) {
      showToast(err?.message || "Unable to complete risk assessment.", "error");
    } finally {
      setRunningModel("");
    }
  };

  const handleRunCardiacTelemetry = async (latestRec: HealthReadingRecord) => {
    if (!user) return;
    setRunningModel("heart_disease");
    try {
      const res = await apiFetch("/api/risk/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: user.id,
          condition: "heart_disease",
          readings: latestRec.readings || {},
          save: true,
        }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        throw new Error(data.message || "Unable to evaluate cardiac telemetry.");
      }
      setLiveMlResults((prev) => ({ ...prev, heart_disease: data.prediction }));
      if (data.savedRecord) {
        setMlHistory((prev) => [data.savedRecord, ...prev]);
      }
      showToast(
        `Heart Disease telemetry check completed (${data.prediction.risk} Risk).`,
        "success"
      );
    } catch (err: any) {
      showToast(err?.message || "Unable to evaluate cardiac telemetry.", "error");
    } finally {
      setRunningModel("");
    }
  };

  const renderHybridResultPanel = (res: MLAssessmentResult) => (
    <div className="mt-3 rounded-lg border border-[#BFDBFE] bg-white p-3.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#163B65]">
          {res.guideline_stage || res.guideline_name || res.model || "Hybrid Clinical Assessment"}
        </span>
        <StatusBadge status={res.risk} label={`${res.risk} Risk`} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#64748B]">
        {res.ml_probability !== null && res.ml_probability !== undefined ? (
          <span>
            ML Probability:{" "}
            <strong className="font-mono text-[#163B65]">{res.ml_probability}%</strong>
          </span>
        ) : (
          <span>
            Mode: <strong className="text-[#163B65]">Guideline Triage</strong>
          </span>
        )}
        {res.guideline_risk && (
          <span>
            Guideline Tier: <strong className="text-[#163B65]">{res.guideline_risk}</strong>
          </span>
        )}
      </div>
      {res.conflict_resolved && res.conflict_reason && (
        <p className="text-[11px] text-[#0F766E] bg-[#F0FDFA] border border-[#CCFBF1] rounded px-2.5 py-1.5">
          {res.conflict_reason}
        </p>
      )}
      {res.message && <p className="text-xs text-[#1E293B] leading-relaxed">{res.message}</p>}
      {Array.isArray(res.imputed_optional_fields) && res.imputed_optional_fields.length > 0 && (
        <p className="text-[11px] text-[#64748B]">
          Optional secondary fields imputed cleanly:{" "}
          <span className="font-mono">{res.imputed_optional_fields.join(", ")}</span>
        </p>
      )}
      {Array.isArray(res.recommendations) && res.recommendations.length > 0 && (
        <ul className="space-y-1 pt-1 border-t border-[#E2E8F0]">
          {res.recommendations.slice(0, 2).map((rec, idx) => (
            <li key={idx} className="text-[11px] text-[#1E293B] flex items-start gap-1.5">
              <span className="mt-1.5 h-1 w-1 rounded-full bg-[#2563EB] shrink-0" />
              <span>{rec}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const firstName = user?.name?.split(" ")[0] || "Patient";

  const renderCardIcon = (icon: "heart" | "droplet" | "activity" | "wind") => {
    switch (icon) {
      case "heart":
        return <HeartPulse className="h-4 w-4 text-[#2563EB]" />;
      case "droplet":
        return <Droplet className="h-4 w-4 text-[#0D9488]" />;
      case "wind":
        return <Wind className="h-4 w-4 text-[#0D9488]" />;
      default:
        return <Activity className="h-4 w-4 text-[#2563EB]" />;
    }
  };

  return (
    <AppShell
      title={`Welcome back, ${firstName}`}
      subtitle={
        isGeneralWellness
          ? "General preventive wellness monitoring, vitals history, and upcoming visits."
          : "Personalized vitals, condition tracking, risk support, and care team updates."
      }
      action={
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate("/conditions")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
          >
            <Settings2 className="h-4 w-4 text-[#64748B]" />
            <span>Edit Health Profile</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/monitoring")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Log Vitals</span>
          </button>
        </div>
      }
    >
      {/* Active Personalized Care Profile Banner */}
      <section className="mb-6 bg-white rounded-xl border border-[#E2E8F0] p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#0D9488]" />
              <h2 className="text-sm font-bold text-[#163B65]">
                {isGeneralWellness
                  ? "General Health & Preventive Monitoring"
                  : "Your Personalized Care Profile"}
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#64748B]">
              {isGeneralWellness
                ? "You selected no diagnosed conditions. Your dashboard focuses on general wellness vitals without disease-specific risk scoring."
                : "Dashboard sections below are tailored to your saved conditions. Patient-reported conditions can be verified by your physician."}
            </p>
          </div>

          {!isGeneralWellness && conditions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {conditions.map((c) => {
                const isVerified = c.verification_status === "doctor_verified";
                return (
                  <div
                    key={c.id}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                      isVerified
                        ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]"
                        : "border-[#BFDBFE] bg-[#EFF6FF] text-[#163B65]"
                    }`}
                  >
                    <span className="font-semibold">
                      {getConditionName(c.condition, c.condition_details)}
                    </span>
                    <span className="text-[11px] opacity-80">
                      {isVerified ? "Doctor-Verified" : "Patient-Reported"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Personalized Vital Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {vitalCards.map((card) => (
          <div key={card.key} className="bg-white rounded-xl border border-[#E2E8F0] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#64748B]">{card.label}</span>
              {renderCardIcon(card.icon)}
            </div>
            <div className="mt-2.5 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-[#163B65] font-mono tabular-nums">
                {card.value}
              </span>
              <span className="text-xs text-[#64748B]">{card.unit}</span>
            </div>
            <p className="mt-2 text-xs text-[#64748B]">
              {card.date
                ? `Updated ${new Date(card.date).toLocaleDateString()}`
                : card.emptyText}
            </p>
          </div>
        ))}
      </div>

      {/* Empty Readings Callout when no readings exist */}
      {!loading && readings.length === 0 && (
        <div className="mt-6 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF]/60 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[#2563EB] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-[#163B65]">
                No health readings available yet. Add your first reading to start monitoring.
              </h2>
              <p className="mt-1 text-xs text-[#64748B]">
                Your vital trends and personalized risk insights appear automatically as you log
                measurements.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/monitoring")}
            className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            Add First Reading
          </button>
        </div>
      )}

      {/* Main Analytics + Daily Risk & Guidance */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-bold text-[#163B65]">Health Trends</h2>
              <p className="text-xs text-[#64748B]">
                Time-series measurements from your actual recorded vitals
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate("/trends")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
            >
              <span>Explore All Charts</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="h-64 rounded-lg bg-[#F8FAFC] animate-pulse" />
          ) : trendData.length < 2 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center bg-[#F8FAFC] rounded-lg px-6">
              <p className="text-sm font-semibold text-[#163B65]">
                {readings.length === 0
                  ? "No health readings available yet. Add your first reading to start monitoring."
                  : "Log at least two readings to visualize trends"}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Your recorded vitals will plot here once two or more entries exist.
              </p>
              <button
                type="button"
                onClick={() => navigate("/monitoring")}
                className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Enter Vitals
              </button>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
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
                  <Line type="monotone" dataKey="systolic" name="Systolic BP (mmHg)" stroke="#2563EB" strokeWidth={2.5} connectNulls dot={{ r: 3.5 }} />
                  <Line type="monotone" dataKey="diastolic" name="Diastolic BP (mmHg)" stroke="#0D9488" strokeWidth={2} connectNulls dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="glucose" name="Glucose (mg/dL)" stroke="#F59E0B" strokeWidth={2} connectNulls dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="spo2" name="SpO2 (%)" stroke="#16A34A" strokeWidth={2} connectNulls dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Daily Guidance & Doctor Notes */}
        <section className="bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#163B65]">
                {isGeneralWellness ? "Wellness Summary" : "Daily Status & Guidance"}
              </h2>
              <StatusBadge
                status={risk === "Monitoring" ? "neutral" : risk}
                label={
                  risk === "Monitoring"
                    ? "No Readings"
                    : risk === "Incomplete"
                    ? "Incomplete Data"
                    : `${risk} Risk`
                }
              />
            </div>

            <p className="mt-2 text-xs text-[#64748B]">
              {latest
                ? `Based on your latest ${getConditionName(latest.condition)} log (${new Date(
                    latest.recorded_at
                  ).toLocaleDateString()})`
                : "No health readings available yet. Add your first reading to start monitoring."}
            </p>
            {latest?.risk_summary && (
              <p className="mt-1 text-xs font-medium text-[#163B65]">{latest.risk_summary}</p>
            )}

            <div className="mt-5 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Everyday Guidance
              </h3>
              <ul className="space-y-2.5 text-sm text-[#1E293B]">
                {recommendations.map((rec, i) => (
                  <li key={i} className="flex items-start gap-2.5 leading-relaxed">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#2563EB] shrink-0" aria-hidden="true" />
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>

            {notes.length > 0 && (
              <div className="mt-5 pt-4 border-t border-[#E2E8F0]">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#163B65]">
                  <Stethoscope className="h-3.5 w-3.5 text-[#0D9488]" />
                  <span>Doctor&apos;s Note · {notes[0].doctor_name}</span>
                </div>
                <p className="mt-1.5 text-xs text-[#64748B] leading-relaxed">
                  {notes[0].recommendation || notes[0].note}
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate("/conditions")}
            className="mt-6 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-xs font-semibold text-[#163B65] hover:bg-[#EFF6FF] hover:text-[#2563EB] transition-colors"
          >
            Update Conditions &amp; Profile
          </button>
        </section>
      </div>

      {/* Condition-Specific Risk Stratification & ML History (Only when diagnosed conditions are tracked) */}
      {!isGeneralWellness && conditions.length > 0 && (
        <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-base font-bold text-[#163B65]">
                Condition Risk Support &amp; ML Assessments
              </h2>
              <p className="text-xs text-[#64748B]">
                Predictive models run only when sufficient real measurements are present. For
                clinical decision support only — not a medical diagnosis.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Diabetes ML Module */}
            {lowerConditions.includes("diabetes") && diabetesCheck && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#163B65]">Diabetes Risk Stratification</h3>
                  <span className="rounded-md bg-white border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-semibold text-[#0D9488]">
                    ML Model
                  </span>
                </div>

                {diabetesCheck.ready && diabetesCheck.payload ? (
                    <div className="mt-3 space-y-3">
                      <p className="text-xs text-[#64748B]">
                        Required glycemic and body-mass inputs are available from your latest logs.
                      </p>
                      <button
                        type="button"
                        disabled={runningModel === "diabetes"}
                        onClick={() =>
                          handleRunMl("diabetes", "/api/ml/diabetes", diabetesCheck.payload!)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                      >
                        <Activity className="h-3.5 w-3.5" />
                        <span>
                          {runningModel === "diabetes"
                            ? "Calculating Risk..."
                            : "Run Diabetes Risk Check"}
                        </span>
                      </button>
                      {liveMlResults.diabetes && renderHybridResultPanel(liveMlResults.diabetes)}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      <p className="text-xs text-[#64748B]">
                        Not enough valid data to run the Diabetes ML model yet. Still needed:
                      </p>
                      <ul className="text-xs text-[#1E293B] space-y-1 list-disc list-inside">
                        {diabetesCheck.missing.map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                      <div className="pt-1 flex gap-2">
                        <button
                          type="button"
                          onClick={() => navigate("/monitoring")}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                        >
                          Log Glucose / HbA1c
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate("/conditions")}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B]"
                        >
                          Update Profile
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Hypertension ML Module */}
              {lowerConditions.includes("hypertension") && hypertensionCheck && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#163B65]">
                      Hypertension Risk Stratification
                    </h3>
                    <span className="rounded-md bg-white border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-semibold text-[#0D9488]">
                      ML + AHA/ACC
                    </span>
                  </div>

                  {hypertensionCheck.ready && hypertensionCheck.payload ? (
                    <div className="mt-3 space-y-3">
                      <p className="text-xs text-[#64748B]">
                        Latest blood pressure, heart rate, and clinical baseline profile are ready.
                      </p>
                      <button
                        type="button"
                        disabled={runningModel === "hypertension"}
                        onClick={() =>
                          handleRunMl(
                            "hypertension",
                            "/api/ml/hypertension",
                            hypertensionCheck.payload!
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                      >
                        <Activity className="h-3.5 w-3.5" />
                        <span>
                          {runningModel === "hypertension"
                            ? "Calculating Risk..."
                            : "Run Hypertension Risk Check"}
                        </span>
                      </button>
                      {liveMlResults.hypertension &&
                        renderHybridResultPanel(liveMlResults.hypertension)}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2.5">
                      <p className="text-xs text-[#64748B]">
                        Additional baseline or vital fields are needed for Hypertension ML scoring:
                      </p>
                      <ul className="text-xs text-[#1E293B] space-y-1 list-disc list-inside">
                        {hypertensionCheck.missing.map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                      <div className="pt-1 flex gap-2">
                        <button
                          type="button"
                          onClick={() => navigate("/monitoring")}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                        >
                          Log Blood Pressure
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate("/conditions")}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B]"
                        >
                          Complete Baseline
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Other 6 Hybrid ML + Guideline Condition Cards */}
              {conditions
                .filter(
                  (c) =>
                    c.condition.toLowerCase() !== "diabetes" &&
                    c.condition.toLowerCase() !== "hypertension"
                )
                .map((c) => {
                  const lowerKey = c.condition.toLowerCase();
                  const condReadings = readings.filter(
                    (r) => r.condition.toLowerCase() === lowerKey
                  );
                  const latestCondRec = condReadings[0];
                  const condRisk = latestCondRec
                    ? resolveReadingRisk(latestCondRec)
                    : "Monitoring";

                  const endpointMap: Record<string, MlEndpoint> = {
                    copd: "/api/ml/copd",
                    asthma: "/api/ml/asthma",
                    ckd: "/api/ml/ckd",
                    obesity: "/api/ml/obesity",
                    thyroid: "/api/ml/thyroid",
                  };
                  const targetEndpoint = endpointMap[lowerKey];
                  const guidelineInfo = CONDITION_GUIDELINE_META[lowerKey];
                  const activeResult = liveMlResults[lowerKey];
                  const canEvaluateObesityFromDemo =
                    lowerKey === "obesity" &&
                    !latestCondRec &&
                    Boolean(profile?.demographics?.weight_kg && profile?.demographics?.height_cm);

                  return (
                    <div key={c.id} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#163B65]">
                          {getConditionName(c.condition, c.condition_details)} Risk Support
                        </h3>
                        <div className="flex items-center gap-1.5">
                          {guidelineInfo && (
                            <span className="rounded-md bg-white border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-semibold text-[#0D9488]">
                              ML + {guidelineInfo.guideline}
                            </span>
                          )}
                          <StatusBadge
                            status={condRisk === "Monitoring" ? "neutral" : condRisk}
                            label={
                              condRisk === "Monitoring"
                                ? "Awaiting Vitals"
                                : condRisk === "Incomplete"
                                ? "Incomplete Data"
                                : `${condRisk} Risk`
                            }
                          />
                        </div>
                      </div>
                      <p className="mt-2 text-xs text-[#64748B] leading-relaxed">
                        {latestCondRec
                          ? `Last logged on ${new Date(latestCondRec.recorded_at).toLocaleString()}.`
                          : lowerKey === "heart_disease"
                          ? "Log resting BP, heart rate, and SpO2 in Health Monitoring. Full UCI cardiac ML scoring runs during clinical workup review."
                          : "No readings recorded for this condition yet. Log vitals in Health Monitoring to run hybrid ML & guideline assessment."}
                      </p>
                      {latestCondRec?.risk_summary && (
                        <p className="mt-1.5 text-xs text-[#1E293B]">{latestCondRec.risk_summary}</p>
                      )}

                      {lowerKey === "heart_disease" && latestCondRec && user && (
                        <div className="mt-3">
                          <button
                            type="button"
                            disabled={runningModel === "heart_disease"}
                            onClick={() => handleRunCardiacTelemetry(latestCondRec)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                          >
                            <Activity className="h-3.5 w-3.5" />
                            <span>
                              {runningModel === "heart_disease"
                                ? "Evaluating..."
                                : "Run Cardiac Telemetry Check"}
                            </span>
                          </button>
                        </div>
                      )}

                      {targetEndpoint && (latestCondRec || canEvaluateObesityFromDemo) && user && (
                        <div className="mt-3">
                          <button
                            type="button"
                            disabled={runningModel === lowerKey}
                            onClick={() =>
                              handleRunMl(lowerKey, targetEndpoint, {
                                patientId: user.id,
                                ...(latestCondRec?.readings || {}),
                                ...(lowerKey === "obesity" &&
                                !latestCondRec?.readings?.bmi &&
                                profile?.demographics?.weight_kg &&
                                profile?.demographics?.height_cm
                                  ? {
                                      weight: profile.demographics.weight_kg,
                                      height: profile.demographics.height_cm,
                                    }
                                  : {}),
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                          >
                            <Activity className="h-3.5 w-3.5" />
                            <span>
                              {runningModel === lowerKey
                                ? "Evaluating..."
                                : `Run ${getConditionName(c.condition)} Risk Check`}
                            </span>
                          </button>
                        </div>
                      )}

                      {activeResult && renderHybridResultPanel(activeResult)}
                    </div>
                  );
                })}
            </div>

          {/* Persisted ML Prediction History */}
          {mlHistory.length > 0 && (
            <div className="mt-6 pt-5 border-t border-[#E2E8F0]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B] mb-3">
                Recent ML Risk Assessment History
              </h3>
              <div className="divide-y divide-[#E2E8F0]">
                {mlHistory.slice(0, 4).map((item) => (
                  <div
                    key={item.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#2563EB]" />
                        <span className="text-sm font-semibold text-[#163B65]">
                          {item.model_name}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-[#64748B]">
                          {item.probability !== null && item.probability !== undefined
                            ? `${Number(item.probability).toFixed(1)}% probability`
                            : "Clinical Guideline Engine"}
                        </span>
                      </div>
                      {item.message && (
                        <p className="mt-0.5 text-xs text-[#64748B]">{item.message}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs text-[#64748B] tabular-nums">
                        {new Date(item.created_at).toLocaleString()}
                      </span>
                      <StatusBadge status={item.risk} label={`${item.risk} Risk`} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Bottom Row: Recent Medical Records & Upcoming Appointments */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#163B65]">Recent Medical Records</h2>
              <p className="text-xs text-[#64748B]">Latest vitals and completed laboratory results</p>
            </div>
            <button
              type="button"
              onClick={() => navigate("/history")}
              className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
            >
              View All
            </button>
          </div>

          {readings.length === 0 && labReports.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#64748B]">
              No health readings available yet. Add your first reading to start monitoring.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {readings.slice(0, 3).map((rec) => {
                const rRisk = resolveReadingRisk(rec);
                return (
                  <div key={rec.id} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1E293B]">
                        {getConditionName(rec.condition)}
                      </div>
                      <div className="mt-0.5 text-xs text-[#64748B] truncate font-mono tabular-nums">
                        {Object.entries(rec.readings || {})
                          .slice(0, 3)
                          .map(([k, v]) => `${getVitalLabel(k)}: ${v} ${getVitalUnit(k)}`.trim())
                          .join(" · ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs text-[#64748B] tabular-nums hidden sm:inline">
                        {new Date(rec.recorded_at).toLocaleDateString()}
                      </span>
                      <StatusBadge
                        status={rRisk}
                        label={rRisk === "Incomplete" ? "Incomplete Data" : `${rRisk} Risk`}
                      />
                    </div>
                  </div>
                );
              })}
              {labReports.slice(0, 2).map((lab) => (
                <div key={lab.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0 flex items-start gap-2.5">
                    <FileText className="h-4 w-4 text-[#0D9488] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1E293B] truncate">
                        {lab.test_name}
                      </div>
                      <div className="mt-0.5 text-xs text-[#64748B] truncate">
                        {lab.result_summary || "Laboratory processing"}
                      </div>
                    </div>
                  </div>
                  <StatusBadge status={lab.status} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#163B65]">Upcoming Appointments</h2>
              <p className="text-xs text-[#64748B]">Scheduled telehealth consultations</p>
            </div>
            <button
              type="button"
              onClick={() => navigate("/appointments")}
              className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
            >
              Manage Visits
            </button>
          </div>

          {appointments.length === 0 ? (
            <div className="py-8 text-center">
              <Calendar className="h-8 w-8 text-[#94A3B8] mx-auto" />
              <p className="mt-2 text-sm font-medium text-[#1E293B]">No upcoming appointments</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Schedule a virtual follow-up with your doctor at any time.
              </p>
              <button
                type="button"
                onClick={() => navigate("/appointments")}
                className="mt-4 rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
              >
                Request Appointment
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {appointments.slice(0, 4).map((apt) => (
                <div key={apt.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1E293B]">
                      {apt.doctor_name}
                    </div>
                    <div className="mt-0.5 text-xs text-[#64748B] truncate">
                      {new Date(apt.appointment_date).toLocaleString()}
                      {apt.reason ? ` · ${apt.reason}` : ""}
                    </div>
                  </div>
                  <StatusBadge status={apt.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

export default Dashboard;