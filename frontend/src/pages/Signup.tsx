import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck, Eye, EyeOff, Lock, Mail, Stethoscope, User } from "lucide-react";
import { BrandLogo } from "../components/BrandLogo";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiFetch, parseJsonResponse } from "../services/api";

interface SignupProps {
  defaultRole?: "patient" | "doctor";
}

function Signup({ defaultRole }: SignupProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setSession } = useAuth();
  const { showToast } = useToast();

  const roleParam = (searchParams.get("role") || defaultRole || "patient").toLowerCase().trim();
  const isDoctor = roleParam === "doctor";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    setErrorMessage("");
  }, [isDoctor]);

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanSpecialty = specialty.trim();
    const cleanLicense = licenseNumber.trim();

    if (!cleanName || !cleanEmail || !password || !confirmPassword) {
      setErrorMessage("Please fill in all required fields.");
      return;
    }

    if (cleanName.length < 2 || cleanName.length > 120) {
      setErrorMessage("Full name must be between 2 and 120 characters.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    if (isDoctor && cleanSpecialty.length > 100) {
      setErrorMessage("Specialty must be 100 characters or fewer.");
      return;
    }

    if (isDoctor && cleanLicense.length > 64) {
      setErrorMessage("Medical license number must be 64 characters or fewer.");
      return;
    }

    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isDoctor ? "/api/auth/doctor/signup" : "/api/auth/signup";
      const payload = isDoctor
        ? {
            name: cleanName,
            email: cleanEmail,
            password,
            specialty: cleanSpecialty || undefined,
            licenseNumber: cleanLicense || undefined,
          }
        : {
            name: cleanName,
            email: cleanEmail,
            password,
          };

      const response = await apiFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await parseJsonResponse(response);

      if (!response.ok) {
        setErrorMessage(data.message || "Signup failed.");
        return;
      }

      const returnedRole = String(data.user?.role || "").toLowerCase().trim();
      const expectedRole = isDoctor ? "doctor" : "patient";

      if (data.user) {
        if (returnedRole !== expectedRole) {
          setErrorMessage(
            `Unexpected role (${returnedRole || "unknown"}) returned by server. Please sign in manually.`
          );
          return;
        }

        if (isDoctor) {
          setSession({ ...data.user, role: "doctor" }, data.token || null, true);
          showToast("Doctor account created. Welcome to your clinical workspace.", "success");
          navigate("/doctor", { replace: true });
        } else {
          setSession(
            { ...data.user, role: "patient" },
            data.token || null,
            Boolean(data.onboardingCompleted)
          );
          showToast(
            "Account created. Complete your health profile to personalize your portal.",
            "success"
          );
          navigate("/onboarding", { replace: true });
        }
      } else {
        showToast(
          isDoctor
            ? "Doctor account created. You can now sign in."
            : "Patient account created. You can now sign in.",
          "success"
        );
        navigate(isDoctor ? "/login?role=doctor" : "/login?role=patient", { replace: true });
      }
    } catch (error) {
      console.error(error);
      setErrorMessage("Unable to connect to server.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex flex-col">
      <header className="bg-white border-b border-[#E2E8F0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="focus-visible:outline-2 focus-visible:outline-[#2563EB] rounded-lg"
          >
            <BrandLogo />
          </button>

          <button
            type="button"
            onClick={() => navigate(isDoctor ? "/login?role=doctor" : "/login?role=patient")}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] hover:text-[#163B65] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Sign In</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-10">
        <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] p-8 shadow-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0D9488]">
              {isDoctor ? "Doctor Registration" : "Patient Registration"}
            </p>
            <h1 className="mt-1.5 text-2xl font-bold text-[#163B65]">
              {isDoctor ? "Create doctor account" : "Create your account"}
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">
              {isDoctor
                ? "Register with your clinician details to manage patients, risk assessments, appointments, and lab orders."
                : "Start logging daily vitals and connecting with your care team. Register below to create your patient account."}
            </p>
          </div>

          <form onSubmit={handleSignup} className="mt-6 space-y-4">
            <div>
              <label htmlFor="signup-name" className="block text-sm font-medium text-[#1E293B] mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="signup-name"
                  type="text"
                  placeholder={isDoctor ? "Dr. Sarah Smith" : "Alex Morgan"}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>
            </div>

            <div>
              <label htmlFor="signup-email" className="block text-sm font-medium text-[#1E293B] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="signup-email"
                  type="email"
                  autoComplete="email"
                  placeholder={isDoctor ? "doctor@hospital.org" : "patient@example.com"}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>
            </div>

            {isDoctor && (
              <>
                <div>
                  <label
                    htmlFor="signup-specialty"
                    className="block text-sm font-medium text-[#1E293B] mb-1.5"
                  >
                    Specialty <span className="text-xs font-normal text-[#64748B]">(optional)</span>
                  </label>
                  <div className="relative">
                    <Stethoscope className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="signup-specialty"
                      type="text"
                      placeholder="e.g., Cardiology, Internal Medicine"
                      value={specialty}
                      onChange={(e) => setSpecialty(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="signup-license"
                    className="block text-sm font-medium text-[#1E293B] mb-1.5"
                  >
                    Medical License Number{" "}
                    <span className="text-xs font-normal text-[#64748B]">(optional)</span>
                  </label>
                  <div className="relative">
                    <BadgeCheck className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="signup-license"
                      type="text"
                      placeholder="e.g., MED-123456"
                      value={licenseNumber}
                      onChange={(e) => setLicenseNumber(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label htmlFor="signup-password" className="block text-sm font-medium text-[#1E293B] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="signup-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Create a password (min 8 chars)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-11 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#64748B] hover:text-[#1E293B] rounded"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="signup-confirm" className="block text-sm font-medium text-[#1E293B] mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="signup-confirm"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Confirm your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
              >
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
            >
              {submitting
                ? "Creating Account..."
                : isDoctor
                ? "Create Doctor Account"
                : "Create Patient Account"}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E2E8F0] flex items-center justify-between text-sm">
            <span className="text-[#64748B]">Already registered?</span>
            <Link
              to={isDoctor ? "/login?role=doctor" : "/login?role=patient"}
              className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
            >
              Sign In
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Signup;