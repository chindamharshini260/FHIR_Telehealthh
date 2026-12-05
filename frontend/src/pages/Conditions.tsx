import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Check, Plus } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";
import { getConditionName, getRoleHomeRoute } from "../utils/clinical";
import { apiFetch } from "../services/api";

type PatientCondition = {
  id: string;
  condition: string;
  created_at: string;
};

const AVAILABLE_CONDITIONS = [
  { value: "hypertension", name: "Hypertension", description: "Blood pressure and heart rate tracking" },
  { value: "diabetes", name: "Diabetes", description: "Blood glucose, HbA1c, and metabolic profile" },
  { value: "COPD", name: "COPD", description: "Oxygen saturation and respiratory effort" },
  { value: "heart_disease", name: "Heart Disease", description: "Cardiovascular vitals and oxygenation" },
  { value: "asthma", name: "Asthma", description: "Breathing rate, SpO2, and peak expiratory flow" },
  { value: "CKD", name: "Chronic Kidney Disease", description: "Creatinine, eGFR, and systolic blood pressure" },
  { value: "obesity", name: "Obesity", description: "Weight, height, and calculated BMI" },
  { value: "thyroid", name: "Thyroid Disorder", description: "TSH, T3, and T4 hormone balance" },
];

function Conditions() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const loggedInUser = JSON.parse(localStorage.getItem("loggedInUser") || "null");
  const [conditions, setConditions] = useState<PatientCondition[]>([]);
  const [adding, setAdding] = useState("");
  const [showHypertensionForm, setShowHypertensionForm] = useState(false);

  const [hypertensionProfile, setHypertensionProfile] = useState({
    male: "",
    age: "",
    currentSmoker: "",
    cigsPerDay: "",
    BPMeds: "",
    diabetes: "",
    totChol: "",
    BMI: "",
    glucose: "",
  });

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

    fetchConditions();
  }, [navigate, loggedInUser?.id]);

  const fetchConditions = async () => {
    try {
      const response = await apiFetch(`/api/patient-conditions/${loggedInUser.id}`);
      if (response.ok) {
        setConditions(await response.json());
      }
    } catch (error) {
      console.error("Condition fetch error:", error);
    }
  };

  const addCondition = async (condition: string, mlProfile?: Record<string, number>) => {
    setAdding(condition);
    try {
      const response = await apiFetch("/api/patient-conditions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: loggedInUser.id,
          condition,
          mlProfile,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        showToast(data.message || "Failed to add condition", "error");
        return;
      }

      await fetchConditions();
      setShowHypertensionForm(false);
      setHypertensionProfile({
        male: "",
        age: "",
        currentSmoker: "",
        cigsPerDay: "",
        BPMeds: "",
        diabetes: "",
        totChol: "",
        BMI: "",
        glucose: "",
      });
      showToast(`${getConditionName(condition)} added to your monitoring plan.`, "success");
    } catch (error) {
      console.error("Add condition error:", error);
      showToast("Unable to add condition.", "error");
    } finally {
      setAdding("");
    }
  };

  const isAdded = (condition: string) =>
    conditions.some((item) => item.condition.toLowerCase() === condition.toLowerCase());

  return (
    <AppShell
      title="My Health Conditions"
      subtitle="Select and manage the chronic conditions included in your daily monitoring schedule."
      action={
        <button
          type="button"
          onClick={() => navigate("/monitoring")}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
        >
          <span>Continue to Monitoring</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      }
    >
      {/* Active Conditions */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-bold text-[#163B65]">Active Monitored Conditions</h2>
            <p className="text-xs text-[#64748B]">Currently enabled on your daily vitals checklist</p>
          </div>
          <span className="text-xs font-semibold text-[#0D9488] tabular-nums">
            {conditions.length} active
          </span>
        </div>

        {conditions.length === 0 ? (
          <div className="py-8 text-center text-sm text-[#64748B] bg-[#F8FAFC] rounded-lg">
            No conditions selected yet. Choose one or more conditions below to begin.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {conditions.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#163B65] truncate">
                    {getConditionName(item.condition)}
                  </div>
                  <div className="text-xs text-[#64748B] mt-0.5">
                    Added {new Date(item.created_at).toLocaleDateString()}
                  </div>
                </div>
                <StatusBadge status="approved" label="Active" />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Hypertension Clinical Baseline Form Modal / Inline Panel */}
      {showHypertensionForm && (
        <section className="mt-6 bg-white rounded-xl border border-[#BFDBFE] p-6">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#163B65]">
              Hypertension Clinical Baseline Profile
            </h2>
            <p className="text-xs text-[#64748B]">
              Enter these clinical baseline details once so your physician can run hypertension risk modeling.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Biological Sex</label>
              <select
                value={hypertensionProfile.male}
                onChange={(e) => setHypertensionProfile({ ...hypertensionProfile, male: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="1">Male</option>
                <option value="0">Female</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Age (years)</label>
              <input
                type="number"
                placeholder="45"
                value={hypertensionProfile.age}
                onChange={(e) => setHypertensionProfile({ ...hypertensionProfile, age: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Current Smoker?</label>
              <select
                value={hypertensionProfile.currentSmoker}
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, currentSmoker: e.target.value })
                }
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="1">Yes</option>
                <option value="0">No</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Cigarettes / Day</label>
              <input
                type="number"
                placeholder="0"
                value={hypertensionProfile.cigsPerDay}
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, cigsPerDay: e.target.value })
                }
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">On BP Medication?</label>
              <select
                value={hypertensionProfile.BPMeds}
                onChange={(e) => setHypertensionProfile({ ...hypertensionProfile, BPMeds: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="1">Yes</option>
                <option value="0">No</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Diagnosed Diabetes?</label>
              <select
                value={hypertensionProfile.diabetes}
                onChange={(e) => setHypertensionProfile({ ...hypertensionProfile, diabetes: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="1">Yes</option>
                <option value="0">No</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Total Cholesterol (mg/dL)</label>
              <input
                type="number"
                placeholder="195"
                value={hypertensionProfile.totChol}
                onChange={(e) => setHypertensionProfile({ ...hypertensionProfile, totChol: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">BMI (kg/m2)</label>
              <input
                type="number"
                step="0.1"
                placeholder="24.5"
                value={hypertensionProfile.BMI}
                onChange={(e) => setHypertensionProfile({ ...hypertensionProfile, BMI: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Baseline Glucose (mg/dL)</label>
              <input
                type="number"
                placeholder="95"
                value={hypertensionProfile.glucose}
                onChange={(e) => setHypertensionProfile({ ...hypertensionProfile, glucose: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              disabled={adding === "hypertension"}
              onClick={() => {
                if (
                  hypertensionProfile.male === "" ||
                  hypertensionProfile.age === "" ||
                  hypertensionProfile.currentSmoker === "" ||
                  hypertensionProfile.BPMeds === "" ||
                  hypertensionProfile.diabetes === ""
                ) {
                  showToast("Please complete all required hypertension profile fields.", "error");
                  return;
                }
                addCondition("hypertension", {
                  male: Number(hypertensionProfile.male),
                  age: Number(hypertensionProfile.age),
                  currentSmoker: Number(hypertensionProfile.currentSmoker),
                  cigsPerDay: Number(hypertensionProfile.cigsPerDay || 0),
                  BPMeds: Number(hypertensionProfile.BPMeds),
                  diabetes: Number(hypertensionProfile.diabetes),
                  totChol: Number(hypertensionProfile.totChol || 190),
                  BMI: Number(hypertensionProfile.BMI || 24),
                  glucose: Number(hypertensionProfile.glucose || 95),
                });
              }}
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {adding === "hypertension" ? "Saving..." : "Save Hypertension Profile"}
            </button>
            <button
              type="button"
              onClick={() => setShowHypertensionForm(false)}
              className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {/* Available Conditions Catalog */}
      <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] p-6">
        <div className="mb-4">
          <h2 className="text-base font-bold text-[#163B65]">Available Monitoring Programs</h2>
          <p className="text-xs text-[#64748B]">Add conditions recommended by your physician</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {AVAILABLE_CONDITIONS.map((c) => {
            const added = isAdded(c.value);
            const isAdding = adding === c.value;
            return (
              <div
                key={c.value}
                className="rounded-lg border border-[#E2E8F0] p-4 flex items-center justify-between gap-4 hover:bg-[#F8FAFC] transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#163B65]">{c.name}</div>
                  <div className="text-xs text-[#64748B] mt-0.5">{c.description}</div>
                </div>
                <button
                  type="button"
                  disabled={added || isAdding}
                  onClick={() => {
                    if (c.value === "hypertension") {
                      setShowHypertensionForm(true);
                    } else {
                      addCondition(c.value);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    added
                      ? "bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]"
                      : "bg-[#EFF6FF] text-[#2563EB] hover:bg-[#2563EB] hover:text-white"
                  }`}
                >
                  {added ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Added</span>
                    </>
                  ) : isAdding ? (
                    <span>Adding...</span>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </AppShell>
  );
}

export default Conditions;