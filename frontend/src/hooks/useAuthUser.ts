import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth, type AuthUser } from "../context/AuthContext";
import { getRoleHomeRoute } from "../utils/clinical";

export type { AuthUser };

export function useAuthUser(allowedRoles?: string[]): AuthUser | null {
  const navigate = useNavigate();
  const { user, onboardingCompleted, authLoading } = useAuth();

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/login");
      return;
    }
    if (allowedRoles && allowedRoles.length > 0) {
      const normalized = (user.role || "").toLowerCase().trim();
      if (!allowedRoles.includes(normalized)) {
        navigate(getRoleHomeRoute(user.role, onboardingCompleted));
      }
    }
  }, [authLoading, user, onboardingCompleted, navigate, allowedRoles]);

  return user;
}
