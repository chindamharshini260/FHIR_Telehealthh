import type { UserRole } from "../models/types.js";

/**
 * Resolves a stored database/user role strictly to one of the 3 supported roles.
 * Never infers privileged roles from email or display name substrings.
 */
export function resolveEffectiveRole(
  rawRole: string | undefined,
  _email?: string,
  _name?: string
): UserRole {
  const normalized = (rawRole || "").toLowerCase().trim();
  if (normalized === "doctor") return "doctor";
  if (normalized === "admin") return "admin";
  return "patient";
}
