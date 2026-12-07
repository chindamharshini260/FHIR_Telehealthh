import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Download, FileUp, FlaskConical, Play, Search, X } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getRoleHomeRoute } from "../utils/clinical";
import { apiFetch } from "../services/api";

type LabReport = {
  id: string;
  patient_id: string;
  patient_name: string;
  doctor_id: string;
  doctor_name: string;
  test_name: string;
  test_category: string;
  priority: "routine" | "urgent";
  status: "pending" | "in_progress" | "completed";
  notes: string | null;
  result_summary: string | null;
  result_values: Record<string, string> | null;
  report_file_name: string | null;
  report_file_data: string | null;
  requested_at: string;
  completed_at: string | null;
};

function LabDashboard() {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();
  const { showToast } = useToast();

  const [reports, setReports] = useState<LabReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Active report modal
  const [activeReport, setActiveReport] = useState<LabReport | null>(null);
  const [resultSummary, setResultSummary] = useState("");
  const [analyteName, setAnalyteName] = useState("");
  const [analyteValue, setAnalyteValue] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileData, setFileData] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/");
      return;
    }
    const role = (user.role || "").toLowerCase().trim();
    if (role !== "lab_technician" && role !== "lab") {
      navigate(getRoleHomeRoute(role, onboardingCompleted));
      return;
    }

    fetchReports();
  }, [authLoading, navigate, onboardingCompleted, user]);

  const fetchReports = async () => {
    try {
      const res = await apiFetch("/api/lab-reports");
      if (res.ok) setReports(await res.json());
    } catch (error) {
      console.error("Failed to fetch lab reports:", error);
    } finally {
      setLoading(false);
    }
  };

  const markInProgress = async (reportId: string) => {
    try {
      const res = await apiFetch(`/api/lab-reports/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "in_progress" }),
      });
      if (res.ok) {
        showToast("Sample status updated to In Progress.", "info");
        await fetchReports();
      }
    } catch {
      showToast("Failed to update status.", "error");
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setFileData(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const submitResults = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeReport) return;
    if (!resultSummary.trim()) {
      showToast("Please enter a diagnostic result summary.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const resultValues =
        analyteName.trim() && analyteValue.trim()
          ? { [analyteName.trim()]: analyteValue.trim() }
          : undefined;

      const res = await apiFetch(`/api/lab-reports/${activeReport.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "completed",
          resultSummary: resultSummary.trim(),
          resultValues,
          reportFileName: fileName || null,
          reportFileData: fileData || null,
        }),
      });

      if (!res.ok) {
        showToast("Failed to publish lab report.", "error");
        return;
      }

      showToast("Laboratory report published and shared with physician & patient.", "success");
      setActiveReport(null);
      setResultSummary("");
      setAnalyteName("");
      setAnalyteValue("");
      setFileName("");
      setFileData("");
      await fetchReports();
    } catch {
      showToast("Unable to submit laboratory report.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return reports.filter((r) => {
      const statusOk = statusFilter === "all" || r.status === statusFilter;
      const searchOk =
        !q ||
        r.patient_name.toLowerCase().includes(q) ||
        r.test_name.toLowerCase().includes(q) ||
        r.doctor_name.toLowerCase().includes(q);
      return statusOk && searchOk;
    });
  }, [reports, statusFilter, searchQuery]);

  const counts = useMemo(
    () => ({
      total: reports.length,
      pending: reports.filter((r) => r.status === "pending").length,
      inProgress: reports.filter((r) => r.status === "in_progress").length,
      completed: reports.filter((r) => r.status === "completed").length,
    }),
    [reports]
  );

  return (
    <AppShell
      title="Laboratory Operations"
      subtitle="Process assigned diagnostic requests, enter test measurements, and upload verified reports."
    >
      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Assigned Requests</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {counts.total}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Total lab orders</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Pending Collection</span>
          <div className="mt-2 text-2xl font-bold text-[#F59E0B] font-mono tabular-nums">
            {counts.pending}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Awaiting processing</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">In Analysis</span>
          <div className="mt-2 text-2xl font-bold text-[#2563EB] font-mono tabular-nums">
            {counts.inProgress}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Active assays</p>
        </div>
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Completed Reports</span>
          <div className="mt-2 text-2xl font-bold text-[#16A34A] font-mono tabular-nums">
            {counts.completed}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Released to clinician</p>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="mt-6 bg-white rounded-xl border border-[#E2E8F0] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search patient, test name, or physician..."
            className="w-full rounded-lg border border-[#E2E8F0] pl-10 pr-3.5 py-2 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] overflow-x-auto">
          {[
            { key: "all", label: "All" },
            { key: "pending", label: "Pending" },
            { key: "in_progress", label: "In Progress" },
            { key: "completed", label: "Completed" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.key
                  ? "bg-white text-[#163B65] shadow-sm"
                  : "text-[#64748B] hover:text-[#1E293B]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lab Worklist */}
      <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#163B65]">Laboratory Queue &amp; Records</h2>
            <p className="text-xs text-[#64748B]">Patient test orders, assay status, and uploaded reports</p>
          </div>
          <span className="text-xs font-semibold text-[#64748B] tabular-nums">
            {filtered.length} records
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-16 rounded-lg bg-[#F8FAFC] animate-pulse" />
            <div className="h-16 rounded-lg bg-[#F8FAFC] animate-pulse" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <FlaskConical className="h-8 w-8 text-[#94A3B8] mx-auto" />
            <p className="mt-2 text-sm font-semibold text-[#163B65]">No laboratory requests match</p>
            <p className="mt-1 text-xs text-[#64748B]">
              Try adjusting your filter or search query.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {filtered.map((req) => (
              <div key={req.id} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[#163B65]">{req.test_name}</h3>
                    <span className="text-xs text-[#64748B]">· {req.test_category}</span>
                    {req.priority === "urgent" && <StatusBadge status="urgent" label="Urgent" />}
                  </div>

                  <p className="mt-1 text-xs text-[#64748B]">
                    Patient: <strong className="text-[#1E293B]">{req.patient_name}</strong> ({req.patient_id}) ·
                    Ordered by {req.doctor_name} ·{" "}
                    <span className="tabular-nums">
                      {new Date(req.requested_at).toLocaleString()}
                    </span>
                  </p>

                  {req.notes && (
                    <p className="mt-1.5 text-xs text-[#64748B]">Instructions: {req.notes}</p>
                  )}

                  {req.result_summary && (
                    <div className="mt-2.5 rounded-lg bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#1E293B]">
                      <span className="font-semibold text-[#163B65]">Result:</span> {req.result_summary}
                      {req.result_values && (
                        <span className="ml-2 font-mono text-[#0D9488]">
                          [{Object.entries(req.result_values)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(" · ")}]
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <StatusBadge status={req.status} />

                  {req.status === "pending" && (
                    <button
                      type="button"
                      onClick={() => markInProgress(req.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#163B65] hover:bg-[#F8FAFC]"
                    >
                      <Play className="h-3.5 w-3.5 text-[#2563EB]" />
                      <span>Start Assay</span>
                    </button>
                  )}

                  {req.status !== "completed" && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveReport(req);
                        setResultSummary(req.result_summary || "");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Enter Results &amp; Upload</span>
                    </button>
                  )}

                  {req.status === "completed" && req.report_file_data && req.report_file_name && (
                    <a
                      href={req.report_file_data}
                      download={req.report_file_name}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{req.report_file_name}</span>
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Enter Results / Upload Report Modal */}
      {activeReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#163B65]/30 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <div>
                <h2 className="text-base font-bold text-[#163B65]">Publish Laboratory Report</h2>
                <p className="text-xs text-[#64748B]">
                  {activeReport.test_name} · {activeReport.patient_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveReport(null)}
                className="p-1 text-[#64748B] hover:text-[#1E293B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={submitResults} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Primary Analyte / Marker
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. HbA1c"
                    value={analyteName}
                    onChange={(e) => setAnalyteName(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Measured Value &amp; Unit
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 6.4 %"
                    value={analyteValue}
                    onChange={(e) => setAnalyteValue(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                  Diagnostic Summary / Interpretation
                </label>
                <textarea
                  rows={3}
                  placeholder="Enter verified findings and reference range notes..."
                  value={resultSummary}
                  onChange={(e) => setResultSummary(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                  Attach Report File (PDF, CSV, or Image)
                </label>
                <input
                  type="file"
                  accept=".pdf,.txt,.csv,.png,.jpg,.jpeg"
                  onChange={handleFileChange}
                  className="w-full text-xs text-[#64748B] file:mr-3 file:rounded-lg file:border file:border-[#E2E8F0] file:bg-[#F8FAFC] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#163B65] hover:file:bg-[#EFF6FF]"
                />
                {fileName && (
                  <p className="mt-1 text-xs text-[#0D9488]">Attached: {fileName}</p>
                )}
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveReport(null)}
                  className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-medium text-[#1E293B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {submitting ? "Publishing..." : "Publish Report"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default LabDashboard;
