import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getRoleHomeRoute } from "../utils/clinical";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: "patient" | "doctor" | "admin" | "lab_technician" | string;
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem("loggedInUser");
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function useAuthUser(allowedRoles?: string[]): AuthUser | null {
  const navigate = useNavigate();
  const [user] = useState<AuthUser | null>(() => getStoredUser());

  useEffect(() => {
    if (!user) {
      navigate("/login");
      return;
    }
    if (allowedRoles && allowedRoles.length > 0) {
      const normalized = (user.role || "").toLowerCase().trim();
      if (!allowedRoles.includes(normalized)) {
        navigate(getRoleHomeRoute(user.role));
      }
    }
  }, [user, navigate, allowedRoles]);

  return user;
}
