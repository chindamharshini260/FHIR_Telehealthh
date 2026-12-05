import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Calendar,
  Droplet,
  FileText,
  HeartPulse,
  Plus,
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
import {
  evaluateRecordRisk,
  getConditionName,
  getPatientFriendlyRecommendations,
  getRoleHomeRoute,
  getVitalLabel,
  getVitalUnit,
} from "../utils/clinical";
import { apiFetch } from "../services/api";

type HealthReading = {
  id: string;
  patient_id: string;
  condition: string;
  readings: Record<string, string>;
  recorded_at: string;
};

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

  const [readings, setReadings] = useState<HealthReading[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [notes, setNotes] = useState<ClinicalNote[]>([]);
  const [labReports, setLabReports] = useState<LabReport[]>([]);
  const [loading, setLoading] = useState(true);

  const loggedInUser = JSON.parse(localStorage.getItem("loggedInUser") || "null");

  useEffect(() => {
    if (!loggedInUser) {
      navigate("/");
      return;
    }

    const userRole = (loggedInUser.role || "").toLowerCase().trim();
    if (userRole !== "patient") {
      navigate(getRoleHomeRoute(userRole));
      return;
    }

    const loadPatientOverview = async () => {
      try {
        const [readingsRes, aptsRes, notesRes, labsRes] = await Promise.all([
          apiFetch(`/api/health-readings/${loggedInUser.id}`),
          apiFetch(`/api/appointments/patient/${loggedInUser.id}`),
          apiFetch(`/api/clinical-notes?patientId=${encodeURIComponent(loggedInUser.id)}`),
          apiFetch(`/api/lab-reports?patientId=${encodeURIComponent(loggedInUser.id)}`),
        ]);

        if (readingsRes.ok) setReadings(await readingsRes.json());
        if (aptsRes.ok) setAppointments(await aptsRes.json());
        if (notesRes.ok) setNotes(await notesRes.json());
        if (labsRes.ok) setLabReports(await labsRes.json());
      } catch (error) {
        console.error("Error loading patient dashboard:", error);
      } finally {
        setLoading(false);
      }
    };

    loadPatientOverview();
  }, [navigate, loggedInUser?.id]);

  // Latest vitals extracted across all recorded entries
  const latestVitals = useMemo(() => {
    const findLatest = (predicate: (r: HealthReading) => boolean) =>
      readings.find(predicate);

    const bpRec = findLatest((r) => Boolean(r.readings?.systolic && r.readings?.diastolic));
    const glucoseRec = findLatest((r) => Boolean(r.readings?.glucose));
    const hrRec = findLatest((r) => Boolean(r.readings?.heartRate));
    const spo2Rec = findLatest((r) => Boolean(r.readings?.spo2));

    return {
      bp: bpRec ? `${bpRec.readings.systolic}/${bpRec.readings.diastolic}` : "--",
      bpDate: bpRec?.recorded_at,
      glucose: glucoseRec ? glucoseRec.readings.glucose : "--",
      glucoseDate: glucoseRec?.recorded_at,
      hr: hrRec ? hrRec.readings.heartRate : "--",
      hrDate: hrRec?.recorded_at,
      spo2: spo2Rec ? spo2Rec.readings.spo2 : "--",
      spo2Date: spo2Rec?.recorded_at,
    };
  }, [readings]);

  const latest = readings[0];
  const risk = latest ? evaluateRecordRisk(latest.condition, latest.readings) : "Monitoring";
  const recommendations = getPatientFriendlyRecommendations(
    risk === "Monitoring" ? "Low" : risk,
    latest?.condition
  );

  // Chart series: chronological BP Systolic/Diastolic or Glucose
  const trendData = useMemo(() => {
    const bpSeries = readings
      .filter((r) => r.readings?.systolic || r.readings?.glucose)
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
      }));
    return bpSeries;
  }, [readings]);

  const firstName = loggedInUser?.name?.split(" ")[0] || "Patient";

  return (
    <AppShell
      title={`Welcome back, ${firstName}`}
      subtitle="Your daily health vitals, risk status, care recommendations, and upcoming visits."
      action={
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate("/appointments")}
            className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
          >
            Book Appointment
          </button>
          <button
            type="button"
            onClick={() => navigate("/monitoring")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Log Today&apos;s Vitals</span>
          </button>
        </div>
      }
    >
      {/* 4 Core Vital Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Blood Pressure</span>
            <HeartPulse className="h-4 w-4 text-[#2563EB]" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-[#163B65] font-mono tabular-nums">
              {latestVitals.bp}
            </span>
            <span className="text-xs text-[#64748B]">mmHg</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            {latestVitals.bpDate
              ? `Updated ${new Date(latestVitals.bpDate).toLocaleDateString()}`
              : "No BP logged yet"}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Blood Glucose</span>
            <Droplet className="h-4 w-4 text-[#0D9488]" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-[#163B65] font-mono tabular-nums">
              {latestVitals.glucose}
            </span>
            <span className="text-xs text-[#64748B]">mg/dL</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            {latestVitals.glucoseDate
              ? `Updated ${new Date(latestVitals.glucoseDate).toLocaleDateString()}`
              : "No glucose logged yet"}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Heart Rate</span>
            <Activity className="h-4 w-4 text-[#2563EB]" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-[#163B65] font-mono tabular-nums">
              {latestVitals.hr}
            </span>
            <span className="text-xs text-[#64748B]">BPM</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            {latestVitals.hrDate
              ? `Updated ${new Date(latestVitals.hrDate).toLocaleDateString()}`
              : "No heart rate logged yet"}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#64748B]">Blood Oxygen (SpO2)</span>
            <Wind className="h-4 w-4 text-[#0D9488]" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-[#163B65] font-mono tabular-nums">
              {latestVitals.spo2}
            </span>
            <span className="text-xs text-[#64748B]">%</span>
          </div>
          <p className="mt-2 text-xs text-[#64748B]">
            {latestVitals.spo2Date
              ? `Updated ${new Date(latestVitals.spo2Date).toLocaleDateString()}`
              : "No oxygen reading yet"}
          </p>
        </div>
      </div>

      {/* Main Analytics + Daily Risk & Guidance */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Health Trends Chart */}
        <section className="lg:col-span-2 bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-bold text-[#163B65]">Health Trends</h2>
              <p className="text-xs text-[#64748B]">
                Recent systolic/diastolic blood pressure and glucose measurements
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
                Log at least two readings to visualize trends
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Your blood pressure and glucose history will plot automatically here.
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
                  <Line
                    type="monotone"
                    dataKey="systolic"
                    name="Systolic BP (mmHg)"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    connectNulls
                    dot={{ r: 3.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="diastolic"
                    name="Diastolic BP (mmHg)"
                    stroke="#0D9488"
                    strokeWidth={2}
                    connectNulls
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="glucose"
                    name="Glucose (mg/dL)"
                    stroke="#F59E0B"
                    strokeWidth={2}
                    connectNulls
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Daily Risk Assessment & Plain-Language Recommendations */}
        <section className="bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#163B65]">Daily Risk Check</h2>
              <StatusBadge status={risk === "Monitoring" ? "neutral" : risk} label={risk === "Monitoring" ? "Ready" : `${risk} Risk`} />
            </div>

            <p className="mt-2 text-xs text-[#64748B]">
              {latest
                ? `Based on your latest ${getConditionName(latest.condition)} check (${new Date(latest.recorded_at).toLocaleDateString()})`
                : "Submit a reading to view your personalized daily health summary."}
            </p>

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
            Manage Monitored Conditions
          </button>
        </section>
      </div>

      {/* Bottom Row: Recent Medical Records & Upcoming Appointments */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Records & Lab Results */}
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
              No medical records recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {readings.slice(0, 3).map((rec) => {
                const rRisk = evaluateRecordRisk(rec.condition, rec.readings);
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
                      <StatusBadge status={rRisk} />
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

        {/* Upcoming Appointments */}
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