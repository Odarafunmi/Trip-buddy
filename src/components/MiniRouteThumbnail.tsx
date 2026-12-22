/**
 * Minimalist street-grid mini map thumbnail using Nigerian green, white, and soft gray.
 */
export function MiniRouteThumbnail({
  variant = 0,
  accent = '#008751',
  className = 'w-16 h-16 shrink-0',
}: {
  variant?: number;
  accent?: string;
  className?: string;
}) {
  const paths = [
    'M10 50 C 20 46, 26 24, 38 22 S 48 16, 54 12',
    'M12 16 C 24 22, 26 42, 42 40 S 48 48, 54 50',
    'M10 38 C 24 34, 28 18, 40 24 S 46 32, 54 20',
  ];
  const d = paths[variant % paths.length];

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={`rounded-2xl bg-[#F4F6F5] border border-[#DFE6E2] ${className}`}
      aria-hidden="true"
    >
      {/* Subtle park & water hint blocks */}
      <rect x="2" y="2" width="18" height="14" rx="3" fill="#E1F0E8" />
      <rect x="44" y="42" width="18" height="20" rx="3" fill="#DCEAF4" />
      {/* Subtle road grid */}
      <path d="M0 18h64M0 36h64M0 52h64M18 0v64M38 0v64M54 0v64" stroke="#E2E8E5" strokeWidth="1" />
      <path d="M8 64L56 0" stroke="#EAEFED" strokeWidth="1.2" />
      {/* Route curve */}
      <path d={d} stroke={accent} strokeWidth="2.5" strokeLinecap="round" fill="none" />
      {/* Start/End nodes */}
      <circle
        cx={variant % 3 === 1 ? 12 : 10}
        cy={variant % 3 === 1 ? 16 : variant % 3 === 2 ? 38 : 50}
        r="3"
        fill="#008751"
      />
      <circle
        cx="54"
        cy={variant % 3 === 1 ? 50 : variant % 3 === 2 ? 20 : 12}
        r="3.5"
        fill={accent}
        stroke="#FFFFFF"
        strokeWidth="1.5"
      />
    </svg>
  );
}

/**
 * Tiny inline route sparkline echoing the mobility card footer.
 */
export function RouteSparkline({
  color = '#008751',
  dashed = false,
}: {
  color?: string;
  dashed?: boolean;
}) {
  return (
    <svg viewBox="0 0 110 26" fill="none" className="w-24 h-6" aria-hidden="true">
      <path
        d="M4 19 C 24 20, 32 7, 50 11 S 76 22, 106 8"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray={dashed ? '4 4' : undefined}
      />
      <circle cx="4" cy="19" r="3" fill="#008751" />
      <circle cx="106" cy="8" r="3.5" fill={color} stroke="#FFFFFF" strokeWidth="1.5" />
    </svg>
  );
}
