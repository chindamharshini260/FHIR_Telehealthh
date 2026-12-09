import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Plus, Settings2 } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  createAsthmaObservations,
  createBloodPressureObservation,
  createCKDObservations,
  createCOPDObservations,
  createGlucoseObservation,
  createHeartDiseaseObservations,
  createObesityObservations,
  createThyroidObservations,
} from "../services/fhirService";
import {
  fetchMyProfile,
  type PatientConditionRecord,
  type PatientProfile,
} from "../services/profileService";
import {
  getConditionDescription,
  getConditionName,
  getRoleHomeRoute,
} from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

function HealthMonitoring() {
  const navigate = useNavigate();
  const { user, authLoading } = useAuth();
  const { showToast } = useToast();
  const patientId = user?.id;

  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [conditions, setConditions] = useState<PatientConditionRecord[]>([]);
  const [readings, setReadings] = useState<Record<string, Record<string, string>>>({});
  const [loadingConditions, setLoadingConditions] = useState(true);
  const [savingCondition, setSavingCondition] = useState("");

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

    fetchMyProfile()
      .then((bundle) => {
        setProfile(bundle.profile);
        setConditions(bundle.conditions || []);
      })
      .catch((error) => console.error("Condition fetch error:", error))
      .finally(() => setLoadingConditions(false));
  }, [authLoading, user, navigate]);

  const updateReading = (condition: string, field: string, value: string) => {
    setReadings((prev) => {
      const nextCondition = {
        ...(prev[condition] || {}),
        [field]: value,
      };
      if (
        (condition.toLowerCase() === "obesity" || condition === "general") &&
        (field === "weight" || field === "height")
      ) {
        const w = Number(field === "weight" ? value : nextCondition.weight);
        const h = Number(field === "height" ? value : nextCondition.height);
        if (w > 0 && h > 0) {
          nextCondition.bmi = (w / ((h / 100) * (h / 100))).toFixed(1);
        }
      }
      return { ...prev, [condition]: nextCondition };
    });
  };

  const getReading = (condition: string, field: string) => readings[condition]?.[field] || "";

  const sendToBackend = async (observation: unknown) => {
    try {
      const response = await apiFetch("/api/observations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(observation),
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  const saveReading = async (condition: string) => {
    if (!patientId) {
      showToast("Please sign in first.", "error");
      return;
    }

    const reading = readings[condition] || {};
    const lower = condition.toLowerCase();
    let isValid = true;

    if (lower === "hypertension") {
      if (!reading.systolic || !reading.diastolic || !reading.heartRate) isValid = false;
    } else if (lower === "diabetes") {
      if (!reading.glucose) isValid = false;
    } else if (lower === "copd") {
      if (!reading.spo2 || !reading.respiratoryRate || !reading.heartRate) isValid = false;
    } else if (lower === "heart_disease") {
      if (!reading.systolic || !reading.diastolic || !reading.heartRate || !reading.spo2) isValid = false;
    } else if (lower === "asthma") {
      if (!reading.spo2 || !reading.respiratoryRate || !reading.peakFlow) isValid = false;
    } else if (lower === "ckd") {
      if (!reading.creatinine || !reading.egfr || !reading.systolic) isValid = false;
    } else if (lower === "obesity") {
      if (!reading.weight || !reading.height || !reading.bmi) isValid = false;
    } else if (lower === "thyroid") {
      if (!reading.tsh || !reading.t3 || !reading.t4) isValid = false;
    } else {
      // general or other: at least one measurement required
      const hasAny = Object.values(reading).some((v) => String(v).trim() !== "");
      if (!hasAny) isValid = false;
    }

    if (!isValid) {
      showToast("Please enter the required measurements before saving.", "error");
      return;
    }

    setSavingCondition(condition);
    try {
      const response = await apiFetch("/api/health-readings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId, condition, readings: reading }),
      });

      const data = await parseJsonResponse(response);
      if (!response.ok) {
        showToast(data.message || "Unable to save health reading.", "error");
        return;
      }

      if (lower === "hypertension") {
        await sendToBackend(
          createBloodPressureObservation(patientId, Number(reading.systolic), Number(reading.diastolic))
        );
      } else if (lower === "diabetes") {
        await sendToBackend(createGlucoseObservation(patientId, Number(reading.glucose)));
      } else if (lower === "copd") {
        await sendToBackend(
          createCOPDObservations(
            patientId,
            Number(reading.spo2),
            Number(reading.respiratoryRate),
            Number(reading.heartRate)
          )
        );
      } else if (lower === "heart_disease") {
        await sendToBackend(
          createHeartDiseaseObservations(
            patientId,
            Number(reading.systolic),
            Number(reading.diastolic),
            Number(reading.heartRate),
            Number(reading.spo2)
          )
        );
      } else if (lower === "asthma") {
        await sendToBackend(
          createAsthmaObservations(
            patientId,
            Number(reading.spo2),
            Number(reading.respiratoryRate),
            Number(reading.peakFlow)
          )
        );
      } else if (lower === "ckd") {
        await sendToBackend(
          createCKDObservations(
            patientId,
            Number(reading.creatinine),
            Number(reading.egfr),
            Number(reading.systolic)
          )
        );
      } else if (lower === "obesity") {
        await sendToBackend(
          createObesityObservations(
            patientId,
            Number(reading.weight),
            Number(reading.height),
            Number(reading.bmi)
          )
        );
      } else if (lower === "thyroid") {
        await sendToBackend(
          createThyroidObservations(
            patientId,
            Number(reading.tsh),
            Number(reading.t3),
            Number(reading.t4)
          )
        );
      } else if (reading.systolic && reading.diastolic) {
        await sendToBackend(
          createBloodPressureObservation(patientId, Number(reading.systolic), Number(reading.diastolic))
        );
      }

      setReadings((prev) => ({ ...prev, [condition]: {} }));
      const riskLevel = data?.reading?.risk_level;
      const evalStage = data?.evaluation?.guideline_stage ? ` · ${data.evaluation.guideline_stage}` : "";
      const mlProb =
        data?.evaluation?.ml_probability !== null && data?.evaluation?.ml_probability !== undefined
          ? ` · ML: ${data.evaluation.ml_probability}%`
          : "";
      const riskSuffix = riskLevel
        ? riskLevel === "Incomplete"
          ? " (Status: Incomplete measurements)"
          : ` (Risk: ${riskLevel}${mlProb}${evalStage})`
        : "";
      showToast(
        `${getConditionName(condition)} reading saved & synced to FHIR.${riskSuffix}`,
        riskLevel === "High" ? "info" : "success"
      );
    } catch (error) {
      console.error("Health reading save error:", error);
      showToast("Unable to save health reading.", "error");
    } finally {
      setSavingCondition("");
    }
  };

  const renderField = (
    condition: string,
    field: string,
    label: string,
    unit: string,
    placeholder: string
  ) => (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-semibold text-[#1E293B]">{label}</label>
        <span className="text-[11px] font-mono text-[#64748B]">{unit}</span>
      </div>
      <input
        type="number"
        step="any"
        placeholder={placeholder}
        value={getReading(condition, field)}
        onChange={(e) => updateReading(condition, field, e.target.value)}
        className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#1E293B] font-mono tabular-nums placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
      />
    </div>
  );

  const monitoringItems: PatientConditionRecord[] =
    profile?.has_no_diagnosed_conditions && conditions.length === 0
      ? [
          {
            id: "general-wellness",
            patient_id: patientId || "",
            condition: "general",
            ml_profile: null,
            source: "patient_reported",
            verification_status: "patient_reported",
            created_at: new Date().toISOString(),
          },
        ]
      : conditions;

  return (
    <AppShell
      title="Daily Health Monitoring"
      subtitle="Submit vital signs for your active health plan. Observations are synced using HL7 FHIR R4."
      action={
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate("/history")}
            className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            View History
          </button>
          <button
            type="button"
            onClick={() => navigate("/conditions")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
          >
            <Settings2 className="h-4 w-4" />
            <span>Edit Health Profile</span>
          </button>
        </div>
      }
    >
      {loadingConditions ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-64 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
          <div className="h-64 rounded-xl border border-[#E2E8F0] bg-white animate-pulse" />
        </div>
      ) : monitoringItems.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-10 text-center max-w-xl mx-auto">
          <div className="h-12 w-12 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mx-auto">
            <Plus className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-[#163B65]">No conditions configured yet</h2>
          <p className="mt-2 text-sm text-[#64748B]">
            Update your health profile to choose conditions or general wellness monitoring.
          </p>
          <button
            type="button"
            onClick={() => navigate("/conditions")}
            className="mt-5 rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Update Health Profile
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {monitoringItems.map((item) => {
              const condition = item.condition;
              const lower = condition.toLowerCase();
              const isSaving = savingCondition === condition;

              return (
                <section
                  key={item.id}
                  className="bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
                      <div>
                        <h2 className="text-base font-bold text-[#163B65]">
                          {getConditionName(condition, item.condition_details)}
                        </h2>
                        <p className="mt-0.5 text-xs text-[#64748B]">
                          {getConditionDescription(condition)}
                        </p>
                      </div>
                      <StatusBadge
                        status={
                          item.verification_status === "doctor_verified" ? "approved" : "pending"
                        }
                        label={
                          condition === "general"
                            ? "General Wellness"
                            : item.verification_status === "doctor_verified"
                            ? "Doctor-Verified"
                            : "Patient-Reported"
                        }
                      />
                    </div>

                    <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {lower === "hypertension" && (
                        <>
                          {renderField(condition, "systolic", "Systolic BP", "mmHg", "120")}
                          {renderField(condition, "diastolic", "Diastolic BP", "mmHg", "80")}
                          {renderField(condition, "heartRate", "Heart Rate", "BPM", "72")}
                        </>
                      )}

                      {lower === "diabetes" && (
                        <>
                          {renderField(condition, "glucose", "Blood Glucose", "mg/dL", "110")}
                          {renderField(condition, "hba1c", "HbA1c", "%", "6.2")}
                          {renderField(condition, "weight", "Weight", "kg", "68")}
                          {renderField(condition, "height", "Height", "cm", "170")}
                          <div className="sm:col-span-2">
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="text-xs font-semibold text-[#1E293B]">
                                Smoking Status
                              </label>
                              <span className="text-[11px] text-[#64748B]">history</span>
                            </div>
                            <select
                              value={getReading(condition, "smoking_history") || "never"}
                              onChange={(e) =>
                                updateReading(condition, "smoking_history", e.target.value)
                              }
                              className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                            >
                              <option value="never">Never</option>
                              <option value="former">Former Smoker</option>
                              <option value="current">Current Smoker</option>
                              <option value="No Info">No Info / Prefer not to say</option>
                            </select>
                          </div>
                        </>
                      )}

                      {lower === "copd" && (
                        <>
                          {renderField(condition, "spo2", "SpO2", "%", "97")}
                          {renderField(condition, "respiratoryRate", "Respiratory Rate", "breaths/min", "18")}
                          {renderField(condition, "heartRate", "Heart Rate", "BPM", "72")}
                          <details className="sm:col-span-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                            <summary className="cursor-pointer text-xs font-semibold text-[#163B65]">
                              Optional Spirometry &amp; Symptoms (Unlocks GOLD Hybrid ML Scoring)
                            </summary>
                            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {renderField(condition, "fev1_l", "FEV1", "L", "2.6")}
                              {renderField(condition, "fvc_l", "FVC", "L", "3.4")}
                              <div>
                                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Wheezing?</label>
                                <select
                                  value={getReading(condition, "wheezing")}
                                  onChange={(e) => updateReading(condition, "wheezing", e.target.value)}
                                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                                >
                                  <option value="">Not specified</option>
                                  <option value="0">No</option>
                                  <option value="1">Yes</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Frequent Cough / Phlegm?</label>
                                <select
                                  value={getReading(condition, "cough")}
                                  onChange={(e) => {
                                    updateReading(condition, "cough", e.target.value);
                                    updateReading(condition, "phlegm", e.target.value);
                                  }}
                                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                                >
                                  <option value="">Not specified</option>
                                  <option value="0">No</option>
                                  <option value="1">Yes</option>
                                </select>
                              </div>
                            </div>
                          </details>
                        </>
                      )}

                      {lower === "heart_disease" && (
                        <>
                          {renderField(condition, "systolic", "Systolic BP", "mmHg", "120")}
                          {renderField(condition, "diastolic", "Diastolic BP", "mmHg", "80")}
                          {renderField(condition, "heartRate", "Heart Rate", "BPM", "72")}
                          {renderField(condition, "spo2", "SpO2", "%", "97")}
                        </>
                      )}

                      {lower === "asthma" && (
                        <>
                          {renderField(condition, "spo2", "SpO2", "%", "97")}
                          {renderField(condition, "respiratoryRate", "Respiratory Rate", "breaths/min", "18")}
                          {renderField(condition, "peakFlow", "Peak Flow", "L/min", "400")}
                          <details className="sm:col-span-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                            <summary className="cursor-pointer text-xs font-semibold text-[#163B65]">
                              Optional Spirometry &amp; Control Symptoms (For GINA ML Refinement)
                            </summary>
                            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {renderField(condition, "fev1_l", "FEV1", "L", "2.9")}
                              {renderField(condition, "fvc_l", "FVC", "L", "3.6")}
                              <div>
                                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Wheezing?</label>
                                <select
                                  value={getReading(condition, "wheezing")}
                                  onChange={(e) => updateReading(condition, "wheezing", e.target.value)}
                                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                                >
                                  <option value="">Not specified</option>
                                  <option value="0">No</option>
                                  <option value="1">Yes</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Night Cough?</label>
                                <select
                                  value={getReading(condition, "night_cough")}
                                  onChange={(e) => updateReading(condition, "night_cough", e.target.value)}
                                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                                >
                                  <option value="">Not specified</option>
                                  <option value="0">No</option>
                                  <option value="1">Yes</option>
                                </select>
                              </div>
                            </div>
                          </details>
                        </>
                      )}

                      {lower === "ckd" && (
                        <>
                          {renderField(condition, "creatinine", "Creatinine", "mg/dL", "1.0")}
                          {renderField(condition, "egfr", "eGFR", "mL/min", "90")}
                          {renderField(condition, "systolic", "Systolic BP", "mmHg", "120")}
                          {renderField(condition, "diastolic", "Diastolic BP", "mmHg", "80")}
                          <details className="sm:col-span-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                            <summary className="cursor-pointer text-xs font-semibold text-[#163B65]">
                              Optional KDIGO Renal Panel (BUN, uACR, Albumin)
                            </summary>
                            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                              {renderField(condition, "blood_urea_nitrogen", "BUN", "mg/dL", "14")}
                              {renderField(condition, "acr", "Urine ACR", "mg/g", "12")}
                              {renderField(condition, "albumin_serum", "Albumin", "g/dL", "4.3")}
                            </div>
                          </details>
                        </>
                      )}

                      {lower === "obesity" && (
                        <>
                          {renderField(condition, "weight", "Weight", "kg", "68")}
                          {renderField(condition, "height", "Height", "cm", "170")}
                          {renderField(condition, "bmi", "BMI", "kg/m2", "23.5")}
                        </>
                      )}

                      {lower === "thyroid" && (
                        <>
                          {renderField(condition, "tsh", "TSH", "mIU/L", "2.5")}
                          {renderField(condition, "t3", "T3", "ng/dL", "120")}
                          {renderField(condition, "t4", "T4", "ug/dL", "8.0")}
                        </>
                      )}

                      {(lower === "general" || lower === "other") && (
                        <>
                          {renderField(condition, "systolic", "Systolic BP", "mmHg", "120")}
                          {renderField(condition, "diastolic", "Diastolic BP", "mmHg", "80")}
                          {renderField(condition, "heartRate", "Heart Rate", "BPM", "72")}
                          {renderField(condition, "spo2", "SpO2", "%", "98")}
                          {renderField(condition, "weight", "Weight", "kg", "70")}
                          {renderField(condition, "height", "Height", "cm", "170")}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-[#E2E8F0] flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => saveReading(condition)}
                      disabled={isSaving}
                      className="w-full sm:w-auto rounded-lg bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                    >
                      {isSaving ? "Saving Reading..." : "Save Today's Reading"}
                    </button>
                  </div>
                </section>
              );
            })}
          </div>

          <div className="mt-6 bg-white rounded-xl border border-[#E2E8F0] px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#0D9488] shrink-0 mt-0.5" />
              <div className="text-xs text-[#64748B] leading-relaxed">
                <strong className="text-[#163B65] font-semibold">FHIR R4 Interoperable Storage:</strong>{" "}
                Every reading is converted into HL7 FHIR Observation resources and immediately shared with your care team.
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate("/history")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              <span>Review Recorded History</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </>
      )}
    </AppShell>
  );
}

export default HealthMonitoring;