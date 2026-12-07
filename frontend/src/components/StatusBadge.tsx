import { AlertTriangle, CheckCircle2, Clock, Info, ShieldAlert } from "lucide-react";

type Variant =
  | "low"
  | "moderate"
  | "high"
  | "incomplete"
  | "approved"
  | "pending"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "urgent"
  | "routine"
  | "neutral";

interface StatusBadgeProps {
  status: string;
  label?: string;
}

export function StatusBadge({ status, label }: StatusBadgeProps) {
  const normalized = status.toLowerCase().trim() as Variant;
  const display =
    label ||
    status
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());

  if (normalized === "high" || normalized === "cancelled" || normalized === "urgent") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1 text-xs font-semibold text-[#DC2626] whitespace-nowrap shrink-0">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        <span>{display}</span>
      </span>
    );
  }

  if (normalized === "moderate" || normalized === "pending" || normalized === "in_progress") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1 text-xs font-semibold text-[#B45309] whitespace-nowrap shrink-0">
        {normalized === "moderate" ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Clock className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{display}</span>
      </span>
    );
  }

  if (normalized === "low" || normalized === "approved" || normalized === "completed") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 text-xs font-semibold text-[#16A34A] whitespace-nowrap shrink-0">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>{display}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#64748B] whitespace-nowrap shrink-0">
      <Info className="h-3.5 w-3.5 shrink-0" />
      <span>{display}</span>
    </span>
  );
}
