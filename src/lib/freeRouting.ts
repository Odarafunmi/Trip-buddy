import type { DriveStep, DrivingOption, LatLng, PlaceOption } from '../types';
import { isInsideLagos } from './geo';

const drivingCache: Record<string, DrivingOption[]> = {};
const walkingCache: Record<string, LatLng[]> = {};
const searchCache: Record<string, PlaceOption[]> = {};

interface OsrmManeuver {
  type?: string;
  modifier?: string;
}

interface OsrmStep {
  name?: string;
  distance: number;
  duration: number;
  maneuver?: OsrmManeuver;
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: {
    coordinates: [number, number][]; // [lng, lat]
  };
  legs?: Array<{
    summary?: string;
    steps?: OsrmStep[];
  }>;
}

interface OsrmResponse {
  code?: string;
  routes?: OsrmRoute[];
}

function formatManeuverInstruction(step: OsrmStep): string {
  const type = step.maneuver?.type || 'continue';
  const mod = step.maneuver?.modifier ? step.maneuver.modifier.replace(/_/g, ' ') : '';
  const name = step.name?.trim();
  const roadPart = name ? ` onto ${name}` : '';

  if (type === 'depart') {
    return name ? `Head ${mod || 'out'} on ${name}` : 'Start your drive';
  }
  if (type === 'arrive') {
    return name ? `Arrive at ${name}` : 'Arrive at your destination';
  }
  if (type === 'roundabout' || type === 'rotary') {
    return name ? `Take roundabout toward ${name}` : 'Take the roundabout exit';
  }
  if (type === 'turn') {
    return `Turn ${mod || 'ahead'}${roadPart}`;
  }
  if (type === 'fork' || type === 'merge' || type === 'on ramp' || type === 'off ramp') {
    return `Keep ${mod || 'straight'}${roadPart}`;
  }
  if (type === 'new name' || type === 'continue') {
    return name ? `Continue onto ${name}` : 'Continue straight';
  }
  return name ? `Proceed ${mod || 'ahead'}${roadPart}` : `Continue ${mod || 'ahead'}`.trim();
}

function estimateLagosTrafficFactor(): { factor: number; label: 'Light' | 'Moderate' | 'Heavy' } {
  // Lagos WAT (UTC+1) traffic heuristic on top of free-flow OSRM duration
  const nowUtcHour = new Date().getUTCHours();
  const watHour = (nowUtcHour + 1) % 24;
  if ((watHour >= 7 && watHour <= 10) || (watHour >= 16 && watHour <= 20)) {
    return { factor: 1.55, label: 'Heavy' };
  }
  if (watHour >= 11 && watHour <= 15) {
    return { factor: 1.28, label: 'Moderate' };
  }
  return { factor: 1.12, label: 'Light' };
}

async function fetchWithTimeout(
  url: string,
  signal?: AbortSignal,
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Fetches real street-level driving routes (primary + alternative + turn-by-turn steps)
 * from the public OSRM server. Zero API key or billing required.
 */
export async function fetchOsrmDrivingRoutes(
  origin: LatLng,
  destination: LatLng,
  signal?: AbortSignal
): Promise<DrivingOption[] | null> {
  const key = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;
  if (
    Math.abs(origin.lat - destination.lat) < 0.0005 &&
    Math.abs(origin.lng - destination.lng) < 0.0005
  ) {
    return null;
  }
  if (drivingCache[key]) return drivingCache[key];

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson&alternatives=true&steps=true`;
    const res = await fetchWithTimeout(url, signal, 8000);
    if (!res.ok) return null;
    const data = (await res.json()) as OsrmResponse;
    if (data.code !== 'Ok' || !data.routes?.length) return null;

    const traffic = estimateLagosTrafficFactor();
    const options: DrivingOption[] = data.routes.slice(0, 2).map((route, idx) => {
      const path: LatLng[] = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
      const rawSteps = route.legs?.[0]?.steps ?? [];
      const steps: DriveStep[] = rawSteps
        .filter((s) => s.distance > 15 || s.maneuver?.type === 'arrive' || s.maneuver?.type === 'depart')
        .map((s) => ({
          instruction: formatManeuverInstruction(s),
          roadName: s.name?.trim() || '',
          distanceMeters: Math.round(s.distance),
          durationSeconds: Math.round(s.duration * traffic.factor),
        }));

      const majorRoads = Array.from(
        new Set(rawSteps.map((s) => s.name?.trim()).filter((n): n is string => Boolean(n && n.length > 2)))
      ).slice(0, 2);

      const via =
        route.legs?.[0]?.summary?.trim() ||
        majorRoads.join(' & ') ||
        (idx === 0 ? 'Main Lagos road network' : 'Alternative street route');

      const distKm = Number((route.distance / 1000).toFixed(1));
      const estMins = Math.max(4, Math.round((route.duration * traffic.factor) / 60));

      return {
        id: idx === 0 ? 'osrm-primary' : `osrm-alt-${idx}`,
        label: idx === 0 ? (via ? `Via ${via}` : 'Fastest road route') : `Alternative via ${via}`,
        isPrimary: idx === 0,
        distanceKm: distKm,
        durationMinutes: estMins,
        trafficLabel: idx === 0 ? traffic.label : traffic.label === 'Heavy' ? 'Moderate' : traffic.label,
        via,
        path,
        steps,
        source: 'osrm_live',
      };
    });

    drivingCache[key] = options;
    return options;
  } catch {
    return null;
  }
}

/**
 * Fetches real street-level walking path geometry using OSRM foot profile.
 */
export async function fetchOsrmWalkingPath(
  from: LatLng,
  to: LatLng,
  signal?: AbortSignal
): Promise<LatLng[] | null> {
  const key = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  if (walkingCache[key]) return walkingCache[key];

  try {
    const url = `https://router.project-osrm.org/route/v1/foot/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetchWithTimeout(url, signal, 7000);
    if (!res.ok) return null;
    const data = (await res.json()) as OsrmResponse;
    const coords = data.routes?.[0]?.geometry?.coordinates;
    if (!coords || coords.length < 2) return null;
    const path = coords.map(([lng, lat]) => ({ lat, lng }));
    walkingCache[key] = path;
    return path;
  } catch {
    return null;
  }
}

/**
 * Snaps a transit leg corridor polyline onto real Lagos road geometry using OSRM.
 * Falls back cleanly to straight waypoints if offline.
 */
export async function fetchOsrmRoadGeometry(
  waypoints: LatLng[],
  signal?: AbortSignal
): Promise<LatLng[] | null> {
  if (waypoints.length < 2) return null;
  const key = 'snap:' + waypoints.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');
  if (walkingCache[key]) return walkingCache[key];

  try {
    const coordStr = waypoints.map((p) => `${p.lng},${p.lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`;
    const res = await fetchWithTimeout(url, signal, 7000);
    if (!res.ok) return null;
    const data = (await res.json()) as OsrmResponse;
    const coords = data.routes?.[0]?.geometry?.coordinates;
    if (!coords || coords.length < 2) return null;
    const path = coords.map(([lng, lat]) => ({ lat, lng }));
    walkingCache[key] = path;
    return path;
  } catch {
    return null;
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
  };
}

/**
 * Free OpenStreetMap Photon place autocomplete biased toward Lagos.
 * Zero API key required. Automatically flags places outside Lagos!
 */
export async function searchFreeLagosPlaces(
  query: string,
  signal?: AbortSignal
): Promise<PlaceOption[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const cacheKey = q.toLowerCase();
  if (searchCache[cacheKey]) return searchCache[cacheKey];

  try {
    // Bias toward central Lagos while still allowing outside-Lagos results so our boundary guard works
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=6.55&lon=3.39&limit=6&lang=en`;
    const res = await fetchWithTimeout(url, signal, 6000);
    if (!res.ok) return [];
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const results: PlaceOption[] = [];
    const seen = new Set<string>();

    for (const f of data.features ?? []) {
      const coords = f.geometry?.coordinates;
      const p = f.properties;
      if (!coords || !p?.name) continue;
      const [lng, lat] = coords;
      const dedupe = `${p.name.toLowerCase()}|${lat.toFixed(2)}|${lng.toFixed(2)}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);

      const inside = isInsideLagos(lat, lng);
      const areaParts = [p.district, p.street, p.city || p.state, p.country].filter(Boolean);
      results.push({
        id: `osm-${p.osm_id || `${lat}-${lng}`}`,
        name: p.name,
        area: inside
          ? areaParts.slice(0, 2).join(', ') || 'Lagos'
          : `${areaParts.slice(0, 2).join(', ') || 'Outside Lagos'} — Outside Lagos`,
        lat,
        lng,
        insideLagos: inside,
        source: 'local',
      });
    }

    searchCache[cacheKey] = results;
    return results;
  } catch {
    return [];
  }
}

/**
 * Free reverse geocoding using OpenStreetMap Photon for "Use my location".
 */
export async function reverseGeocodeFree(lat: number, lng: number): Promise<string> {
  try {
    const url = `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1`;
    const res = await fetchWithTimeout(url, undefined, 6000);
    if (!res.ok) return 'Current location';
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const name = data.features?.[0]?.properties?.name;
    const district = data.features?.[0]?.properties?.district;
    if (name && district && name !== district) return `${name}, ${district}`;
    return name || district || 'Current location';
  } catch {
    return 'Current location';
  }
}
