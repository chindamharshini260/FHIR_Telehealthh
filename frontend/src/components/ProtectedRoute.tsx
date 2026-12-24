import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getRoleHomeRoute } from "../utils/clinical";

type AllowedRole = "patient" | "doctor" | "admin";

interface ProtectedRouteProps {
  allowedRoles: AllowedRole[];
  children: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { user, onboardingCompleted, authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-sm text-[#64748B]">
          <div className="h-7 w-7 rounded-full border-2 border-[#E2E8F0] border-t-[#2563EB] animate-spin" />
          <span>Verifying session...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    const loginRole = allowedRoles.length === 1 ? `?role=${allowedRoles[0]}` : "";
    return <Navigate to={`/login${loginRole}`} replace />;
  }

  const role = (user.role || "").toLowerCase().trim();
  if (!allowedRoles.includes(role as AllowedRole)) {
    return <Navigate to={getRoleHomeRoute(role, onboardingCompleted)} replace />;
  }

  return <>{children}</>;
}
