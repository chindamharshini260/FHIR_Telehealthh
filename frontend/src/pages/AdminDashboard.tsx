import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff, KeyRound, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getRoleHomeRoute } from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

type UserSummary = {
  id: string;
  name: string;
  email: string;
  role: string;
  created_at?: string;
};

function generateStrongPassword(length = 14): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*";
  const all = upper + lower + digits + symbols;
  const pick = (charset: string) => {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return charset[arr[0] % charset.length];
  };

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  // Fisher-Yates shuffle using crypto RNG
  const rand = new Uint32Array(chars.length);
  window.crypto.getRandomValues(rand);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function AdminDashboard() {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState<UserSummary[]>([]);
  const [roleFilter, setRoleFilter] = useState("all");
  const [loading, setLoading] = useState(true);

  // Provision user modal
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("doctor");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);

  // Reset doctor/patient password modal
  const [resetTarget, setResetTarget] = useState<UserSummary | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);

  // Change own admin password modal
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [ownNewPassword, setOwnNewPassword] = useState("");
  const [ownConfirmPassword, setOwnConfirmPassword] = useState("");
  const [changingOwnPw, setChangingOwnPw] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/");
      return;
    }

    const userRole = (user.role || "").toLowerCase().trim();
    if (userRole !== "admin") {
      navigate(getRoleHomeRoute(userRole, onboardingCompleted));
      return;
    }

    fetchUsers();
  }, [authLoading, navigate, onboardingCompleted, user]);

  const fetchUsers = async () => {
    try {
      const res = await apiFetch("/api/admin/users");
      if (res.ok) {
        setUsers(await parseJsonResponse(res));
      }
    } catch (err) {
      console.error("Admin data fetch error:", err);
    } finally {
      setLoading(false);
    }
  };

  const closeCreateModal = () => {
    setModalOpen(false);
    setName("");
    setEmail("");
    setRole("doctor");
    setPassword("");
    setShowPassword(false);
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || !email.trim()) {
      showToast("Full name (min 2 chars) and email are required.", "error");
      return;
    }
    if (password.length < 8) {
      showToast("Temporary password must be at least 8 characters.", "error");
      return;
    }

    setCreating(true);
    try {
      const res = await apiFetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), role, password }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        showToast(data.message || "Failed to add user.", "error");
        return;
      }
      showToast(`Created ${role} account for ${name.trim()}.`, "success");
      closeCreateModal();
      await fetchUsers();
    } catch {
      showToast("Unable to create user.", "error");
    } finally {
      setCreating(false);
    }
  };

  const closeResetModal = () => {
    setResetTarget(null);
    setResetNewPassword("");
    setShowResetPassword(false);
  };

  const handleResetUserPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetNewPassword.length < 8) {
      showToast("New password must be at least 8 characters.", "error");
      return;
    }

    setResettingPassword(true);
    try {
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(resetTarget.id)}/password`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: resetNewPassword }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        showToast(data.message || "Failed to reset password.", "error");
        return;
      }
      showToast(`Updated password for ${resetTarget.name}.`, "success");
      closeResetModal();
    } catch {
      showToast("Unable to reset password.", "error");
    } finally {
      setResettingPassword(false);
    }
  };

  const closeChangePwModal = () => {
    setChangePwOpen(false);
    setCurrentPassword("");
    setOwnNewPassword("");
    setOwnConfirmPassword("");
  };

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      showToast("Enter your current password.", "error");
      return;
    }
    if (ownNewPassword.length < 8) {
      showToast("New password must be at least 8 characters.", "error");
      return;
    }
    if (ownNewPassword !== ownConfirmPassword) {
      showToast("New passwords do not match.", "error");
      return;
    }

    setChangingOwnPw(true);
    try {
      const res = await apiFetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword: ownNewPassword }),
      });
      const data = await parseJsonResponse(res);
      if (!res.ok) {
        showToast(data.message || "Failed to change password.", "error");
        return;
      }
      showToast("Administrator password updated.", "success");
      closeChangePwModal();
    } catch {
      showToast("Unable to update password.", "error");
    } finally {
      setChangingOwnPw(false);
    }
  };

  const filteredUsers = useMemo(
    () => (roleFilter === "all" ? users : users.filter((u) => u.role === roleFilter)),
    [users, roleFilter]
  );

  const doctorCount = users.filter((u) => u.role === "doctor").length;
  const adminCount = users.filter((u) => u.role === "admin").length;
  const patientCount = users.filter((u) => u.role === "patient").length;

  return (
    <AppShell
      title="Platform Administration"
      subtitle="Manage clinical staff accounts, role assignments, and HL7 FHIR gateway readiness."
      action={
        <button
          type="button"
          onClick={() => {
            setRole("doctor");
            setPassword("");
            setShowPassword(false);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Provision User</span>
        </button>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Licensed Clinicians</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {doctorCount}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Verified physicians</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Registered Patients</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {patientCount}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Active portal members</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Platform Administrators</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {adminCount}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">System governance account</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">HL7 FHIR R4 Gateway</span>
          <div className="mt-2 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#16A34A]" />
            <span className="text-lg font-bold text-[#16A34A]">Operational</span>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Observation &amp; Condition APIs ready</p>
        </div>
      </div>

      {/* Directory Table */}
      <section className="mt-6 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#163B65]">Platform Accounts &amp; Roles</h2>
            <p className="text-xs text-[#64748B]">Authorized clinicians, administrators, and patients</p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] overflow-x-auto">
            {[
              { key: "all", label: "All" },
              { key: "doctor", label: "Doctors" },
              { key: "patient", label: "Patients" },
              { key: "admin", label: "Admins" },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setRoleFilter(tab.key)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                  roleFilter === tab.key
                    ? "bg-white text-[#163B65] shadow-sm"
                    : "text-[#64748B] hover:text-[#1E293B]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-12 rounded-lg bg-[#F8FAFC] animate-pulse" />
            <div className="h-12 rounded-lg bg-[#F8FAFC] animate-pulse" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#64748B]">
                  <th className="py-3 px-6">Name</th>
                  <th className="py-3 px-6">Email</th>
                  <th className="py-3 px-6">Account ID</th>
                  <th className="py-3 px-6">Role</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3.5 px-6 font-semibold text-[#163B65]">{u.name}</td>
                    <td className="py-3.5 px-6 text-[#64748B]">{u.email}</td>
                    <td className="py-3.5 px-6 font-mono text-xs text-[#64748B]">{u.id}</td>
                    <td className="py-3.5 px-6">
                      <StatusBadge
                        status={
                          u.role === "admin"
                            ? "completed"
                            : u.role === "doctor"
                            ? "approved"
                            : "neutral"
                        }
                        label={u.role.replace("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                      />
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {u.role === "admin" ? (
                        u.id === user?.id ? (
                          <button
                            type="button"
                            onClick={() => setChangePwOpen(true)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Change Password</span>
                          </button>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">—</span>
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setResetNewPassword("");
                            setShowResetPassword(false);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Reset Password</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Provision User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#163B65]/30 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="text-base font-bold text-[#163B65]">Provision Platform User</h2>
              <button
                type="button"
                onClick={closeCreateModal}
                className="p-1 text-[#64748B] hover:text-[#1E293B]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Full Name</label>
                <input
                  type="text"
                  placeholder="Dr. Elena Brooks"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Email</label>
                <input
                  type="email"
                  placeholder="elena.brooks@hospital.org"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm"
                >
                  <option value="doctor">Doctor</option>
                  <option value="patient">Patient</option>
                  {adminCount === 0 && <option value="admin">Administrator</option>}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#1E293B]">
                    Temporary Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setPassword(generateStrongPassword());
                      setShowPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Generate</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8F0] pl-3 pr-10 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#1E293B]"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1 text-xs text-[#64748B]">
                  Share this temporary password securely. It is not displayed again after saving.
                </p>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeCreateModal}
                  className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-medium text-[#1E293B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {creating ? "Saving..." : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Doctor/Patient Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#163B65]/30 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="text-base font-bold text-[#163B65]">Reset User Password</h2>
              <button
                type="button"
                onClick={closeResetModal}
                className="p-1 text-[#64748B] hover:text-[#1E293B]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleResetUserPassword} className="mt-4 space-y-4">
              <p className="text-xs text-[#64748B]">
                Set a new temporary password for{" "}
                <strong className="text-[#163B65]">{resetTarget.name}</strong> ({resetTarget.email}).
              </p>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-[#1E293B]">New Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetNewPassword(generateStrongPassword());
                      setShowResetPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Generate</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showResetPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Minimum 8 characters"
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8F0] pl-3 pr-10 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#1E293B]"
                    aria-label={showResetPassword ? "Hide password" : "Show password"}
                  >
                    {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeResetModal}
                  className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-medium text-[#1E293B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingPassword}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {resettingPassword ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Own Admin Password Modal */}
      {changePwOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#163B65]/30 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="text-base font-bold text-[#163B65]">Change Administrator Password</h2>
              <button
                type="button"
                onClick={closeChangePwModal}
                className="p-1 text-[#64748B] hover:text-[#1E293B]"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleChangeOwnPassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Minimum 8 characters"
                  value={ownNewPassword}
                  onChange={(e) => setOwnNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={ownConfirmPassword}
                  onChange={(e) => setOwnConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeChangePwModal}
                  className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-xs font-medium text-[#1E293B]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={changingOwnPw}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {changingOwnPw ? "Updating..." : "Save Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default AdminDashboard;
