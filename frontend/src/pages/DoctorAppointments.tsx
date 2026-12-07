import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Calendar, Check, Clock, X } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getRoleHomeRoute } from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

type Appointment = {
  id: string;
  appointment_date: string;
  reason: string | null;
  status: string;
  patient_name: string;
  patient_email: string;
};

function DoctorAppointments() {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();
  const { showToast } = useToast();

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/");
      return;
    }

    const userRole = (user.role || "").toLowerCase().trim();
    if (userRole !== "doctor") {
      navigate(getRoleHomeRoute(userRole, onboardingCompleted));
      return;
    }

    fetchAppointments(user.id);
  }, [authLoading, navigate, onboardingCompleted, user]);

  const fetchAppointments = async (doctorId: string) => {
    try {
      const res = await apiFetch(`/api/appointments/doctor/${encodeURIComponent(doctorId)}`);
      if (res.ok) {
        setAppointments(await parseJsonResponse(res));
      }
    } catch (error) {
      console.error("Appointment fetch error:", error);
    } finally {
      setLoading(false);
    }
  };

  const updateStatus = async (appointmentId: string, status: string) => {
    if (!user) return;
    try {
      const response = await apiFetch(`/api/appointments/${appointmentId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });

      const data = await parseJsonResponse(response);
      if (!response.ok) {
        showToast(data.message || "Failed to update appointment.", "error");
        return;
      }

      showToast(`Appointment marked as ${status}.`, "success");
      await fetchAppointments(user.id);
    } catch (error) {
      console.error(error);
      showToast("Unable to update appointment.", "error");
    }
  };

  return (
    <AppShell
      title="Appointment Requests"
      subtitle="Review, approve, or complete scheduled patient telehealth consultations."
      action={
        <button
          type="button"
          onClick={() => navigate("/doctor")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#1E293B] hover:bg-[#F8FAFC] whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Overview</span>
        </button>
      }
    >
      <section className="bg-white rounded-xl border border-[#E2E8F0] p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-[#163B65]">Patient Schedule</h2>
          <span className="text-xs text-[#64748B] tabular-nums">{appointments.length} total</span>
        </div>

        {loading ? (
          <div className="space-y-3">
            <div className="h-20 rounded-lg bg-[#F8FAFC] animate-pulse" />
            <div className="h-20 rounded-lg bg-[#F8FAFC] animate-pulse" />
          </div>
        ) : appointments.length === 0 ? (
          <div className="py-12 text-center bg-[#F8FAFC] rounded-lg">
            <Calendar className="h-8 w-8 text-[#94A3B8] mx-auto" />
            <p className="mt-2 text-sm font-semibold text-[#163B65]">No appointment requests</p>
            <p className="mt-1 text-xs text-[#64748B]">
              New patient consultation requests will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {appointments.map((apt) => (
              <div
                key={apt.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sm font-bold text-[#163B65]">{apt.patient_name}</h3>
                    <span className="text-xs text-[#64748B]">{apt.patient_email}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-[#1E293B] font-mono tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                    <span>{new Date(apt.appointment_date).toLocaleString()}</span>
                  </div>
                  {apt.reason && (
                    <p className="mt-1 text-xs text-[#64748B]">Reason: {apt.reason}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <StatusBadge status={apt.status} />

                  {apt.status === "pending" && (
                    <>
                      <button
                        type="button"
                        onClick={() => updateStatus(apt.id, "approved")}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateStatus(apt.id, "cancelled")}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Decline</span>
                      </button>
                    </>
                  )}

                  {apt.status === "approved" && (
                    <button
                      type="button"
                      onClick={() => updateStatus(apt.id, "completed")}
                      className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0D9488] hover:bg-[#CCFBF1]/40"
                    >
                      Mark Completed
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}

export default DoctorAppointments;