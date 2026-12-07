import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Download, FileText, Plus } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import {
  getConditionName,
  getRoleHomeRoute,
  getVitalLabel,
  getVitalUnit,
  resolveReadingRisk,
} from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

type HealthReading = {
  id: string;
  patient_id: string;
  condition: string;
  readings: Record<string, string>;
  recorded_at: string;
  risk_level?: string | null;
  risk_summary?: string | null;
};

type LabReport = {
  id: string;
  test_name: string;
  test_category: string;
  doctor_name: string;
  status: string;
  result_summary: string | null;
  result_values: Record<string, string> | null;
  report_file_name: string | null;
  report_file_data: string | null;
  requested_at: string;
  completed_at: string | null;
};

function HealthHistory() {
  const navigate = useNavigate();
  const { user, authLoading } = useAuth();

  const [history, setHistory] = useState<HealthReading[]>([]);
  const [labReports, setLabReports] = useState<LabReport[]>([]);
  const [filterCondition, setFilterCondition] = useState("all");
  const [loading, setLoading] = useState(true);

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

    const fetchData = async () => {
      try {
        const [histRes, labsRes] = await Promise.all([
          apiFetch(`/api/health-readings/${encodeURIComponent(user.id)}`),
          apiFetch(`/api/lab-reports?patientId=${encodeURIComponent(user.id)}`),
        ]);
        if (histRes.ok) setHistory(await parseJsonResponse(histRes));
        if (labsRes.ok) setLabReports(await parseJsonResponse(labsRes));
      } catch (error) {
        console.error("Error fetching history:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [authLoading, user, navigate]);

  const conditionsList = useMemo(
    () => Array.from(new Set(history.map((h) => h.condition))),
    [history]
  );

  const filtered = useMemo(
    () =>
      filterCondition === "all"
        ? history
        : history.filter((h) => h.condition === filterCondition),
    [history, filterCondition]
  );

  const handleDownloadReport = async (lab: LabReport) => {
    if (!lab.report_file_data || !lab.report_file_name) return;
    try {
      if (lab.report_file_data.startsWith("data:")) {
        const link = document.createElement("a");
        link.href = lab.report_file_data;
        link.download = lab.report_file_name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
      }

      const res = await apiFetch(lab.report_file_data);
      if (!res.ok) return;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = lab.report_file_name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (error) {
      console.error("Report download failed:", error);
    }
  };

  return (
    <AppShell
      title="Health History & Lab Records"
      subtitle="Complete timeline of your recorded vital signs and diagnostic laboratory reports."
      action={
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate("/trends")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <span>View Trends</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => navigate("/monitoring")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Reading</span>
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Total Vital Logs</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {history.length}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Tracked Categories</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {conditionsList.length}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Laboratory Reports</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {labReports.length}
          </div>
        </div>
      </div>

      <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-bold text-[#163B65]">Recorded Vital Measurements</h2>
            <p className="text-xs text-[#64748B]">Synced with HL7 FHIR Observation records</p>
          </div>

          {conditionsList.length > 0 && (
            <select
              value={filterCondition}
              onChange={(e) => setFilterCondition(e.target.value)}
              aria-label="Filter readings by condition"
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
            >
              <option value="all">All Conditions ({history.length})</option>
              {conditionsList.map((c) => (
                <option key={c} value={c}>
                  {getConditionName(c)}
                </option>
              ))}
            </select>
          )}
        </div>

        {loading ? (
          <div className="space-y-3">
            <div className="h-20 rounded-lg bg-[#F8FAFC] animate-pulse" />
            <div className="h-20 rounded-lg bg-[#F8FAFC] animate-pulse" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center bg-[#F8FAFC] rounded-lg">
            <p className="text-sm font-semibold text-[#163B65]">
              No health readings available yet. Add your first reading to start monitoring.
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              Your recorded measurements will appear here after your first entry.
            </p>
            <button
              type="button"
              onClick={() => navigate("/monitoring")}
              className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              Log First Reading
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {filtered.map((item) => {
              const risk = resolveReadingRisk(item);
              return (
                <div key={item.id} className="py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#163B65]">
                      <span>{getConditionName(item.condition)}</span>
                      <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                      <span className="text-xs font-normal text-[#64748B] tabular-nums">
                        {new Date(item.recorded_at).toLocaleString()}
                      </span>
                    </div>
                    <StatusBadge
                      status={risk}
                      label={risk === "Incomplete" ? "Incomplete Data" : `${risk} Risk`}
                    />
                  </div>
                  {item.risk_summary && (
                    <p className="mt-1.5 text-xs text-[#64748B]">{item.risk_summary}</p>
                  )}

                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                    {Object.entries(item.readings || {}).map(([name, value]) => (
                      <div key={name} className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                        <div className="text-[11px] text-[#64748B]">{getVitalLabel(name)}</div>
                        <div className="mt-0.5 text-sm font-bold text-[#1E293B] font-mono tabular-nums">
                          {value}{" "}
                          <span className="text-[11px] font-normal text-[#64748B]">
                            {getVitalUnit(name)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] p-6">
        <div className="mb-4">
          <h2 className="text-base font-bold text-[#163B65]">Diagnostic Laboratory Reports</h2>
          <p className="text-xs text-[#64748B]">Lab tests ordered by your physician</p>
        </div>

        {labReports.length === 0 ? (
          <p className="text-sm text-[#64748B] py-4">No laboratory tests ordered yet.</p>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {labReports.map((lab) => (
              <div key={lab.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#0D9488] shrink-0" />
                    <span className="text-sm font-semibold text-[#163B65]">{lab.test_name}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Ordered by {lab.doctor_name} · {lab.test_category} ·{" "}
                    {new Date(lab.requested_at).toLocaleDateString()}
                  </p>
                  {lab.result_summary && (
                    <p className="mt-2 text-xs text-[#1E293B] bg-[#F8FAFC] rounded-md px-3 py-2">
                      {lab.result_summary}
                      {lab.result_values &&
                        ` (${Object.entries(lab.result_values)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(", ")})`}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <StatusBadge status={lab.status} />
                  {lab.report_file_data && lab.report_file_name && (
                    <button
                      type="button"
                      onClick={() => handleDownloadReport(lab)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}

export default HealthHistory;