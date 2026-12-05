import type { UserRole } from "../models/types.js";

export function resolveEffectiveRole(
  rawRole: string | undefined,
  email: string,
  name?: string
): UserRole {
  const normalized = (rawRole || "").toLowerCase().trim();
  const lowerEmail = email.toLowerCase();
  const lowerName = (name || "").toLowerCase();

  if (lowerEmail.includes("doctor") || lowerName.includes("doctor")) {
    return "doctor";
  }
  if (lowerEmail.includes("admin") || lowerName.includes("admin")) {
    return "admin";
  }
  if (lowerEmail.includes("lab") || normalized === "lab_technician" || normalized === "lab") {
    return "lab_technician";
  }
  if (normalized === "doctor" || normalized === "admin" || normalized === "lab_technician") {
    return normalized as UserRole;
  }
  return "patient";
}
