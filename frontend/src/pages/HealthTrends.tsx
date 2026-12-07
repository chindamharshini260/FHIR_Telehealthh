import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Plus } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "../layouts/AppShell";
import { useAuth } from "../context/AuthContext";
import { getConditionName, getRoleHomeRoute } from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

type HealthReading = {
  id: string;
  patient_id: string;
  condition: string;
  readings: Record<string, string>;
  recorded_at: string;
};

type TrendOption = {
  condition: string;
  field: string;
  label: string;
  unit: string;
};

const TREND_OPTIONS: TrendOption[] = [
  { condition: "hypertension", field: "systolic", label: "Systolic BP", unit: "mmHg" },
  { condition: "hypertension", field: "diastolic", label: "Diastolic BP", unit: "mmHg" },
  { condition: "hypertension", field: "heartRate", label: "Heart Rate", unit: "BPM" },
  { condition: "diabetes", field: "glucose", label: "Blood Glucose", unit: "mg/dL" },
  { condition: "diabetes", field: "hba1c", label: "HbA1c", unit: "%" },
  { condition: "diabetes", field: "weight", label: "Weight", unit: "kg" },
  { condition: "COPD", field: "spo2", label: "SpO2", unit: "%" },
  { condition: "COPD", field: "respiratoryRate", label: "Respiratory Rate", unit: "breaths/min" },
  { condition: "COPD", field: "heartRate", label: "Heart Rate", unit: "BPM" },
  { condition: "heart_disease", field: "systolic", label: "Systolic BP", unit: "mmHg" },
  { condition: "heart_disease", field: "diastolic", label: "Diastolic BP", unit: "mmHg" },
  { condition: "heart_disease", field: "heartRate", label: "Heart Rate", unit: "BPM" },
  { condition: "heart_disease", field: "spo2", label: "SpO2", unit: "%" },
  { condition: "asthma", field: "spo2", label: "SpO2", unit: "%" },
  { condition: "asthma", field: "respiratoryRate", label: "Respiratory Rate", unit: "breaths/min" },
  { condition: "asthma", field: "peakFlow", label: "Peak Flow", unit: "L/min" },
  { condition: "CKD", field: "creatinine", label: "Creatinine", unit: "mg/dL" },
  { condition: "CKD", field: "egfr", label: "eGFR", unit: "mL/min" },
  { condition: "CKD", field: "systolic", label: "Systolic BP", unit: "mmHg" },
  { condition: "obesity", field: "weight", label: "Weight", unit: "kg" },
  { condition: "obesity", field: "height", label: "Height", unit: "cm" },
  { condition: "obesity", field: "bmi", label: "BMI", unit: "kg/m2" },
  { condition: "thyroid", field: "tsh", label: "TSH", unit: "mIU/L" },
  { condition: "thyroid", field: "t3", label: "T3", unit: "ng/dL" },
  { condition: "thyroid", field: "t4", label: "T4", unit: "ug/dL" },
  { condition: "general", field: "systolic", label: "Systolic BP", unit: "mmHg" },
  { condition: "general", field: "diastolic", label: "Diastolic BP", unit: "mmHg" },
  { condition: "general", field: "heartRate", label: "Heart Rate", unit: "BPM" },
  { condition: "general", field: "spo2", label: "SpO2", unit: "%" },
  { condition: "general", field: "bmi", label: "BMI", unit: "kg/m2" },
  { condition: "other", field: "systolic", label: "Systolic BP", unit: "mmHg" },
  { condition: "other", field: "heartRate", label: "Heart Rate", unit: "BPM" },
  { condition: "other", field: "spo2", label: "SpO2", unit: "%" },
];

function HealthTrends() {
  const navigate = useNavigate();
  const { user, authLoading } = useAuth();

  const [history, setHistory] = useState<HealthReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTrend, setSelectedTrend] = useState("hypertension-systolic");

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

    apiFetch(`/api/health-readings/${encodeURIComponent(user.id)}`)
      .then((res) => (res.ok ? parseJsonResponse(res) : []))
      .then((data) => setHistory(data))
      .catch((err) => console.error("Error fetching trends:", err))
      .finally(() => setLoading(false));
  }, [authLoading, user, navigate]);

  const availableTrends = useMemo(
    () =>
      TREND_OPTIONS.filter((option) =>
        history.some(
          (item) =>
            item.condition.toLowerCase() === option.condition.toLowerCase() &&
            item.readings[option.field] !== undefined &&
            item.readings[option.field] !== ""
        )
      ),
    [history]
  );

  const selectedOption =
    availableTrends.find((o) => `${o.condition}-${o.field}` === selectedTrend) ||
    availableTrends[0] ||
    TREND_OPTIONS[0];

  const chartData = useMemo(() => {
    if (!selectedOption) return [];
    return history
      .filter(
        (item) =>
          item.condition.toLowerCase() === selectedOption.condition.toLowerCase() &&
          item.readings[selectedOption.field] !== undefined &&
          item.readings[selectedOption.field] !== ""
      )
      .map((item) => ({
        date: new Date(item.recorded_at).toLocaleDateString(undefined, {
          day: "2-digit",
          month: "short",
        }),
        fullDate: new Date(item.recorded_at).toLocaleString(),
        value: Number(item.readings[selectedOption.field]),
      }))
      .reverse();
  }, [history, selectedOption]);

  return (
    <AppShell
      title="Health Trends"
      subtitle="Visualize changes in your vital measurements over time."
      action={
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate("/history")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>History</span>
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
      {loading ? (
        <div className="h-96 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
      ) : availableTrends.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center max-w-xl mx-auto">
          <h2 className="text-lg font-bold text-[#163B65]">
            No health readings available yet. Add your first reading to start monitoring.
          </h2>
          <p className="mt-2 text-sm text-[#64748B]">
            Add health readings in Daily Monitoring to unlock interactive time-series charts.
          </p>
          <button
            type="button"
            onClick={() => navigate("/monitoring")}
            className="mt-5 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Log Health Reading
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
              <div>
                <h2 className="text-lg font-bold text-[#163B65]">{selectedOption.label}</h2>
                <p className="text-xs text-[#64748B]">
                  {getConditionName(selectedOption.condition)} · {selectedOption.unit} ·{" "}
                  <span className="tabular-nums">{chartData.length} records</span>
                </p>
              </div>

              <select
                value={`${selectedOption.condition}-${selectedOption.field}`}
                onChange={(e) => setSelectedTrend(e.target.value)}
                aria-label="Select measurement trend"
                className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm font-medium text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
              >
                {availableTrends.map((option) => (
                  <option
                    key={`${option.condition}-${option.field}`}
                    value={`${option.condition}-${option.field}`}
                  >
                    {getConditionName(option.condition)} — {option.label}
                  </option>
                ))}
              </select>
            </div>

            {chartData.length < 2 ? (
              <div className="py-12 text-center">
                <p className="text-sm font-semibold text-[#163B65]">
                  Add one more reading to draw a trend line
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Currently 1 reading recorded for {selectedOption.label}.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/monitoring")}
                  className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Add Another Reading
                </button>
              </div>
            ) : (
              <div className="mt-6 h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 10, right: 20, left: -10, bottom: 5 }}>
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
                      formatter={(value) => [`${value} ${selectedOption.unit}`, selectedOption.label]}
                      labelFormatter={(label, payload) => payload?.[0]?.payload?.fullDate || label}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="value"
                      name={`${selectedOption.label} (${selectedOption.unit})`}
                      stroke="#2563EB"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "#2563EB" }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {availableTrends.slice(0, 6).map((option) => {
              const matching = history.filter(
                (item) =>
                  item.condition.toLowerCase() === option.condition.toLowerCase() &&
                  item.readings[option.field] !== undefined
              );
              const latest = matching[0]?.readings[option.field] ?? "--";
              const isSelected =
                option.condition === selectedOption.condition && option.field === selectedOption.field;

              return (
                <button
                  key={`${option.condition}-${option.field}`}
                  type="button"
                  onClick={() => setSelectedTrend(`${option.condition}-${option.field}`)}
                  className={`text-left rounded-xl border p-5 transition-colors ${
                    isSelected
                      ? "bg-[#EFF6FF] border-[#2563EB]"
                      : "bg-white border-[#E2E8F0] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <div className="text-xs font-medium text-[#64748B]">
                    {getConditionName(option.condition)}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[#163B65]">{option.label}</div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-xl font-bold text-[#163B65] font-mono tabular-nums">
                      {latest}
                    </span>
                    <span className="text-xs text-[#64748B]">{option.unit}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default HealthTrends;