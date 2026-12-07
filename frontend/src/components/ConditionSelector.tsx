import {
  Activity,
  Check,
  Droplet,
  HeartPulse,
  Info,
  ShieldCheck,
  Stethoscope,
  Wind,
} from "lucide-react";

export interface ConditionOption {
  value: string;
  label: string;
  subtitle: string;
  category: "primary" | "additional";
  icon: "droplet" | "heart" | "activity" | "wind" | "stethoscope";
}

export const ONBOARDING_CONDITION_OPTIONS: ConditionOption[] = [
  {
    value: "diabetes",
    label: "Diabetes",
    subtitle: "Blood glucose, HbA1c, and glycemic monitoring",
    category: "primary",
    icon: "droplet",
  },
  {
    value: "hypertension",
    label: "Hypertension",
    subtitle: "Blood pressure and cardiovascular tracking",
    category: "primary",
    icon: "heart",
  },
  {
    value: "heart_disease",
    label: "Heart Disease",
    subtitle: "Cardiac symptoms, BP, heart rate, and SpO2",
    category: "primary",
    icon: "activity",
  },
  {
    value: "asthma",
    label: "Asthma",
    subtitle: "Peak flow, respiratory rate, and breathing triggers",
    category: "primary",
    icon: "wind",
  },
  {
    value: "COPD",
    label: "COPD",
    subtitle: "Oxygen saturation (SpO2) and respiratory effort",
    category: "primary",
    icon: "wind",
  },
  {
    value: "other",
    label: "Other",
    subtitle: "Specify another diagnosed condition",
    category: "primary",
    icon: "stethoscope",
  },
  {
    value: "CKD",
    label: "Chronic Kidney Disease",
    subtitle: "Creatinine, eGFR, and blood pressure",
    category: "additional",
    icon: "activity",
  },
  {
    value: "obesity",
    label: "Obesity / Weight Care",
    subtitle: "Weight, height, and BMI tracking",
    category: "additional",
    icon: "activity",
  },
  {
    value: "thyroid",
    label: "Thyroid Disorder",
    subtitle: "TSH, T3, and T4 hormone tracking",
    category: "additional",
    icon: "stethoscope",
  },
];

interface ConditionSelectorProps {
  selectedConditions: string[];
  hasNoDiagnosedConditions: boolean;
  onToggleCondition: (condition: string) => void;
  onToggleNoCondition: () => void;
  showAdditional?: boolean;
}

export function ConditionSelector({
  selectedConditions,
  hasNoDiagnosedConditions,
  onToggleCondition,
  onToggleNoCondition,
  showAdditional = true,
}: ConditionSelectorProps) {
  const isSelected = (val: string) =>
    selectedConditions.some((c) => c.toLowerCase() === val.toLowerCase());

  const renderIcon = (icon: ConditionOption["icon"]) => {
    switch (icon) {
      case "droplet":
        return <Droplet className="h-4 w-4 text-[#0D9488]" />;
      case "heart":
        return <HeartPulse className="h-4 w-4 text-[#2563EB]" />;
      case "wind":
        return <Wind className="h-4 w-4 text-[#0D9488]" />;
      case "stethoscope":
        return <Stethoscope className="h-4 w-4 text-[#2563EB]" />;
      default:
        return <Activity className="h-4 w-4 text-[#2563EB]" />;
    }
  };

  const primaryOptions = ONBOARDING_CONDITION_OPTIONS.filter((o) => o.category === "primary");
  const additionalOptions = ONBOARDING_CONDITION_OPTIONS.filter((o) => o.category === "additional");

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3.5 flex items-start gap-3">
        <Info className="h-4 w-4 text-[#2563EB] shrink-0 mt-0.5" />
        <div className="text-xs text-[#163B65] leading-relaxed">
          <strong>Patient-Reported Health History:</strong> Select conditions you have already been
          diagnosed with by a clinician. These selections personalize your monitoring dashboard and
          do not represent an automated medical diagnosis.
        </div>
      </div>

      <div>
        <h3 className="text-sm font-bold text-[#163B65] mb-3">
          What health conditions have you been diagnosed with?
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {primaryOptions.map((opt) => {
            const active = isSelected(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onToggleCondition(opt.value)}
                aria-pressed={active}
                className={`text-left rounded-xl border p-4 transition-all duration-150 flex flex-col justify-between gap-3 focus-visible:outline-2 focus-visible:outline-[#2563EB] ${
                  active
                    ? "border-[#2563EB] bg-[#EFF6FF]/70 shadow-sm"
                    : "border-[#E2E8F0] bg-white hover:border-[#93C5FD] hover:bg-[#F8FAFC]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0">
                      {renderIcon(opt.icon)}
                    </div>
                    <span className="text-sm font-bold text-[#163B65]">{opt.label}</span>
                  </div>
                  <div
                    className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      active
                        ? "bg-[#2563EB] border-[#2563EB] text-white"
                        : "border-[#CBD5E1] bg-white"
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                  </div>
                </div>
                <p className="text-xs text-[#64748B] leading-relaxed">{opt.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {showAdditional && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2.5">
            Additional Supported Monitoring Programs
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {additionalOptions.map((opt) => {
              const active = isSelected(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onToggleCondition(opt.value)}
                  aria-pressed={active}
                  className={`text-left rounded-xl border p-3.5 transition-all flex items-center justify-between gap-3 ${
                    active
                      ? "border-[#2563EB] bg-[#EFF6FF]/70"
                      : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#163B65] truncate">{opt.label}</div>
                    <div className="text-[11px] text-[#64748B] truncate mt-0.5">{opt.subtitle}</div>
                  </div>
                  <div
                    className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                      active
                        ? "bg-[#2563EB] border-[#2563EB] text-white"
                        : "border-[#CBD5E1] bg-white"
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="pt-2 border-t border-[#E2E8F0]">
        <button
          type="button"
          onClick={onToggleNoCondition}
          aria-pressed={hasNoDiagnosedConditions}
          className={`w-full text-left rounded-xl border p-4 transition-all flex items-center justify-between gap-4 ${
            hasNoDiagnosedConditions
              ? "border-[#0D9488] bg-[#F0FDFA]"
              : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-[#CCFBF1]/60 text-[#0D9488] flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#163B65]">No diagnosed condition</div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Use a general preventive health dashboard to track wellness vitals (BP, pulse,
                SpO2, weight) without disease-specific risk modules. Selecting this clears any
                condition selections above.
              </p>
            </div>
          </div>
          <div
            className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
              hasNoDiagnosedConditions
                ? "bg-[#0D9488] border-[#0D9488] text-white"
                : "border-[#CBD5E1] bg-white"
            }`}
          >
            {hasNoDiagnosedConditions && <Check className="h-3.5 w-3.5" />}
          </div>
        </button>
      </div>
    </div>
  );
}
