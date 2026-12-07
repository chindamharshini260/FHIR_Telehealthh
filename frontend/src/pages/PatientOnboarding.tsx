import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck } from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { ConditionSelector } from "../components/ConditionSelector";
import {
  ConditionDetailsForm,
  type ConditionDetailsMap,
  type OptionalBaselineReadingsMap,
} from "../components/ConditionDetailsForm";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  fetchMyProfile,
  saveOnboardingProfile,
  type PatientDemographics,
} from "../services/profileService";
import { getRoleHomeRoute } from "../utils/clinical";

export default function PatientOnboarding() {
  const navigate = useNavigate();
  const { user, authLoading, setOnboardingCompleted, logout } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [selectedConditions, setSelectedConditions] = useState<string[]>([]);
  const [hasNoDiagnosedConditions, setHasNoDiagnosedConditions] = useState(false);
  const [demographics, setDemographics] = useState<PatientDemographics>({});
  const [conditionDetails, setConditionDetails] = useState<ConditionDetailsMap>({});
  const [baselineReadings, setBaselineReadings] = useState<OptionalBaselineReadingsMap>({});
  const [generalNotes, setGeneralNotes] = useState("");
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/login?role=patient");
      return;
    }
    const role = (user.role || "").toLowerCase().trim();
    if (role !== "patient") {
      navigate(getRoleHomeRoute(role));
      return;
    }

    fetchMyProfile()
      .then((bundle) => {
        if (bundle.profile) {
          setHasNoDiagnosedConditions(Boolean(bundle.profile.has_no_diagnosed_conditions));
          setDemographics(bundle.profile.demographics || {});
          setGeneralNotes(bundle.profile.general_notes || "");
        }
        if (bundle.conditions?.length > 0) {
          setSelectedConditions(bundle.conditions.map((c) => c.condition));
          const detailsMap: ConditionDetailsMap = {};
          bundle.conditions.forEach((c) => {
            if (c.condition_details) {
              detailsMap[c.condition] = Object.fromEntries(
                Object.entries(c.condition_details).map(([k, v]) => [k, String(v ?? "")])
              );
            }
          });
          setConditionDetails(detailsMap);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingExisting(false));
  }, [authLoading, user, navigate]);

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
      if (next) {
        setSelectedConditions([]);
      }
      return next;
    });
  };

  const handleNextStep = () => {
    if (!hasNoDiagnosedConditions && selectedConditions.length === 0) {
      showToast(
        "Please select at least one condition or choose 'No diagnosed condition'.",
        "error"
      );
      return;
    }
    setStep(2);
  };

  const handleSubmit = async () => {
    if (!hasNoDiagnosedConditions && selectedConditions.length === 0) {
      showToast("Please select your health status before finishing.", "error");
      setStep(1);
      return;
    }

    if (
      selectedConditions.some((c) => c.toLowerCase() === "other") &&
      !String(conditionDetails["other"]?.custom_name || "").trim()
    ) {
      showToast("Please enter the name of your 'Other' diagnosed condition.", "error");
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
      showToast("Your personalized health dashboard is ready.", "success");
      navigate("/dashboard");
    } catch (error: any) {
      showToast(error?.message || "Failed to save onboarding profile.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex flex-col">
      <header className="bg-white border-b border-[#E2E8F0]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BrandLogo />
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs font-medium text-[#64748B]">
              Signed in as <strong className="text-[#163B65]">{user?.name}</strong>
            </span>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate("/");
              }}
              className="rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC]"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {/* Progress Header */}
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#0D9488]">
                <ClipboardCheck className="h-4 w-4" />
                <span>Personalized Patient Onboarding</span>
              </div>
              <h1 className="mt-1.5 text-2xl font-bold text-[#163B65]">
                Set up your health monitoring profile
              </h1>
              <p className="mt-1 text-sm text-[#64748B]">
                Tell us which diagnosed conditions you track so we tailor your dashboard, charts,
                and clinical tools.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                  step === 1
                    ? "bg-[#EFF6FF] border-[#2563EB] text-[#2563EB]"
                    : "bg-[#F0FDF4] border-[#BBF7D0] text-[#16A34A]"
                }`}
              >
                1. Conditions
              </div>
              <span className="text-[#CBD5E1]">→</span>
              <div
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                  step === 2
                    ? "bg-[#EFF6FF] border-[#2563EB] text-[#2563EB]"
                    : "bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]"
                }`}
              >
                2. Health Details
              </div>
            </div>
          </div>

          {loadingExisting ? (
            <div className="py-12 space-y-4">
              <div className="h-24 rounded-xl bg-[#F8FAFC] animate-pulse" />
              <div className="h-24 rounded-xl bg-[#F8FAFC] animate-pulse" />
            </div>
          ) : step === 1 ? (
            <div className="mt-6">
              <ConditionSelector
                selectedConditions={selectedConditions}
                hasNoDiagnosedConditions={hasNoDiagnosedConditions}
                onToggleCondition={toggleCondition}
                onToggleNoCondition={toggleNoCondition}
              />

              <div className="mt-8 pt-5 border-t border-[#E2E8F0] flex items-center justify-between gap-4">
                <p className="text-xs text-[#64748B]">
                  {hasNoDiagnosedConditions
                    ? "Selected: No diagnosed condition (General wellness)"
                    : `${selectedConditions.length} condition${
                        selectedConditions.length === 1 ? "" : "s"
                      } selected`}
                </p>
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
                >
                  <span>Continue to Health Details</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-6">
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

              <div className="mt-8 pt-5 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Conditions</span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSubmit}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{saving ? "Saving Profile..." : "Complete Setup & Open Dashboard"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
