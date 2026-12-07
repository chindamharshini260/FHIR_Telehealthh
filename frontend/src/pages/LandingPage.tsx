import { useNavigate } from "react-router-dom";
import {
  UserRound,
  Stethoscope,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";

const portals = [
  {
    role: "patient",
    title: "Patient",
    description: "Access your health records, track conditions, and monitor your daily vitals.",
    icon: UserRound,
    color: "bg-blue-50 text-blue-600",
  },
  {
    role: "doctor",
    title: "Doctor",
    description: "Manage patients, clinical risk assessments, appointments, and lab orders.",
    icon: Stethoscope,
    color: "bg-teal-50 text-teal-600",
  },
  {
    role: "admin",
    title: "Administrator",
    description: "Manage users, roles, and HL7 FHIR gateway operations.",
    icon: ShieldCheck,
    color: "bg-sky-50 text-sky-600",
  },
];

function LandingPage() {
  const navigate = useNavigate();

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-[#EAF3FF] via-[#F8FBFF] to-[#E8F5FF] flex flex-col">
      {/* Background Decorations */}
      <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-blue-300/20 blur-3xl pointer-events-none" />
      <div className="absolute top-1/3 -right-32 w-96 h-96 rounded-full bg-cyan-300/20 blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-1/3 w-80 h-80 rounded-full bg-indigo-200/20 blur-3xl pointer-events-none" />

      {/* Header */}
      <header className="relative z-10 bg-white/85 backdrop-blur-xl border-b border-blue-100 shadow-sm">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-center">
          <BrandLogo />
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-5xl mx-auto">
          {/* Welcome Heading */}
          <div className="text-center mb-12">
            <span className="inline-flex items-center rounded-md border border-blue-200 bg-white/70 px-4 py-2 text-xs font-semibold tracking-widest text-blue-600 uppercase shadow-sm">
              Smart Connected Healthcare
            </span>

            <h1 className="mt-6 text-4xl sm:text-5xl font-extrabold tracking-tight text-[#163B65]">
              Welcome to{" "}
              <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 bg-clip-text text-transparent">
                FHIR Telehealth
              </span>
            </h1>

            <p className="mt-4 text-base sm:text-lg text-slate-500">
              Your health, connected. Choose your portal to get started.
            </p>
          </div>

          {/* Role Login Cards (Strictly 3 Portals) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {portals.map((portal) => {
              const Icon = portal.icon;

              return (
                <div
                  key={portal.role}
                  className="group bg-white/95 backdrop-blur-sm border border-white rounded-2xl p-6 shadow-md hover:shadow-xl hover:-translate-y-1 hover:border-blue-200 transition-all duration-300 flex flex-col min-h-[260px]"
                >
                  <div
                    className={`w-14 h-14 rounded-xl flex items-center justify-center ${portal.color} group-hover:scale-105 transition-transform duration-200`}
                  >
                    <Icon size={27} strokeWidth={1.8} />
                  </div>

                  <h2 className="mt-5 text-xl font-bold text-[#163B65]">
                    {portal.title}
                  </h2>

                  <p className="mt-2 text-sm text-slate-500 leading-6 flex-1">
                    {portal.description}
                  </p>

                  <button
                    type="button"
                    onClick={() => navigate(`/login?role=${portal.role}`)}
                    className="mt-6 w-full flex items-center justify-center gap-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm py-3 rounded-xl shadow-sm hover:shadow-md transition-all duration-200"
                  >
                    Continue to Login
                    <ArrowRight size={17} />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div className="mt-12 text-center">
            <p className="text-sm text-slate-400 font-medium">
              FHIR Telehealth Platform
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Connected Healthcare · Secure Role-Based Access
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

export default LandingPage;
