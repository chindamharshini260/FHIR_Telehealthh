import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Calendar, Clock } from "lucide-react";
import { AppShell } from "../layouts/AppShell";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { getRoleHomeRoute } from "../utils/clinical";
import { apiFetch, parseJsonResponse } from "../services/api";

type Doctor = {
  id: string;
  name: string;
  email: string;
};

type Appointment = {
  id: string;
  appointment_date: string;
  reason: string | null;
  status: string;
  doctor_name: string;
  doctor_email: string;
};

function Appointments() {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();
  const { showToast } = useToast();

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [doctorId, setDoctorId] = useState("");
  const [appointmentDate, setAppointmentDate] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/");
      return;
    }

    const userRole = (user.role || "").toLowerCase().trim();
    if (userRole === "doctor") {
      navigate("/doctor/appointments");
      return;
    }
    if (userRole !== "patient") {
      navigate(getRoleHomeRoute(userRole, onboardingCompleted));
      return;
    }

    fetchDoctors();
    fetchAppointments(user.id);
  }, [authLoading, navigate, onboardingCompleted, user]);

  const fetchDoctors = async () => {
    try {
      const res = await apiFetch("/api/doctors");
      if (res.ok) setDoctors(await parseJsonResponse(res));
    } catch (error) {
      console.error("Doctor fetch error:", error);
    }
  };

  const fetchAppointments = async (patientId: string) => {
    try {
      const res = await apiFetch(`/api/appointments/patient/${encodeURIComponent(patientId)}`);
      if (res.ok) setAppointments(await parseJsonResponse(res));
    } catch (error) {
      console.error("Appointment fetch error:", error);
    }
  };

  const requestAppointment = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!doctorId || !appointmentDate) {
      showToast("Please select a doctor and appointment date.", "error");
      return;
    }

    setSaving(true);
    try {
      const response = await apiFetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: user.id,
          doctorId,
          appointmentDate,
          reason,
        }),
      });

      const data = await parseJsonResponse(response);
      if (!response.ok) {
        showToast(data.message || "Failed to request appointment.", "error");
        return;
      }

      showToast("Appointment requested successfully.", "success");
      setDoctorId("");
      setAppointmentDate("");
      setReason("");
      await fetchAppointments(user.id);
    } catch (error) {
      console.error(error);
      showToast("Unable to connect to server.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title="Appointments"
      subtitle="Schedule virtual consultations and track clinician confirmations."
    >
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Request Form */}
        <section className="lg:col-span-2 bg-white rounded-xl border border-[#E2E8F0] p-6 h-fit">
          <h2 className="text-base font-bold text-[#163B65]">Request an Appointment</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Choose an attending physician and preferred date.
          </p>

          <form onSubmit={requestAppointment} className="mt-5 space-y-4">
            <div>
              <label htmlFor="apt-doctor" className="block text-xs font-semibold text-[#1E293B] mb-1.5">
                Attending Physician
              </label>
              <select
                id="apt-doctor"
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
              >
                <option value="">Select a doctor</option>
                {doctors.map((doctor) => (
                  <option key={doctor.id} value={doctor.id}>
                    {doctor.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="apt-date" className="block text-xs font-semibold text-[#1E293B] mb-1.5">
                Preferred Date &amp; Time
              </label>
              <input
                id="apt-date"
                type="datetime-local"
                value={appointmentDate}
                onChange={(e) => setAppointmentDate(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#1E293B] font-mono tabular-nums focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label htmlFor="apt-reason" className="block text-xs font-semibold text-[#1E293B] mb-1.5">
                Reason for Visit
              </label>
              <input
                id="apt-reason"
                type="text"
                placeholder="e.g. Blood pressure follow-up"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#1E293B] focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
            >
              {saving ? "Submitting Request..." : "Request Appointment"}
            </button>
          </form>
        </section>

        {/* Appointment List */}
        <section className="lg:col-span-3 bg-white rounded-xl border border-[#E2E8F0] p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#163B65]">Scheduled &amp; Pending Visits</h2>
              <p className="text-xs text-[#64748B]">Your telehealth appointment history</p>
            </div>
            <span className="text-xs font-semibold text-[#64748B] tabular-nums">
              {appointments.length} total
            </span>
          </div>

          {appointments.length === 0 ? (
            <div className="py-12 text-center bg-[#F8FAFC] rounded-lg">
              <Calendar className="h-8 w-8 text-[#94A3B8] mx-auto" />
              <p className="mt-2 text-sm font-semibold text-[#163B65]">No appointments scheduled</p>
              <p className="mt-1 text-xs text-[#64748B]">
                Submit the form on the left to book your next consultation.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {appointments.map((apt) => (
                <div key={apt.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#163B65]">{apt.doctor_name}</div>
                    <div className="mt-0.5 text-xs text-[#64748B]">
                      {apt.doctor_email}
                      {apt.reason ? ` · ${apt.reason}` : ""}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#1E293B] font-mono tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-[#64748B]" />
                      <span>{new Date(apt.appointment_date).toLocaleString()}</span>
                    </div>
                  </div>
                  <StatusBadge status={apt.status} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

export default Appointments;