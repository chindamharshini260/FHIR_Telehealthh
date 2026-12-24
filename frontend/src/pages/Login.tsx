import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, Lock, Mail, ShieldCheck, User } from "lucide-react";
import loginVisual from "../assets/images/telehealth_login_visual_1796460353244.jpg";
import { BrandLogo } from "../components/BrandLogo";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getRoleHomeRoute } from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user: currentUser, onboardingCompleted: currentOnboardingCompleted, authLoading, setSession, logout } = useAuth();
  const { showToast } = useToast();

  const portalHint = (searchParams.get("role") || "").toLowerCase().trim();
  const isKnownPortal =
    portalHint === "patient" || portalHint === "doctor" || portalHint === "admin";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // First-run administrator setup (shown only on /login?role=admin when no admin is configured)
  const [checkingAdminSetup, setCheckingAdminSetup] = useState(false);
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [setupName, setSetupName] = useState("System Administrator");
  const [setupEmail, setSetupEmail] = useState("");
  const [setupPassword, setSetupPassword] = useState("");
  const [setupConfirmPassword, setSetupConfirmPassword] = useState("");
  const [settingUpAdmin, setSettingUpAdmin] = useState(false);

  // 2-step Forgot password flow (patients and doctors)
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetCodeSent, setResetCodeSent] = useState(false);
  const [resetStatusMessage, setResetStatusMessage] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setErrorMessage("");
    setForgotMode(false);
    setResetCodeSent(false);
    setResetStatusMessage("");

    if (portalHint !== "admin") {
      setAdminSetupRequired(false);
      setCheckingAdminSetup(false);
      return;
    }

    let cancelled = false;
    setCheckingAdminSetup(true);
    apiFetch("/api/auth/admin/status")
      .then(async (res) => {
        if (!res.ok) return null;
        return parseJsonResponse(res);
      })
      .then((data) => {
        if (cancelled || !data) return;
        const required = Boolean(data.setupRequired);
        setAdminSetupRequired(required);
        if (required && typeof data.defaultEmail === "string" && data.defaultEmail) {
          setSetupEmail(data.defaultEmail);
        }
      })
      .catch(() => {
        if (!cancelled) setAdminSetupRequired(false);
      })
      .finally(() => {
        if (!cancelled) setCheckingAdminSetup(false);
      });

    return () => {
      cancelled = true;
    };
  }, [portalHint]);

  const portalLabel =
    portalHint === "doctor"
      ? "Doctor Workspace"
      : portalHint === "admin"
      ? "Administrator Console"
      : portalHint === "patient"
      ? "Patient Portal"
      : "Secure Healthcare Sign In";

  const headingText =
    portalHint === "doctor"
      ? "Doctor Sign In"
      : portalHint === "admin"
      ? "Administrator Sign In"
      : portalHint === "patient"
      ? "Patient Sign In"
      : "Sign in";

  const subtitleText =
    portalHint === "doctor"
      ? "Sign in with your clinician credentials to manage patients and assessments."
      : portalHint === "admin"
      ? "Sign in to manage clinician accounts and platform access."
      : portalHint === "patient"
      ? "Enter your credentials to view vitals, risk insights, and appointments."
      : "Enter your credentials to access your healthcare dashboard.";

  useEffect(() => {
    if (authLoading || !currentUser) return;
    const activeRole = (currentUser.role || "").toLowerCase().trim();
    if (!isKnownPortal || activeRole === portalHint) {
      const target = getRoleHomeRoute(activeRole, currentOnboardingCompleted);
      if (target !== "/login") {
        navigate(target, { replace: true });
      }
    }
  }, [authLoading, currentUser, currentOnboardingCompleted, isKnownPortal, portalHint, navigate]);

  const activeRoleLabel =
    currentUser?.role === "admin"
      ? "Administrator"
      : currentUser?.role === "doctor"
      ? "Doctor"
      : "Patient";

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!email.trim() || !password) {
      setErrorMessage("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: { email: string; password: string; expectedRole?: string } = {
        email: email.trim(),
        password,
      };
      if (isKnownPortal) {
        payload.expectedRole = portalHint;
      }

      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await parseJsonResponse(response);

      if (!response.ok) {
        setErrorMessage(data.message || "Invalid email or password.");
        return;
      }

      const returnedRole = String(data.user?.role || "").toLowerCase().trim();
      if (returnedRole !== "patient" && returnedRole !== "doctor" && returnedRole !== "admin") {
        setErrorMessage("Received an invalid account role from the server. Please contact support.");
        return;
      }

      if (isKnownPortal && returnedRole !== portalHint) {
        const display =
          returnedRole === "admin"
            ? "Administrator"
            : returnedRole === "doctor"
            ? "Doctor"
            : "Patient";
        setErrorMessage(
          `This account is registered as ${returnedRole === "admin" ? "an" : "a"} ${display}. Please sign in through the ${display} portal.`
        );
        return;
      }

      const onboardingCompleted =
        returnedRole === "patient"
          ? Boolean(data.onboardingCompleted)
          : true;

      setSession(
        { ...data.user, role: returnedRole },
        data.token || null,
        onboardingCompleted
      );

      showToast(`Signed in as ${data.user.name}`, "success");
      navigate(getRoleHomeRoute(returnedRole, onboardingCompleted), { replace: true });
    } catch (error) {
      console.error(error);
      setErrorMessage("Unable to connect to authentication server.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminSetup = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    const cleanName = setupName.trim();
    const cleanEmail = setupEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setErrorMessage("Please enter the administrator's full name (at least 2 characters).");
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }
    if (setupPassword.length < 8) {
      setErrorMessage("Password must be at least 8 characters.");
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setSettingUpAdmin(true);
    try {
      const response = await apiFetch("/api/auth/admin/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          password: setupPassword,
        }),
      });
      const data = await parseJsonResponse(response);
      if (!response.ok) {
        setErrorMessage(data.message || "Unable to complete administrator setup.");
        if (response.status === 409 || response.status === 403) {
          setAdminSetupRequired(false);
        }
        return;
      }

      setSession(data.user, data.token || null, true);
      showToast("Administrator account configured.", "success");
      navigate("/admin");
    } catch {
      setErrorMessage("Unable to connect to authentication server.");
    } finally {
      setSettingUpAdmin(false);
    }
  };

  const handleRequestCode = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    const cleanEmail = resetEmail.trim();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setErrorMessage("Enter a valid registered account email.");
      return;
    }

    setResetting(true);
    try {
      const response = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await parseJsonResponse(response);
      if (!response.ok) {
        setErrorMessage(data.message || "Unable to initiate password reset.");
        return;
      }
      setResetCodeSent(true);
      setResetStatusMessage(
        data.message ||
          "If an eligible account matches that email and email delivery is configured, a verification code has been issued."
      );
      showToast("Password reset request submitted.", "info");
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
    if (newPassword.length < 8) {
      setErrorMessage("New password must be at least 8 characters.");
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
      setResetStatusMessage("");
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
            {checkingAdminSetup ? (
              <div className="space-y-4">
                <div className="h-7 w-48 rounded bg-[#F1F5F9] animate-pulse" />
                <div className="h-4 w-72 rounded bg-[#F1F5F9] animate-pulse" />
                <div className="h-11 w-full rounded-lg bg-[#F1F5F9] animate-pulse mt-6" />
                <div className="h-11 w-full rounded-lg bg-[#F1F5F9] animate-pulse" />
              </div>
            ) : portalHint === "admin" && adminSetupRequired ? (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-[#163B65]">Initialize Administrator</h2>
                  <p className="mt-1 text-sm text-[#64748B]">
                    No administrator account is configured yet. Create the single platform administrator account below.
                  </p>
                </div>

                <form onSubmit={handleAdminSetup} className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="setup-admin-name"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-admin-name"
                        type="text"
                        value={setupName}
                        onChange={(e) => setSetupName(e.target.value)}
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-admin-email"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Administrator Email
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-admin-email"
                        type="email"
                        autoComplete="email"
                        placeholder="admin@hospital.org"
                        value={setupEmail}
                        onChange={(e) => setSetupEmail(e.target.value)}
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-admin-password"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-admin-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="Create a strong password (min 8 chars)"
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-11 py-2.5 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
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
                    <label
                      htmlFor="setup-admin-confirm"
                      className="block text-sm font-medium text-[#1E293B] mb-1.5"
                    >
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="setup-admin-confirm"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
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
                    disabled={settingUpAdmin}
                    className="w-full rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
                  >
                    {settingUpAdmin ? "Configuring..." : "Create Administrator Account"}
                  </button>
                </form>

                <p className="mt-4 text-xs text-[#64748B] leading-relaxed">
                  You can also set <span className="font-mono">ADMIN_EMAIL</span> and{" "}
                  <span className="font-mono">ADMIN_PASSWORD</span> in your environment configuration and restart the server.
                </p>
              </>
            ) : !forgotMode ? (
              <>
                {currentUser && isKnownPortal && currentUser.role !== portalHint && (
                  <div className="mb-5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 text-xs text-[#163B65] space-y-2">
                    <p className="leading-relaxed">
                      You are currently signed in as <strong>{currentUser.name}</strong> ({activeRoleLabel}). Sign out first or enter credentials below to switch accounts.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(getRoleHomeRoute(currentUser.role, currentOnboardingCompleted), {
                            replace: true,
                          })
                        }
                        className="rounded-lg bg-white border border-[#BFDBFE] px-3 py-1.5 font-semibold text-[#163B65] hover:bg-[#F8FAFC]"
                      >
                        Go to {activeRoleLabel} Dashboard
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await logout();
                          showToast("Signed out.", "info");
                        }}
                        className="rounded-lg bg-[#2563EB] px-3 py-1.5 font-semibold text-white hover:bg-[#1D4ED8]"
                      >
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <h2 className="text-2xl font-bold text-[#163B65]">{headingText}</h2>
                  <p className="mt-1 text-sm text-[#64748B]">{subtitleText}</p>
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
                          setResetStatusMessage("");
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

                {portalHint !== "admin" ? (
                  <div className="mt-6 pt-6 border-t border-[#E2E8F0] flex items-center justify-between gap-4 text-sm">
                    <span className="text-[#64748B]">
                      {portalHint === "doctor" ? "New doctor?" : "New patient?"}
                    </span>
                    <Link
                      to={portalHint === "doctor" ? "/signup?role=doctor" : "/signup"}
                      className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                    >
                      {portalHint === "doctor" ? "Create Doctor Account" : "Create Patient Account"}
                    </Link>
                  </div>
                ) : (
                  <div className="mt-6 pt-6 border-t border-[#E2E8F0] text-xs text-[#64748B]">
                    Looking to register as a patient?{" "}
                    <Link
                      to="/signup"
                      className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                    >
                      Create Patient Account
                    </Link>
                  </div>
                )}
              </>
            ) : portalHint === "admin" ? (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-[#163B65]">Administrator password recovery</h2>
                  <p className="mt-2 text-sm text-[#64748B] leading-relaxed">
                    For security, administrator passwords cannot be reset through the sign-in form.
                  </p>
                </div>

                <div className="mt-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3 text-xs text-[#1E293B] leading-relaxed">
                  <p>
                    <strong className="text-[#163B65]">Option 1 — Environment variable:</strong> Set{" "}
                    <span className="font-mono">ADMIN_PASSWORD</span> (and optionally{" "}
                    <span className="font-mono">ADMIN_EMAIL</span>) in your deployment environment or local{" "}
                    <span className="font-mono">.env</span> file, then restart the server.
                  </p>
                  <p>
                    <strong className="text-[#163B65]">Option 2 — Reset command:</strong> Run{" "}
                    <span className="font-mono">npm run admin:reset-password</span> on the server or your local machine to securely set a new password without creating a duplicate account.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage("");
                    setForgotMode(false);
                  }}
                  className="mt-6 w-full rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC]"
                >
                  Back to Sign In
                </button>
              </>
            ) : !resetCodeSent ? (
              <>
                <div>
                  <h2 className="text-2xl font-bold text-[#163B65]">Reset password</h2>
                  <p className="mt-1 text-sm text-[#64748B]">
                    Enter your registered email to request a verification code. If email delivery is not configured, ask a platform administrator to reset your password.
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
                      {resetting ? "Submitting..." : "Send Verification Code"}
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
                    Enter the verification code sent for{" "}
                    <span className="font-medium text-[#163B65]">{resetEmail}</span>.
                  </p>
                </div>

                {resetStatusMessage && (
                  <div className="mt-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#475569] leading-relaxed">
                    {resetStatusMessage}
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
                      placeholder="Enter new password (min 8 chars)"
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