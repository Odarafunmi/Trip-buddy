import type { VehicleType } from '../types';

interface VehicleIllustrationProps {
  vehicle: VehicleType | 'drive' | 'walk' | 'none';
  className?: string;
}

/**
 * Crisp minimalist architectural studio illustrations matching the pure white
 * mobility reference style. Zero external image weight for slow Lagos networks.
 */
export function VehicleIllustration({ vehicle, className = 'w-full h-32' }: VehicleIllustrationProps) {
  switch (vehicle) {
    case 'danfo':
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label="Lagos Danfo yellow minibus">
          {/* Soft floor shadow */}
          <ellipse cx="180" cy="128" rx="126" ry="9" fill="#F0F0F2" />
          {/* Body */}
          <rect x="64" y="42" width="232" height="72" rx="16" fill="#F59E0B" />
          {/* Characteristic twin black stripes */}
          <rect x="64" y="84" width="232" height="6" fill="#18181B" />
          <rect x="64" y="95" width="232" height="4" fill="#18181B" />
          {/* Front slope highlight */}
          <path d="M276 42h4c9 0 16 7 16 16v40c0 9-7 16-16 16h-4V42z" fill="#D97706" />
          {/* Roof rack line */}
          <rect x="88" y="34" width="156" height="5" rx="2.5" fill="#18181B" />
          <rect x="108" y="38" width="4" height="5" fill="#18181B" />
          <rect x="218" y="38" width="4" height="5" fill="#18181B" />
          {/* Windows */}
          <rect x="80" y="53" width="44" height="24" rx="5" fill="#FFFFFF" fillOpacity="0.92" />
          <rect x="132" y="53" width="44" height="24" rx="5" fill="#FFFFFF" fillOpacity="0.92" />
          <rect x="184" y="53" width="44" height="24" rx="5" fill="#FFFFFF" fillOpacity="0.92" />
          <path d="M236 53h38c5 0 9 4 9 9v15h-47V53z" fill="#FFFFFF" fillOpacity="0.92" />
          {/* Sliding door seam */}
          <line x1="206" y1="48" x2="206" y2="112" stroke="#18181B" strokeOpacity="0.25" strokeWidth="1.5" />
          {/* Headlight & taillight */}
          <rect x="288" y="96" width="8" height="9" rx="2" fill="#FEF3C7" />
          <rect x="64" y="96" width="6" height="10" rx="2" fill="#DC2626" />
          {/* Wheels */}
          <circle cx="114" cy="116" r="16" fill="#0A0A0B" />
          <circle cx="114" cy="116" r="7" fill="#E4E4E7" />
          <circle cx="248" cy="116" r="16" fill="#0A0A0B" />
          <circle cx="248" cy="116" r="7" fill="#E4E4E7" />
          {/* Minimal motion accent line */}
          <line x1="34" y1="128" x2="62" y2="128" stroke="#E4E4E7" strokeWidth="2" strokeLinecap="round" />
          <line x1="304" y1="128" x2="326" y2="128" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'brt':
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label="Lagos BRT blue transit bus">
          <ellipse cx="180" cy="128" rx="140" ry="9" fill="#F0F0F2" />
          <rect x="44" y="36" width="272" height="78" rx="14" fill="#1D4ED8" />
          {/* Lower white skirt */}
          <rect x="44" y="92" width="272" height="22" rx="0" fill="#0A0A0B" />
          <path d="M44 100h272v2c0 6.6-5.4 12-12 12H56c-6.6 0-12-5.4-12-12v-2z" fill="#0A0A0B" />
          {/* Roof pod */}
          <rect x="116" y="27" width="128" height="9" rx="4.5" fill="#E4E4E7" />
          {/* Continuous panoramic windows */}
          <rect x="58" y="48" width="244" height="30" rx="6" fill="#FFFFFF" fillOpacity="0.94" />
          {/* Subtle mullions */}
          <line x1="112" y1="48" x2="112" y2="78" stroke="#1D4ED8" strokeWidth="3" />
          <line x1="170" y1="48" x2="170" y2="78" stroke="#1D4ED8" strokeWidth="3" />
          <line x1="228" y1="48" x2="228" y2="78" stroke="#1D4ED8" strokeWidth="3" />
          <line x1="274" y1="48" x2="274" y2="78" stroke="#1D4ED8" strokeWidth="3" />
          {/* Amber destination bar */}
          <rect x="276" y="54" width="20" height="7" rx="2" fill="#F59E0B" />
          {/* Headlight & bumper */}
          <rect x="307" y="95" width="9" height="8" rx="2" fill="#FEF3C7" />
          {/* Wheels */}
          <circle cx="104" cy="116" r="16" fill="#0A0A0B" />
          <circle cx="104" cy="116" r="7" fill="#D4D4D8" />
          <circle cx="262" cy="116" r="16" fill="#0A0A0B" />
          <circle cx="262" cy="116" r="7" fill="#D4D4D8" />
          {/* Dedicated lane cue */}
          <line x1="28" y1="128" x2="332" y2="128" stroke="#1D4ED8" strokeOpacity="0.25" strokeWidth="2" strokeDasharray="6 6" />
        </svg>
      );

    case 'keke':
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label="Lagos Keke Napep tricycle">
          <ellipse cx="180" cy="128" rx="92" ry="8" fill="#F0F0F2" />
          {/* Canopy */}
          <path d="M108 54c0-10 8-18 18-18h96c14 0 26 9 30 22l8 22H108V54z" fill="#0A0A0B" />
          {/* Yellow lower body */}
          <path d="M108 80h152l14 14v18H108V80z" fill="#F59E0B" />
          {/* Open side cabin */}
          <rect x="122" y="48" width="54" height="32" rx="4" fill="#FFFFFF" />
          <path d="M188 48h46l8 32h-54V48z" fill="#FFFFFF" />
          {/* Windshield slope */}
          <path d="M244 48l16 32h-8l-14-32h6z" fill="#D4D4D8" />
          {/* Mudguard */}
          <path d="M250 112c0-14 10-22 22-22 10 0 18 7 18 16v6h-40z" fill="#F59E0B" />
          {/* Headlight */}
          <circle cx="272" cy="84" r="5" fill="#FEF3C7" stroke="#0A0A0B" strokeWidth="1.5" />
          {/* Wheels */}
          <circle cx="136" cy="116" r="14" fill="#0A0A0B" />
          <circle cx="136" cy="116" r="6" fill="#E4E4E7" />
          <circle cx="268" cy="116" r="12" fill="#0A0A0B" />
          <circle cx="268" cy="116" r="5" fill="#E4E4E7" />
        </svg>
      );

    case 'korope':
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label="Lagos Korope mini shuttle">
          <ellipse cx="180" cy="128" rx="98" ry="8" fill="#F0F0F2" />
          <rect x="92" y="48" width="176" height="66" rx="14" fill="#FBBF24" />
          <rect x="92" y="84" width="176" height="5" fill="#0A0A0B" />
          <rect x="108" y="57" width="44" height="22" rx="4" fill="#FFFFFF" fillOpacity="0.94" />
          <rect x="160" y="57" width="44" height="22" rx="4" fill="#FFFFFF" fillOpacity="0.94" />
          <path d="M212 57h40c4 0 8 3 8 8v14h-48V57z" fill="#FFFFFF" fillOpacity="0.94" />
          <circle cx="132" cy="116" r="14" fill="#0A0A0B" />
          <circle cx="132" cy="116" r="6" fill="#E4E4E7" />
          <circle cx="232" cy="116" r="14" fill="#0A0A0B" />
          <circle cx="232" cy="116" r="6" fill="#E4E4E7" />
          <rect x="260" y="95" width="8" height="8" rx="2" fill="#FEF3C7" />
        </svg>
      );

    case 'drive':
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label="Car driving mode">
          <ellipse cx="180" cy="128" rx="116" ry="8" fill="#F0F0F2" />
          <path
            d="M78 96c2-12 10-18 24-20l26-22c8-6 18-10 30-10h54c14 0 26 5 35 14l20 18c16 3 26 10 26 22v12H78V96z"
            fill="#0A0A0B"
          />
          <path d="M138 74l18-16h54c9 0 17 4 23 10l6 6H138z" fill="#FFFFFF" fillOpacity="0.92" />
          <line x1="186" y1="58" x2="186" y2="74" stroke="#0A0A0B" strokeWidth="3" />
          <rect x="282" y="88" width="10" height="6" rx="2" fill="#F59E0B" />
          <circle cx="122" cy="112" r="16" fill="#27272A" />
          <circle cx="122" cy="112" r="7" fill="#F4F4F5" />
          <circle cx="242" cy="112" r="16" fill="#27272A" />
          <circle cx="242" cy="112" r="7" fill="#F4F4F5" />
        </svg>
      );

    case 'train':
    case 'ferry':
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label={vehicle}>
          <ellipse cx="180" cy="128" rx="120" ry="8" fill="#F0F0F2" />
          {vehicle === 'ferry' ? (
            <>
              <path d="M68 88h224l-24 26H92L68 88z" fill="#0A0A0B" />
              <rect x="108" y="56" width="136" height="32" rx="6" fill="#F59E0B" />
              <rect x="122" y="64" width="108" height="14" rx="3" fill="#FFFFFF" fillOpacity="0.92" />
              <path d="M60 122c20-6 40 6 60 0s40-6 60 0 40 6 60 0 40-6 60 0" stroke="#A1A1AA" strokeWidth="2" strokeLinecap="round" />
            </>
          ) : (
            <>
              <path d="M52 54c0-10 8-18 18-18h204c24 0 38 22 38 42v26H52V54z" fill="#0A0A0B" />
              <rect x="68" y="52" width="198" height="22" rx="5" fill="#FFFFFF" fillOpacity="0.92" />
              <rect x="52" y="84" width="260" height="6" fill="#F59E0B" />
              <line x1="34" y1="112" x2="326" y2="112" stroke="#D4D4D8" strokeWidth="3" />
            </>
          )}
        </svg>
      );

    case 'walk':
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label="Walking segment">
          <path d="M56 108C124 108 140 52 214 52C258 52 276 74 304 74" stroke="#E4E4E7" strokeWidth="4" strokeDasharray="8 8" strokeLinecap="round" />
          <circle cx="56" cy="108" r="8" fill="#0A0A0B" />
          <circle cx="304" cy="74" r="10" fill="#F59E0B" />
          <circle cx="304" cy="74" r="4" fill="#FFFFFF" />
        </svg>
      );

    case 'none':
    default:
      return (
        <svg viewBox="0 0 360 150" fill="none" className={className} aria-label="No transit data">
          <path d="M64 102C120 48 240 48 296 102" stroke="#D4D4D8" strokeWidth="3" strokeDasharray="8 8" strokeLinecap="round" />
          <circle cx="64" cy="102" r="7" fill="#0A0A0B" />
          <circle cx="296" cy="102" r="7" fill="#FFFFFF" stroke="#0A0A0B" strokeWidth="2.5" />
          <rect x="160" y="60" width="40" height="40" rx="20" fill="#F4F4F5" stroke="#E4E4E7" />
          <path d="M180 73v9M180 88h.01" stroke="#52525B" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
  }
}
