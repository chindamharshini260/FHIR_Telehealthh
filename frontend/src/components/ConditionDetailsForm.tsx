import type { PatientDemographics } from "../services/profileService";
import { getConditionName } from "../utils/clinical";

export interface ConditionDetailsMap {
  [condition: string]: Record<string, string>;
}

export interface OptionalBaselineReadingsMap {
  [condition: string]: Record<string, string>;
}

interface ConditionDetailsFormProps {
  selectedConditions: string[];
  hasNoDiagnosedConditions: boolean;
  demographics: PatientDemographics;
  onChangeDemographics: (next: PatientDemographics) => void;
  conditionDetails: ConditionDetailsMap;
  onChangeConditionDetail: (condition: string, key: string, value: string) => void;
  baselineReadings: OptionalBaselineReadingsMap;
  onChangeBaselineReading: (condition: string, field: string, value: string) => void;
  generalNotes: string;
  onChangeGeneralNotes: (val: string) => void;
}

export function ConditionDetailsForm({
  selectedConditions,
  hasNoDiagnosedConditions,
  demographics,
  onChangeDemographics,
  conditionDetails,
  onChangeConditionDetail,
  baselineReadings,
  onChangeBaselineReading,
  generalNotes,
  onChangeGeneralNotes,
}: ConditionDetailsFormProps) {
  const getDetail = (cond: string, key: string) => conditionDetails[cond]?.[key] || "";
  const getReading = (cond: string, field: string) => baselineReadings[cond]?.[field] || "";

  const inputClass =
    "w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15";

  return (
    <div className="space-y-6">
      {/* Shared Patient Baseline Profile (Optional) */}
      <section className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
        <div className="mb-4">
          <h3 className="text-sm font-bold text-[#163B65]">Basic Health Profile (Optional)</h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Share only the details you know right now. You can leave unknown values blank and update
            them later.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">Age (years)</label>
            <input
              type="number"
              min="1"
              max="120"
              placeholder="e.g. 42"
              value={demographics.age ?? ""}
              onChange={(e) =>
                onChangeDemographics({
                  ...demographics,
                  age: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Biological Sex
            </label>
            <select
              value={demographics.biological_sex || ""}
              onChange={(e) =>
                onChangeDemographics({
                  ...demographics,
                  biological_sex: e.target.value as PatientDemographics["biological_sex"],
                })
              }
              className={inputClass}
            >
              <option value="">Prefer not to specify</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">Height (cm)</label>
            <input
              type="number"
              min="50"
              max="260"
              placeholder="e.g. 170"
              value={demographics.height_cm ?? ""}
              onChange={(e) =>
                onChangeDemographics({
                  ...demographics,
                  height_cm: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">Weight (kg)</label>
            <input
              type="number"
              step="0.1"
              min="10"
              max="350"
              placeholder="e.g. 70"
              value={demographics.weight_kg ?? ""}
              onChange={(e) =>
                onChangeDemographics({
                  ...demographics,
                  weight_kg: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Smoking History
            </label>
            <select
              value={demographics.smoking_history || ""}
              onChange={(e) =>
                onChangeDemographics({
                  ...demographics,
                  smoking_history: e.target.value as PatientDemographics["smoking_history"],
                })
              }
              className={inputClass}
            >
              <option value="">Not specified</option>
              <option value="never">Never smoked</option>
              <option value="former">Former smoker</option>
              <option value="current">Current smoker</option>
              <option value="No Info">Prefer not to say</option>
            </select>
          </div>
        </div>
      </section>

      {/* No Diagnosed Condition: Optional General Wellness Baseline */}
      {hasNoDiagnosedConditions && (
        <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#163B65]">
                General Wellness Check-In (Optional)
              </h3>
              <span className="rounded-md bg-[#F0FDFA] border border-[#99F6E4] px-2 py-0.5 text-[11px] font-semibold text-[#0D9488]">
                Preventive Tracking
              </span>
            </div>
            <p className="text-xs text-[#64748B] mt-1">
              If you have recent general vitals (blood pressure, pulse, or SpO2), you can record them
              now, or skip straight to your dashboard.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Systolic BP (mmHg)
              </label>
              <input
                type="number"
                placeholder="Optional"
                value={getReading("general", "systolic")}
                onChange={(e) => onChangeBaselineReading("general", "systolic", e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Diastolic BP (mmHg)
              </label>
              <input
                type="number"
                placeholder="Optional"
                value={getReading("general", "diastolic")}
                onChange={(e) => onChangeBaselineReading("general", "diastolic", e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                Heart Rate (BPM)
              </label>
              <input
                type="number"
                placeholder="Optional"
                value={getReading("general", "heartRate")}
                onChange={(e) => onChangeBaselineReading("general", "heartRate", e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">SpO2 (%)</label>
              <input
                type="number"
                placeholder="Optional"
                value={getReading("general", "spo2")}
                onChange={(e) => onChangeBaselineReading("general", "spo2", e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>
        </section>
      )}

      {/* Dynamic Condition-Specific Sections */}
      {selectedConditions.map((cond) => {
        const lower = cond.toLowerCase();
        return (
          <section
            key={cond}
            className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
              <div>
                <h3 className="text-sm font-bold text-[#163B65]">{getConditionName(cond)}</h3>
                <p className="text-xs text-[#64748B]">
                  Patient-reported background and optional baseline measurements
                </p>
              </div>
              <span className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                Patient-Reported
              </span>
            </div>

            {lower === "diabetes" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Diabetes Type (if known)
                  </label>
                  <select
                    value={getDetail(cond, "diabetes_type")}
                    onChange={(e) => onChangeConditionDetail(cond, "diabetes_type", e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Not sure / Unspecified</option>
                    <option value="Type 2">Type 2 Diabetes</option>
                    <option value="Type 1">Type 1 Diabetes</option>
                    <option value="Prediabetes">Prediabetes</option>
                    <option value="Gestational">Gestational</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Recent Glucose (mg/dL, optional)
                  </label>
                  <input
                    type="number"
                    placeholder="Skip if unavailable"
                    value={getReading(cond, "glucose")}
                    onChange={(e) => onChangeBaselineReading(cond, "glucose", e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Recent HbA1c (%, optional)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="Skip if unavailable"
                    value={getReading(cond, "hba1c")}
                    onChange={(e) => onChangeBaselineReading(cond, "hba1c", e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Medications / Medical History
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Metformin, family history"
                    value={getDetail(cond, "history_notes")}
                    onChange={(e) => onChangeConditionDetail(cond, "history_notes", e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            {lower === "hypertension" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Systolic BP (mmHg, optional)
                  </label>
                  <input
                    type="number"
                    placeholder="Skip if unavailable"
                    value={getReading(cond, "systolic")}
                    onChange={(e) => onChangeBaselineReading(cond, "systolic", e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Diastolic BP (mmHg, optional)
                  </label>
                  <input
                    type="number"
                    placeholder="Skip if unavailable"
                    value={getReading(cond, "diastolic")}
                    onChange={(e) => onChangeBaselineReading(cond, "diastolic", e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Taking BP Medication?
                  </label>
                  <select
                    value={getDetail(cond, "bp_medication")}
                    onChange={(e) => onChangeConditionDetail(cond, "bp_medication", e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Not specified</option>
                    <option value="Yes">Yes</option>
                    <option value="No">No</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Medical History / Notes
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Diagnosed 2 years ago"
                    value={getDetail(cond, "history_notes")}
                    onChange={(e) => onChangeConditionDetail(cond, "history_notes", e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            {lower === "heart_disease" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Known Heart Condition Type
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Coronary artery disease, arrhythmia"
                    value={getDetail(cond, "heart_condition_type")}
                    onChange={(e) =>
                      onChangeConditionDetail(cond, "heart_condition_type", e.target.value)
                    }
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Systolic BP (mmHg, optional)
                  </label>
                  <input
                    type="number"
                    placeholder="Skip if unavailable"
                    value={getReading(cond, "systolic")}
                    onChange={(e) => onChangeBaselineReading(cond, "systolic", e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Resting Heart Rate (BPM, optional)
                  </label>
                  <input
                    type="number"
                    placeholder="Skip if unavailable"
                    value={getReading(cond, "heartRate")}
                    onChange={(e) => onChangeBaselineReading(cond, "heartRate", e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Cardiac History / Notes
                  </label>
                  <input
                    type="text"
                    placeholder="Past procedures, medications"
                    value={getDetail(cond, "history_notes")}
                    onChange={(e) => onChangeConditionDetail(cond, "history_notes", e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            {(lower === "asthma" || lower === "copd") && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    SpO2 (%, optional)
                  </label>
                  <input
                    type="number"
                    placeholder="Skip if unavailable"
                    value={getReading(cond, "spo2")}
                    onChange={(e) => onChangeBaselineReading(cond, "spo2", e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                {lower === "asthma" ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                      Peak Flow (L/min, optional)
                    </label>
                    <input
                      type="number"
                      placeholder="Skip if unavailable"
                      value={getReading(cond, "peakFlow")}
                      onChange={(e) => onChangeBaselineReading(cond, "peakFlow", e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                      Respiratory Rate (breaths/min, optional)
                    </label>
                    <input
                      type="number"
                      placeholder="Skip if unavailable"
                      value={getReading(cond, "respiratoryRate")}
                      onChange={(e) =>
                        onChangeBaselineReading(cond, "respiratoryRate", e.target.value)
                      }
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                )}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Respiratory History, Inhalers &amp; Triggers
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Albuterol inhaler, dust or cold air triggers"
                    value={getDetail(cond, "respiratory_history")}
                    onChange={(e) =>
                      onChangeConditionDetail(cond, "respiratory_history", e.target.value)
                    }
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            {lower === "other" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Condition Name <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Migraine, Arthritis, Sleep Apnea"
                    value={getDetail(cond, "custom_name")}
                    onChange={(e) => onChangeConditionDetail(cond, "custom_name", e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                    Condition Details / Notes
                  </label>
                  <input
                    type="text"
                    placeholder="Relevant symptoms, medications, or care notes"
                    value={getDetail(cond, "history_notes")}
                    onChange={(e) => onChangeConditionDetail(cond, "history_notes", e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            )}

            {!["diabetes", "hypertension", "heart_disease", "asthma", "copd", "other"].includes(
              lower
            ) && (
              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                  Condition History &amp; Notes (Optional)
                </label>
                <input
                  type="text"
                  placeholder="Medications, year of diagnosis, or clinician notes"
                  value={getDetail(cond, "history_notes")}
                  onChange={(e) => onChangeConditionDetail(cond, "history_notes", e.target.value)}
                  className={inputClass}
                />
              </div>
            )}
          </section>
        );
      })}

      {/* General Health Notes */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-5">
        <label className="block text-xs font-bold text-[#163B65] mb-1.5">
          Additional Health Notes for Your Care Team (Optional)
        </label>
        <textarea
          rows={2}
          placeholder="Allergies, current medications, or monitoring goals..."
          value={generalNotes}
          onChange={(e) => onChangeGeneralNotes(e.target.value)}
          className={inputClass}
        />
      </section>
    </div>
  );
}
