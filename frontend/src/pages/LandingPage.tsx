import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  FlaskConical,
  HeartPulse,
  ShieldCheck,
  Stethoscope,
  UserCheck,
} from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { getRoleHomeRoute } from "../utils/clinical";

const PORTALS = [
  {
    key: "patient",
    title: "Patient Portal",
    description:
      "Track daily vitals, monitor personal health trends, review doctor notes, and book telehealth visits.",
    cta: "Patient Sign In",
    icon: UserCheck,
    accentClass: "bg-[#EFF6FF] text-[#2563EB]",
  },
  {
    key: "doctor",
    title: "Doctor Workspace",
    description:
      "Review patient telemetry, run ML-assisted risk assessments, record clinical notes, and manage schedules.",
    cta: "Doctor Sign In",
    icon: Stethoscope,
    accentClass: "bg-[#CCFBF1] text-[#0D9488]",
  },
  {
    key: "lab_technician",
    title: "Lab Technician",
    description:
      "Process diagnostic test requests, enter laboratory results, upload clinical reports, and update status.",
    cta: "Lab Sign In",
    icon: FlaskConical,
    accentClass: "bg-[#EFF6FF] text-[#163B65]",
  },
  {
    key: "admin",
    title: "Administration",
    description:
      "Verify clinical staff accounts, manage system roles, and oversee HL7 FHIR gateway readiness.",
    cta: "Admin Sign In",
    icon: ShieldCheck,
    accentClass: "bg-[#F8FAFC] text-[#163B65]",
  },
];

function LandingPage() {
  const navigate = useNavigate();

  useEffect(() => {
    try {
      const user = JSON.parse(localStorage.getItem("loggedInUser") || "null");
      if (user) {
        navigate(getRoleHomeRoute(user.role));
      }
    } catch {
      // Ignore invalid JSON
    }
  }, [navigate]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex flex-col">
      {/* Top Bar Contract: Brand — 4 concise links — 1 Primary Action */}
      <header className="bg-white border-b border-[#E2E8F0] sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a href="/" className="focus-visible:outline-2 focus-visible:outline-[#2563EB] rounded-lg">
            <BrandLogo />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#64748B]">
            <a href="#portals" className="hover:text-[#163B65] transition-colors whitespace-nowrap shrink-0">
              Portals
            </a>
            <a href="#capabilities" className="hover:text-[#163B65] transition-colors whitespace-nowrap shrink-0">
              Monitoring
            </a>
            <a href="#standards" className="hover:text-[#163B65] transition-colors whitespace-nowrap shrink-0">
              FHIR R4
            </a>
            <a href="#support" className="hover:text-[#163B65] transition-colors whitespace-nowrap shrink-0">
              Registration
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => navigate("/login")}
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        {/* Hero Statement */}
        <section className="max-w-3xl">
          <p className="text-xs font-semibold tracking-wider text-[#0D9488] uppercase">
            Remote Vital Monitoring &amp; Risk Stratification
          </p>
          <h1 className="mt-3 text-3xl sm:text-4xl lg:text-5xl font-bold text-[#163B65] leading-tight [text-wrap:balance]">
            Connected care built on standardized clinical data.
          </h1>
          <p className="mt-4 text-base sm:text-lg text-[#64748B] leading-relaxed max-w-2xl">
            Unify patient vital tracking, physician clinical decision support, diagnostic laboratory reporting, and HL7 FHIR R4 interoperability in one clear workspace.
          </p>
        </section>

        {/* Portal Grid */}
        <section id="portals" className="mt-10">
          <div className="flex items-baseline justify-between mb-5">
            <h2 className="text-lg font-semibold text-[#163B65]">Select Role Portal</h2>
            <span className="text-xs text-[#64748B]">Role-protected access</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {PORTALS.map((portal) => {
              const Icon = portal.icon;
              return (
                <div
                  key={portal.key}
                  className="bg-white rounded-xl border border-[#E2E8F0] p-6 flex flex-col justify-between transition-shadow duration-150 hover:shadow-md"
                >
                  <div>
                    <div
                      className={`h-11 w-11 rounded-lg flex items-center justify-center ${portal.accentClass}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-bold text-[#163B65]">
                      {portal.title}
                    </h3>
                    <p className="mt-2 text-sm text-[#64748B] leading-relaxed">
                      {portal.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate(`/login?role=${portal.key}`)}
                    className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-sm font-semibold text-[#163B65] hover:bg-[#EFF6FF] hover:border-[#BFDBFE] hover:text-[#2563EB] transition-colors whitespace-nowrap"
                  >
                    <span>{portal.cta}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Clinical Capabilities Overview */}
        <section
          id="capabilities"
          className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6 bg-white rounded-xl border border-[#E2E8F0] p-6 sm:p-8"
        >
          <div id="standards">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#163B65]">
              <HeartPulse className="h-4 w-4 text-[#2563EB]" />
              <span>Continuous Chronic Care</span>
            </div>
            <p className="mt-2 text-sm text-[#64748B] leading-relaxed">
              Supports hypertension, diabetes, COPD, heart disease, asthma, CKD, obesity, and thyroid tracking with structured FHIR Observations.
            </p>
          </div>

          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#163B65]">
              <Stethoscope className="h-4 w-4 text-[#0D9488]" />
              <span>Evidence-Based Risk Triage</span>
            </div>
            <p className="mt-2 text-sm text-[#64748B] leading-relaxed">
              Assists physicians with calibrated machine learning models for cardiovascular, hypertension, and diabetes risk stratification.
            </p>
          </div>

          <div id="support">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#163B65]">
              <UserCheck className="h-4 w-4 text-[#2563EB]" />
              <span>New Patient Registration</span>
            </div>
            <p className="mt-2 text-sm text-[#64748B] leading-relaxed">
              Patients can create a personal monitoring account at any time to record vitals and request appointments.
            </p>
            <button
              type="button"
              onClick={() => navigate("/signup")}
              className="mt-3 text-sm font-semibold text-[#2563EB] hover:text-[#1D4ED8] inline-flex items-center gap-1"
            >
              <span>Create Patient Account</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-4 text-xs text-[#64748B]">
          <span>FHIR Telehealth Clinical Platform</span>
          <div className="flex items-center gap-2">
            <span>HL7 FHIR R4</span>
            <span aria-hidden="true">·</span>
            <span>Role-Based Access</span>
            <span aria-hidden="true">·</span>
            <span>Clinical Decision Support</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default LandingPage;