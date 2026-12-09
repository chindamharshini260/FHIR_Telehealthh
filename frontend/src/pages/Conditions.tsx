import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Save } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { ConditionSelector } from "../components/ConditionSelector";
import {
  ConditionDetailsForm,
  type ConditionDetailsMap,
  type OptionalBaselineReadingsMap,
} from "../components/ConditionDetailsForm";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiFetch, parseJsonResponse } from "../services/api";
import {
  fetchMyProfile,
  saveOnboardingProfile,
  type PatientConditionRecord,
  type PatientDemographics,
} from "../services/profileService";
import { getConditionName, getRoleHomeRoute } from "../utils/clinical";

function Conditions() {
  const navigate = useNavigate();
  const { user, authLoading, setOnboardingCompleted } = useAuth();
  const { showToast } = useToast();

  const [conditions, setConditions] = useState<PatientConditionRecord[]>([]);
  const [selectedConditions, setSelectedConditions] = useState<string[]>([]);
  const [hasNoDiagnosedConditions, setHasNoDiagnosedConditions] = useState(false);
  const [demographics, setDemographics] = useState<PatientDemographics>({});
  const [conditionDetails, setConditionDetails] = useState<ConditionDetailsMap>({});
  const [baselineReadings, setBaselineReadings] = useState<OptionalBaselineReadingsMap>({});
  const [generalNotes, setGeneralNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Hypertension ML baseline editor (optional)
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
  const [savingHypBaseline, setSavingHypBaseline] = useState(false);

  // Obesity lifestyle ML baseline editor (optional)
  const [obesityProfile, setObesityProfile] = useState({
    family_history_with_overweight: "",
    FAVC: "",
    FCVC: "",
    FAF: "",
    CH2O: "",
    CALC: "",
    MTRANS: "",
  });
  const [savingObBaseline, setSavingObBaseline] = useState(false);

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

    loadProfile();
  }, [authLoading, user, navigate]);

  const loadProfile = async () => {
    try {
      const bundle = await fetchMyProfile();
      setConditions(bundle.conditions || []);
      setHasNoDiagnosedConditions(Boolean(bundle.profile?.has_no_diagnosed_conditions));
      setDemographics(bundle.profile?.demographics || {});
      setGeneralNotes(bundle.profile?.general_notes || "");

      setSelectedConditions((bundle.conditions || []).map((c) => c.condition));
      const detailsMap: ConditionDetailsMap = {};
      (bundle.conditions || []).forEach((c) => {
        if (c.condition_details) {
          detailsMap[c.condition] = Object.fromEntries(
            Object.entries(c.condition_details).map(([k, v]) => [k, String(v ?? "")])
          );
        }
        if (c.condition.toLowerCase() === "hypertension" && c.ml_profile) {
          const mp = c.ml_profile;
          setHypertensionProfile({
            male: mp.male !== undefined ? String(mp.male) : "",
            age: mp.age !== undefined ? String(mp.age) : "",
            currentSmoker: mp.currentSmoker !== undefined ? String(mp.currentSmoker) : "",
            cigsPerDay: mp.cigsPerDay !== undefined ? String(mp.cigsPerDay) : "",
            BPMeds: mp.BPMeds !== undefined ? String(mp.BPMeds) : "",
            diabetes: mp.diabetes !== undefined ? String(mp.diabetes) : "",
            totChol: mp.totChol !== undefined ? String(mp.totChol) : "",
            BMI: mp.BMI !== undefined ? String(mp.BMI) : "",
            glucose: mp.glucose !== undefined ? String(mp.glucose) : "",
          });
        }
        if (c.condition.toLowerCase() === "obesity" && c.ml_profile) {
          const mp = c.ml_profile;
          setObesityProfile({
            family_history_with_overweight:
              mp.family_history_with_overweight !== undefined
                ? String(mp.family_history_with_overweight)
                : "",
            FAVC: mp.FAVC !== undefined ? String(mp.FAVC) : "",
            FCVC: mp.FCVC !== undefined ? String(mp.FCVC) : "",
            FAF: mp.FAF !== undefined ? String(mp.FAF) : "",
            CH2O: mp.CH2O !== undefined ? String(mp.CH2O) : "",
            CALC: mp.CALC !== undefined ? String(mp.CALC) : "",
            MTRANS: mp.MTRANS !== undefined ? String(mp.MTRANS) : "",
          });
        }
      });
      setConditionDetails(detailsMap);
    } catch (error) {
      console.error("Profile fetch error:", error);
    } finally {
      setLoading(false);
    }
  };

  const toggleCondition = (condition: string) => {
    setHasNoDiagnosedConditions(false);
    setSelectedConditions((prev) => {
      const exists = prev.some((c) => c.toLowerCase() === condition.toLowerCase());
      if (exists) {
        return prev.filter((c) => c.toLowerCase() !== condition.toLowerCase());
      }
      return [...prev, condition];
    });
  };

  const toggleNoCondition = () => {
    setHasNoDiagnosedConditions((prev) => {
      const next = !prev;
      if (next) setSelectedConditions([]);
      return next;
    });
  };

  const handleSaveProfile = async () => {
    if (!hasNoDiagnosedConditions && selectedConditions.length === 0) {
      showToast("Select at least one condition or choose 'No diagnosed condition'.", "error");
      return;
    }
    if (
      selectedConditions.some((c) => c.toLowerCase() === "other") &&
      !String(conditionDetails["other"]?.custom_name || "").trim()
    ) {
      showToast("Please specify your 'Other' condition name.", "error");
      return;
    }

    setSaving(true);
    try {
      const initialReadings = Object.entries(baselineReadings)
        .map(([condition, fields]) => ({
          condition,
          readings: Object.fromEntries(
            Object.entries(fields).filter(([, v]) => String(v).trim() !== "")
          ),
        }))
        .filter((entry) => Object.keys(entry.readings).length > 0);

      await saveOnboardingProfile({
        hasNoDiagnosedConditions,
        selectedConditions: hasNoDiagnosedConditions
          ? []
          : selectedConditions.map((condition) => ({
              condition,
              details: conditionDetails[condition] || {},
              notes: conditionDetails[condition]?.history_notes || undefined,
            })),
        demographics,
        generalNotes,
        initialReadings,
      });

      setOnboardingCompleted(true);
      setBaselineReadings({});
      await loadProfile();
      showToast("Health profile and condition settings updated.", "success");
    } catch (err: any) {
      showToast(err?.message || "Unable to save health profile.", "error");
    } finally {
      setSaving(false);
    }
  };

  const saveHypertensionBaseline = async () => {
    if (!user) return;
    if (
      hypertensionProfile.male === "" ||
      hypertensionProfile.age === "" ||
      hypertensionProfile.totChol === "" ||
      hypertensionProfile.glucose === ""
    ) {
      showToast("Enter biological sex, age, total cholesterol, and baseline glucose.", "error");
      return;
    }
    setSavingHypBaseline(true);
    try {
      const res = await apiFetch("/api/patient-conditions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: user.id,
          condition: "hypertension",
          mlProfile: {
            male: Number(hypertensionProfile.male),
            age: Number(hypertensionProfile.age),
            currentSmoker: Number(hypertensionProfile.currentSmoker || 0),
            cigsPerDay: Number(hypertensionProfile.cigsPerDay || 0),
            BPMeds: Number(hypertensionProfile.BPMeds || 0),
            diabetes: Number(hypertensionProfile.diabetes || 0),
            totChol: Number(hypertensionProfile.totChol),
            BMI: Number(hypertensionProfile.BMI || 24),
            glucose: Number(hypertensionProfile.glucose),
          },
        }),
      });
      if (!res.ok) {
        const d = await parseJsonResponse(res);
        showToast(d.message || "Failed to update hypertension baseline", "error");
        return;
      }
      await loadProfile();
      showToast("Hypertension clinical baseline saved for risk modeling.", "success");
    } catch {
      showToast("Unable to save hypertension baseline.", "error");
    } finally {
      setSavingHypBaseline(false);
    }
  };

  const saveObesityBaseline = async () => {
    if (!user) return;
    const filledFields: Record<string, any> = {};
    if (obesityProfile.family_history_with_overweight)
      filledFields.family_history_with_overweight = obesityProfile.family_history_with_overweight;
    if (obesityProfile.FAVC) filledFields.FAVC = obesityProfile.FAVC;
    if (obesityProfile.FCVC !== "") filledFields.FCVC = Number(obesityProfile.FCVC);
    if (obesityProfile.FAF !== "") filledFields.FAF = Number(obesityProfile.FAF);
    if (obesityProfile.CH2O !== "") filledFields.CH2O = Number(obesityProfile.CH2O);
    if (obesityProfile.CALC) filledFields.CALC = obesityProfile.CALC;
    if (obesityProfile.MTRANS) filledFields.MTRANS = obesityProfile.MTRANS;

    if (Object.keys(filledFields).length < 2) {
      showToast("Fill in at least 2 lifestyle fields to enable Obesity ML behavioral scoring.", "error");
      return;
    }

    setSavingObBaseline(true);
    try {
      const res = await apiFetch("/api/patient-conditions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: user.id,
          condition: "obesity",
          mlProfile: filledFields,
        }),
      });
      if (!res.ok) {
        const d = await parseJsonResponse(res);
        showToast(d.message || "Failed to update obesity lifestyle baseline", "error");
        return;
      }
      await loadProfile();
      showToast("Obesity lifestyle profile saved for hybrid ML + WHO BMI scoring.", "success");
    } catch {
      showToast("Unable to save obesity lifestyle baseline.", "error");
    } finally {
      setSavingObBaseline(false);
    }
  };

  return (
    <AppShell
      title="My Health Profile & Conditions"
      subtitle="Update your diagnosed conditions, background details, and preventive monitoring preferences."
      action={
        <button
          type="button"
          onClick={() => navigate("/monitoring")}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
        >
          <span>Log Vitals</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      }
    >
      {/* Current Saved Conditions Summary */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-6 mb-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-bold text-[#163B65]">Saved Clinical Profile Summary</h2>
            <p className="text-xs text-[#64748B]">
              Distinguishes patient-reported conditions from doctor-verified diagnoses
            </p>
          </div>
          <span className="text-xs font-semibold text-[#0D9488] tabular-nums">
            {hasNoDiagnosedConditions && conditions.length === 0
              ? "General Wellness Mode"
              : `${conditions.length} active`}
          </span>
        </div>

        {loading ? (
          <div className="h-20 rounded-lg bg-[#F8FAFC] animate-pulse" />
        ) : hasNoDiagnosedConditions && conditions.length === 0 ? (
          <div className="py-5 px-4 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] text-xs text-[#163B65] flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-[#0D9488] shrink-0" />
            <span>
              You are currently set to <strong>No diagnosed condition</strong> (general preventive
              wellness monitoring).
            </span>
          </div>
        ) : conditions.length === 0 ? (
          <div className="py-6 text-center text-sm text-[#64748B] bg-[#F8FAFC] rounded-lg">
            No conditions saved yet. Select your health status below.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {conditions.map((item) => {
              const verified = item.verification_status === "doctor_verified";
              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#163B65] truncate">
                      {getConditionName(item.condition, item.condition_details)}
                    </div>
                    <div className="text-xs text-[#64748B] mt-0.5">
                      {verified
                        ? `Verified by ${item.verified_by || "Physician"}`
                        : "Patient-Reported"}
                    </div>
                  </div>
                  <StatusBadge
                    status={verified ? "approved" : "pending"}
                    label={verified ? "Doctor-Verified" : "Patient-Reported"}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Editable Condition Selection + Condition Details */}
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-6 space-y-6">
        <ConditionSelector
          selectedConditions={selectedConditions}
          hasNoDiagnosedConditions={hasNoDiagnosedConditions}
          onToggleCondition={toggleCondition}
          onToggleNoCondition={toggleNoCondition}
        />

        <ConditionDetailsForm
          selectedConditions={selectedConditions}
          hasNoDiagnosedConditions={hasNoDiagnosedConditions}
          demographics={demographics}
          onChangeDemographics={setDemographics}
          conditionDetails={conditionDetails}
          onChangeConditionDetail={(cond, key, val) =>
            setConditionDetails((prev) => ({
              ...prev,
              [cond]: { ...(prev[cond] || {}), [key]: val },
            }))
          }
          baselineReadings={baselineReadings}
          onChangeBaselineReading={(cond, field, val) =>
            setBaselineReadings((prev) => ({
              ...prev,
              [cond]: { ...(prev[cond] || {}), [field]: val },
            }))
          }
          generalNotes={generalNotes}
          onChangeGeneralNotes={setGeneralNotes}
        />

        <div className="pt-4 border-t border-[#E2E8F0] flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveProfile}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving..." : "Save Health Profile"}</span>
          </button>
        </div>
      </section>

      {/* Optional Hypertension Clinical ML Baseline Panel */}
      {selectedConditions.some((c) => c.toLowerCase() === "hypertension") && (
        <section className="mt-6 bg-white rounded-xl border border-[#BFDBFE] p-6">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#163B65]">
              Hypertension Clinical ML Baseline (Optional)
            </h2>
            <p className="text-xs text-[#64748B]">
              Provide lipid and metabolic baseline values if you want to unlock the Hypertension ML
              risk classifier on your dashboard.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Biological Sex</label>
              <select
                value={hypertensionProfile.male}
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, male: e.target.value })
                }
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
                value={hypertensionProfile.age}
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, age: e.target.value })
                }
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Total Cholesterol (mg/dL)
              </label>
              <input
                type="number"
                placeholder="195"
                value={hypertensionProfile.totChol}
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, totChol: e.target.value })
                }
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Baseline Glucose (mg/dL)
              </label>
              <input
                type="number"
                placeholder="95"
                value={hypertensionProfile.glucose}
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, glucose: e.target.value })
                }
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
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, BMI: e.target.value })
                }
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">On BP Meds?</label>
              <select
                value={hypertensionProfile.BPMeds}
                onChange={(e) =>
                  setHypertensionProfile({ ...hypertensionProfile, BPMeds: e.target.value })
                }
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="0">No</option>
                <option value="1">Yes</option>
              </select>
            </div>
          </div>

          <div className="mt-4">
            <button
              type="button"
              disabled={savingHypBaseline}
              onClick={saveHypertensionBaseline}
              className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
            >
              {savingHypBaseline ? "Saving Baseline..." : "Save Hypertension ML Baseline"}
            </button>
          </div>
        </section>
      )}

      {/* Optional Obesity Lifestyle ML Baseline Panel */}
      {selectedConditions.some((c) => c.toLowerCase() === "obesity") && (
        <section className="mt-6 bg-white rounded-xl border border-[#BFDBFE] p-6">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#163B65]">
              Obesity Lifestyle ML Profile (Optional)
            </h2>
            <p className="text-xs text-[#64748B]">
              Share dietary and activity habits to pair WHO BMI assessment with the Random Forest
              behavioral propensity model.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Family History of Overweight?
              </label>
              <select
                value={obesityProfile.family_history_with_overweight}
                onChange={(e) =>
                  setObesityProfile({
                    ...obesityProfile,
                    family_history_with_overweight: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Frequent High-Calorie Foods?
              </label>
              <select
                value={obesityProfile.FAVC}
                onChange={(e) => setObesityProfile({ ...obesityProfile, FAVC: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Vegetable Intake Score (1-3)
              </label>
              <select
                value={obesityProfile.FCVC}
                onChange={(e) => setObesityProfile({ ...obesityProfile, FCVC: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="1">1 (Rarely)</option>
                <option value="2">2 (Sometimes)</option>
                <option value="3">3 (Always)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Weekly Physical Activity (0-3)
              </label>
              <select
                value={obesityProfile.FAF}
                onChange={(e) => setObesityProfile({ ...obesityProfile, FAF: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="0">0 (None)</option>
                <option value="1">1 (1-2 days/wk)</option>
                <option value="2">2 (2-4 days/wk)</option>
                <option value="3">3 (4+ days/wk)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Daily Water Intake (Liters)
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="5"
                placeholder="2.0"
                value={obesityProfile.CH2O}
                onChange={(e) => setObesityProfile({ ...obesityProfile, CH2O: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Primary Transportation
              </label>
              <select
                value={obesityProfile.MTRANS}
                onChange={(e) => setObesityProfile({ ...obesityProfile, MTRANS: e.target.value })}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="Walking">Walking</option>
                <option value="Bike">Bicycle</option>
                <option value="Public_Transportation">Public Transit</option>
                <option value="Automobile">Automobile</option>
                <option value="Motorbike">Motorbike</option>
              </select>
            </div>
          </div>

          <div className="mt-4">
            <button
              type="button"
              disabled={savingObBaseline}
              onClick={saveObesityBaseline}
              className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
            >
              {savingObBaseline ? "Saving Profile..." : "Save Obesity Lifestyle Profile"}
            </button>
          </div>
        </section>
      )}
    </AppShell>
  );
}

export default Conditions;