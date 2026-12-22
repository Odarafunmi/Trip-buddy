import type { LatLng, Leg, TripResult, VehicleType } from '../types';

// Lagos State approximate geographic boundary box
export const LAGOS_BOUNDS = {
  minLat: 6.37,
  maxLat: 6.73,
  minLng: 2.7,
  maxLng: 4.35,
};

export const LAGOS_DEFAULT_CENTER: LatLng = { lat: 6.6125, lng: 3.4485 };

export function isInsideLagos(lat: number, lng: number): boolean {
  return (
    lat >= LAGOS_BOUNDS.minLat &&
    lat <= LAGOS_BOUNDS.maxLat &&
    lng >= LAGOS_BOUNDS.minLng &&
    lng <= LAGOS_BOUNDS.maxLng
  );
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function polylineDistanceKm(points: LatLng[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(points[i - 1], points[i]);
  }
  return total / 1000;
}

export function estimateWalkMinutes(meters: number): number {
  // ~78 m/min comfortable Lagos walking pace
  return Math.max(1, Math.round(meters / 78));
}

export function formatNaira(amount: number): string {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`;
}

export function formatFareRange(min: number, max: number): string {
  if (min === max) return formatNaira(min);
  return `${formatNaira(min)}–${formatNaira(max)}`;
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

export function daysSince(dateIso: string | undefined, refIso?: string): number {
  if (!dateIso) return 9999;
  const d = new Date(dateIso + 'T00:00:00Z').getTime();
  const ref = refIso
    ? new Date(refIso + 'T00:00:00Z').getTime()
    : new Date().getTime();
  return Math.max(0, Math.floor((ref - d) / (1000 * 60 * 60 * 24)));
}

export function isLegStale(leg: Leg, maxDays = 90): boolean {
  if (!leg.lastVerifiedDate) return true;
  return daysSince(leg.lastVerifiedDate) > maxDays;
}

export function getLegConfidence(leg: Leg): {
  level: 'verified' | 'partial';
  reason: string;
} {
  if (leg.verificationCount >= 2 && leg.lastVerifiedDate && !isLegStale(leg, 90)) {
    return {
      level: 'verified',
      reason: `Confirmed ${leg.verificationCount}× · last checked ${formatShortDate(leg.lastVerifiedDate)}`,
    };
  }
  if (!leg.lastVerifiedDate) {
    return {
      level: 'partial',
      reason: 'Not yet confirmed on the ground',
    };
  }
  if (isLegStale(leg, 90)) {
    return {
      level: 'partial',
      reason: `Last checked over 90 days ago (${formatShortDate(leg.lastVerifiedDate)})`,
    };
  }
  return {
    level: 'partial',
    reason: `Confirmed once only (${formatShortDate(leg.lastVerifiedDate)}) — verify fare before boarding`,
  };
}

export function formatShortDate(iso?: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function vehicleLabel(v: VehicleType): string {
  switch (v) {
    case 'danfo':
      return 'Danfo';
    case 'korope':
      return 'Korope';
    case 'brt':
      return 'BRT';
    case 'keke':
      return 'Keke';
    case 'train':
      return 'Train';
    case 'ferry':
      return 'Ferry';
  }
}

export function pointTypeLabel(t: string): string {
  switch (t) {
    case 'bus_stop':
      return 'Bus Stop';
    case 'garage':
      return 'Garage';
    case 'brt_terminal':
      return 'BRT Terminal';
    case 'keke_park':
      return 'Keke Park';
    case 'train_station':
      return 'Train Station';
    case 'jetty':
      return 'Ferry Jetty';
    case 'junction':
      return 'Junction';
    default:
      return t;
  }
}

export function googleMapsDirUrl(
  origin: LatLng,
  destination: LatLng,
  travelMode: 'driving' | 'walking' = 'driving'
): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&travelmode=${travelMode}`;
}

export function buildTripShareText(
  trip: TripResult,
  activeDrive?: { label: string; durationMinutes: number; distanceKm: number; trafficLabel: string } | null
): string {
  const lines: string[] = [];
  lines.push(`*Travel Buddy: ${trip.origin.name} → ${trip.destination.name}*`);
  if (activeDrive) {
    lines.push(
      `Drive · ${activeDrive.label} · Est. ${activeDrive.durationMinutes} min · ${activeDrive.distanceKm} km (${activeDrive.trafficLabel} traffic)`
    );
    lines.push(
      googleMapsDirUrl(
        { lat: trip.origin.lat, lng: trip.origin.lng },
        { lat: trip.destination.lat, lng: trip.destination.lng },
        'driving'
      )
    );
  } else if (trip.confidence === 'none') {
    lines.push('No verified transit data for this corridor yet.');
  } else {
    lines.push(
      `Est. ${trip.totalMinutes} min · ${formatFareRange(trip.fareMin, trip.fareMax)} · ${trip.vehicleCount} vehicle${trip.vehicleCount === 1 ? '' : 's'}`
    );
    lines.push('');
    let idx = 1;
    for (const s of trip.steps) {
      if (s.kind === 'walk') {
        lines.push(`${idx}. Walk ${s.distanceMeters}m to ${s.toName} (${s.minutes} min)`);
      } else {
        lines.push(
          `${idx}. ${vehicleLabel(s.leg.vehicle)} from ${s.fromPoint.name} → ${s.toPoint.name} · Listen for "${s.leg.conductorCall}" · ${formatFareRange(s.leg.fareMin, s.leg.fareMax)}`
        );
      }
      idx++;
    }
  }
  return lines.join('\n');
}

export function buildWhatsAppShareUrl(
  trip: TripResult,
  activeDrive?: { label: string; durationMinutes: number; distanceKm: number; trafficLabel: string } | null
): string {
  return `https://wa.me/?text=${encodeURIComponent(buildTripShareText(trip, activeDrive))}`;
}

export function addMinutesToNow(minutes: number): { startLabel: string; endLabel: string } {
  const now = new Date();
  const end = new Date(now.getTime() + minutes * 60000);
  const fmt = (d: Date) =>
    d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  return { startLabel: fmt(now), endLabel: fmt(end) };
}
