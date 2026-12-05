import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ToastProvider } from "./context/ToastContext";

import LandingPage from "./pages/LandingPage";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Dashboard from "./pages/Dashboard";
import HealthMonitoring from "./pages/HealthMonitoring";
import Conditions from "./pages/Conditions";
import HealthHistory from "./pages/HealthHistory";
import HealthTrends from "./pages/HealthTrends";
import Appointments from "./pages/Appointments";
import DoctorDashboard from "./pages/DoctorDashboard";
import DoctorAppointments from "./pages/DoctorAppointments";
import LabDashboard from "./pages/LabDashboard";
import AdminDashboard from "./pages/AdminDashboard";

function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          {/* Public & Authentication */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />

          {/* Patient Portal */}
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/monitoring" element={<HealthMonitoring />} />
          <Route path="/conditions" element={<Conditions />} />
          <Route path="/history" element={<HealthHistory />} />
          <Route path="/trends" element={<HealthTrends />} />
          <Route path="/appointments" element={<Appointments />} />

          {/* Doctor Portal */}
          <Route path="/doctor" element={<DoctorDashboard />} />
          <Route path="/doctor/appointments" element={<DoctorAppointments />} />

          {/* Lab Technician Portal */}
          <Route path="/lab" element={<LabDashboard />} />

          {/* Admin Portal */}
          <Route path="/admin" element={<AdminDashboard />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}

export default App;