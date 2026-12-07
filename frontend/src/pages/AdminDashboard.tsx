import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, ShieldCheck, X } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getRoleHomeRoute } from "../utils/clinical";
import { apiFetch } from "../services/api";

type UserSummary = {
  id: string;
  name: string;
  email: string;
  role: string;
  created_at?: string;
};

function AdminDashboard() {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState<UserSummary[]>([]);
  const [roleFilter, setRoleFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("doctor");
  const [password, setPassword] = useState("password");
  const [creating, setCreating] = useState(false);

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
        setUsers(await res.json());
      }
    } catch (err) {
      console.error("Admin data fetch error:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      showToast("Name and email are required.", "error");
      return;
    }

    setCreating(true);
    try {
      const res = await apiFetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), role, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.message || "Failed to add user.", "error");
        return;
      }
      showToast(`Created ${role.replace("_", " ")} account for ${name}.`, "success");
      setModalOpen(false);
      setName("");
      setEmail("");
      await fetchUsers();
    } catch {
      showToast("Unable to create user.", "error");
    } finally {
      setCreating(false);
    }
  };

  const filteredUsers = useMemo(
    () => (roleFilter === "all" ? users : users.filter((u) => u.role === roleFilter)),
    [users, roleFilter]
  );

  const doctorCount = users.filter((u) => u.role === "doctor").length;
  const labCount = users.filter((u) => u.role === "lab_technician").length;
  const patientCount = users.filter((u) => u.role === "patient").length;

  return (
    <AppShell
      title="Platform Administration"
      subtitle="Manage clinical staff accounts, role assignments, and HL7 FHIR gateway readiness."
      action={
        <button
          type="button"
          onClick={() => setModalOpen(true)}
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
          <span className="text-xs font-medium text-[#64748B]">Lab Technicians</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {labCount}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Diagnostic staff</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <span className="text-xs font-medium text-[#64748B]">Registered Patients</span>
          <div className="mt-2 text-2xl font-bold text-[#163B65] font-mono tabular-nums">
            {patientCount}
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Active portal members</p>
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
            <p className="text-xs text-[#64748B]">Authorized clinicians, lab personnel, and patients</p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] overflow-x-auto">
            {[
              { key: "all", label: "All" },
              { key: "doctor", label: "Doctors" },
              { key: "lab_technician", label: "Lab Staff" },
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#163B65]/30 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h2 className="text-base font-bold text-[#163B65]">Provision Platform User</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#64748B] hover:text-[#1E293B]"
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
                  <option value="lab_technician">Lab Technician</option>
                  <option value="patient">Patient</option>
                  <option value="admin">Administrator</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                  Temporary Password
                </label>
                <input
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
    </AppShell>
  );
}

export default AdminDashboard;
