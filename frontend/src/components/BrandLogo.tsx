interface BrandLogoProps {
  compact?: boolean;
}

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div
        className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2563EB] text-white shrink-0"
        aria-hidden="true"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 4V20M4 12H20"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.5" />
        </svg>
      </div>
      {!compact && (
        <span className="font-[var(--font-display)] text-base font-bold tracking-tight text-[#163B65] whitespace-nowrap shrink-0">
          FHIR Telehealth
        </span>
      )}
    </div>
  );
}
