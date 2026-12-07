import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
import loginVisual from "../assets/images/telehealth_login_visual_1796460353244.jpg";
import { BrandLogo } from "../components/BrandLogo";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getRoleHomeRoute } from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setSession } = useAuth();
  const { showToast } = useToast();

  const portalHint = searchParams.get("role") || "";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // 2-step Forgot password flow
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetCodeSent, setResetCodeSent] = useState(false);
  const [devResetHint, setDevResetHint] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  const portalLabel =
    portalHint === "doctor"
      ? "Doctor Workspace"
      : portalHint === "admin"
      ? "Administrator Console"
      : portalHint === "patient"
      ? "Patient Portal"
      : "Secure Healthcare Sign In";

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!email.trim() || !password) {
      setErrorMessage("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = await parseJsonResponse(response);

      if (!response.ok) {
        setErrorMessage(data.message || "Invalid email or password.");
        return;
      }

      const onboardingCompleted =
        data.onboardingCompleted !== undefined ? Boolean(data.onboardingCompleted) : true;
      setSession(data.user, data.token || null, onboardingCompleted);

      showToast(`Signed in as ${data.user.name}`, "success");
      navigate(getRoleHomeRoute(data.user?.role, onboardingCompleted));
    } catch (error) {
      console.error(error);
      setErrorMessage("Unable to connect to authentication server.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestCode = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    if (!resetEmail.trim()) {
      setErrorMessage("Enter your registered account email.");
      return;
    }

    setResetting(true);
    try {
      const response = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail.trim() }),
      });
      const data = await parseJsonResponse(response);
      if (!response.ok) {
        setErrorMessage(data.message || "Unable to issue verification code.");
        return;
      }
      setResetCodeSent(true);
      setDevResetHint(data.devResetCode || "");
      showToast(data.message || "Verification code sent.", "info");
    } catch {
      setErrorMessage("Unable to reach server.");
    } finally {
      setResetting(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!resetEmail.trim() || !resetCode.trim() || !newPassword) {
      setErrorMessage("Enter your email, verification code, and new password.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setResetting(true);
    try {
      const response = await apiFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: resetEmail.trim(),
          resetCode: resetCode.trim(),
          newPassword,
        }),
      });
      const data = await parseJsonResponse(response);

      if (!response.ok) {
        setErrorMessage(data.message || "Unable to update password.");
        return;
      }

      showToast(data.message || "Password updated successfully.", "success");
      setEmail(resetEmail.trim());
      setPassword("");
      setResetCode("");
      setDevResetHint("");
      setResetCodeSent(false);
      setNewPassword("");
      setConfirmNewPassword("");
      setForgotMode(false);
    } catch {
      setErrorMessage("Unable to reach server to reset password.");
    } finally {
      setResetting(false);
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
            onClick={() => navigate("/")}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] hover:text-[#163B65] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Portals</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-2 bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden shadow-sm items-stretch">
          {/* Left Healthcare Illustration Panel */}
          <div className="bg-[#EFF6FF] p-8 sm:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#E2E8F0]">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#0D9488]">
                {portalLabel}
              </p>
              <h1 className="mt-2 text-2xl sm:text-3xl font-bold text-[#163B65] leading-snug [text-wrap:balance]">
                Remote vital monitoring &amp; clinical risk insight
              </h1>
              <p className="mt-3 text-sm text-[#64748B] leading-relaxed">
                Sign in with your assigned clinical, administrative, or patient credentials to enter your dedicated workspace.
              </p>
            </div>

            <div className="my-6 rounded-xl overflow-hidden border border-[#BFDBFE]/60 bg-[#EFF6FF]">
              <img
                src={loginVisual}
                alt="Minimalist healthcare pulse and stethoscope medical illustration"
                referrerPolicy="no-referrer"
                className="w-full h-56 sm:h-64 object-cover"
              />
            </div>

            <div className="flex items-start gap-3 text-xs text-[#163B65]">
              <ShieldCheck className="h-4 w-4 text-[#0D9488] shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                Protected by role-based access control. Patient vitals and diagnostic reports follow HL7 FHIR R4 resource structure.
              </span>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="p-8 sm:p-10 flex flex-col justify-center">
            {!forgotMode ? (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-[#163B65]">Sign in</h2>
                  <p className="mt-1 text-sm text-[#64748B]">
                    Enter your credentials to access your healthcare dashboard.
                  </p>
                </div>

                <form onSubmit={handleLogin} className="mt-6 space-y-5">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Email address
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        placeholder="name@hospital.org"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-sm font-medium text-[#1E293B]"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMessage("");
                          setResetEmail(email);
                          setResetCodeSent(false);
                          setDevResetHint("");
                          setResetCode("");
                          setForgotMode(true);
                        }}
                        className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-11 py-2.5 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#64748B] hover:text-[#1E293B] rounded"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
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
                    className="w-full rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
                  >
                    {submitting ? "Signing in..." : "Sign In"}
                  </button>
                </form>

                <div className="mt-7 pt-6 border-t border-[#E2E8F0] flex items-center justify-between gap-4 text-sm">
                  <span className="text-[#64748B]">New patient?</span>
                  <button
                    type="button"
                    onClick={() => navigate("/signup")}
                    className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                  >
                    Create Patient Account
                  </button>
                </div>
              </>
            ) : !resetCodeSent ? (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-[#163B65]">Reset password</h2>
                  <p className="mt-1 text-sm text-[#64748B]">
                    Enter your registered email to receive a 6-digit verification code.
                  </p>
                </div>

                <form onSubmit={handleRequestCode} className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="reset-email"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Registered Email
                    </label>
                    <input
                      id="reset-email"
                      type="email"
                      placeholder="name@hospital.org"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>

                  {errorMessage && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
                    >
                      {errorMessage}
                    </div>
                  )}

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={resetting}
                      className="flex-1 rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                    >
                      {resetting ? "Sending..." : "Send Verification Code"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage("");
                        setForgotMode(false);
                      }}
                      className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-[#163B65]">Verify &amp; update</h2>
                  <p className="mt-1 text-sm text-[#64748B]">
                    Enter the verification code issued for <span className="font-medium text-[#163B65]">{resetEmail}</span>.
                  </p>
                </div>

                {devResetHint && (
                  <div className="mt-4 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs text-[#163B65]">
                    Development preview verification code:{" "}
                    <strong className="font-mono">{devResetHint}</strong>
                  </div>
                )}

                <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="reset-code"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Verification Code
                    </label>
                    <input
                      id="reset-code"
                      type="text"
                      placeholder="6-digit code"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-mono text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reset-new-password"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      New Password
                    </label>
                    <input
                      id="reset-new-password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter new password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="reset-confirm-password"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <input
                      id="reset-confirm-password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Re-enter new password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>

                  {errorMessage && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#DC2626]"
                    >
                      {errorMessage}
                    </div>
                  )}

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={resetting}
                      className="flex-1 rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                    >
                      {resetting ? "Updating..." : "Update Password"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage("");
                        setResetCodeSent(false);
                        setForgotMode(false);
                      }}
                      className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default Login;