import type {
  ActiveLiveShare,
  LatLng,
  LivePosition,
  LiveTrackSession,
  LiveTrackStatus,
  RouteProgressStats,
  TravelMode,
} from '../types';
import { addMinutesToNow, haversineMeters } from './geo';

const ACTIVE_SHARE_KEY = 'travel_buddy_active_live_share_v1';
const TRAVELER_NAME_KEY = 'travel_buddy_traveler_name_v1';

export function getSavedTravelerName(): string {
  try {
    return localStorage.getItem(TRAVELER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function setSavedTravelerName(name: string): void {
  try {
    localStorage.setItem(TRAVELER_NAME_KEY, name.trim().slice(0, 40));
  } catch {
    // Ignore storage errors
  }
}

export function saveActiveLiveShare(share: ActiveLiveShare | null): void {
  try {
    if (!share) {
      sessionStorage.removeItem(ACTIVE_SHARE_KEY);
    } else {
      sessionStorage.setItem(ACTIVE_SHARE_KEY, JSON.stringify(share));
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadActiveLiveShare(): ActiveLiveShare | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_SHARE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveLiveShare;
    if (!parsed?.shareId || !parsed?.ownerToken || !parsed?.session) return null;
    if (parsed.session.expiresAt && Date.now() >= parsed.session.expiresAt) {
      sessionStorage.removeItem(ACTIVE_SHARE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function buildLiveShareUrl(shareId: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('track', shareId);
  return url.toString();
}

export function buildLiveWhatsAppUrl(session: LiveTrackSession, shareUrl: string): string {
  const etaPart =
    session.etaMinutes !== null && session.etaMinutes > 0
      ? ` ETA ~${session.etaMinutes} min (${addMinutesToNow(session.etaMinutes).endLabel}).`
      : '';
  const name = session.travelerName || 'I';
  const verb = name === 'I' ? 'am' : 'is';
  const text = `Trip Buddy Live Tracking: ${name} ${verb} on the way to ${session.destinationName}.${etaPart}\n\nFollow my live movement here:\n${shareUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// Compute shortest distance from a point to a line segment in approximate local meters
function distancePointToSegmentMeters(p: LatLng, a: LatLng, b: LatLng): number {
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  const px = p.lng * 111320 * cosLat;
  const py = p.lat * 110540;
  const ax = a.lng * 111320 * cosLat;
  const ay = a.lat * 110540;
  const bx = b.lng * 111320 * cosLat;
  const by = b.lat * 110540;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);

  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function computeRouteProgress(
  pos: LivePosition,
  routePath: LatLng[],
  destination: LatLng,
  mode: TravelMode
): RouteProgressStats {
  const current: LatLng = { lat: pos.lat, lng: pos.lng };
  const directDist = haversineMeters(current, destination);
  const speedMps =
    typeof pos.speedMps === 'number' && Number.isFinite(pos.speedMps) && pos.speedMps >= 0
      ? pos.speedMps
      : 0;
  const speedKmh = Math.round(speedMps * 3.6);

  // Measure distance from current GPS point to planned route path
  let minRouteDist = directDist;
  let nearestIdx = 0;
  if (routePath.length >= 2) {
    minRouteDist = Infinity;
    for (let i = 0; i < routePath.length - 1; i++) {
      const d = distancePointToSegmentMeters(current, routePath[i], routePath[i + 1]);
      if (d < minRouteDist) {
        minRouteDist = d;
        nearestIdx = i;
      }
    }
  }

  // Remaining distance along the planned route polyline (or straight-line fallback)
  let remaining = directDist;
  if (routePath.length >= 2 && minRouteDist < 400) {
    remaining = haversineMeters(current, routePath[nearestIdx + 1]);
    for (let i = nearestIdx + 1; i < routePath.length - 1; i++) {
      remaining += haversineMeters(routePath[i], routePath[i + 1]);
    }
  } else {
    // Factor typical Lagos road winding when off the planned polyline
    remaining = Math.round(directDist * 1.25);
  }

  const isArrived = directDist <= 85;
  const isOffRoute = !isArrived && routePath.length >= 2 && minRouteDist > 350;

  // Practical Lagos ETA speed fallback if GPS reports stationary/no speed
  const defaultSpeedMps = mode === 'drive' ? 6.5 : 5.0; // ~23 km/h car, ~18 km/h bus in Lagos
  const effectiveSpeedMps = speedMps >= 2.2 ? Math.min(speedMps, 22) : defaultSpeedMps;
  const etaMinutes = isArrived ? 0 : Math.max(1, Math.round(remaining / effectiveSpeedMps / 60));

  let status: RouteProgressStats['status'] = 'on_the_way';
  if (isArrived) {
    status = 'arrived';
  } else if (isOffRoute) {
    status = 'off_route';
  } else if (pos.speedMps !== null && pos.speedMps !== undefined && pos.speedMps < 0.8) {
    status = 'stationary';
  }

  return {
    distanceRemainingMeters: Math.round(remaining),
    distanceToRouteMeters: Math.round(minRouteDist),
    etaMinutes,
    speedKmh,
    isOffRoute,
    isArrived,
    status,
  };
}

export function formatDistanceShort(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (diffSec < 6) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr}h ago`;
}

export function formatRemainingDuration(expiresAt: number | null): string {
  if (!expiresAt) return 'Until stopped';
  const diffMin = Math.ceil((expiresAt - Date.now()) / 60000);
  if (diffMin <= 0) return 'Expired';
  if (diffMin < 60) return `${diffMin} min left`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`;
}

export function liveStatusMeta(status: LiveTrackStatus): {
  label: string;
  tone: 'green' | 'amber' | 'gray';
} {
  switch (status) {
    case 'on_the_way':
      return { label: 'On the way', tone: 'green' };
    case 'arrived':
      return { label: 'Arrived', tone: 'green' };
    case 'stationary':
      return { label: 'Paused / In traffic', tone: 'amber' };
    case 'off_route':
      return { label: 'Off route', tone: 'amber' };
    case 'waiting_gps':
      return { label: 'Waiting for GPS', tone: 'gray' };
    case 'stopped':
      return { label: 'Stopped sharing', tone: 'gray' };
    case 'expired':
      return { label: 'Link expired', tone: 'gray' };
  }
}

export async function createLiveTrackSession(payload: {
  travelerName: string;
  originName: string;
  destinationName: string;
  destinationCoords: LatLng;
  mode: TravelMode;
  summaryText: string;
  routePath: LatLng[];
  durationMinutes: number;
  initialPosition?: LivePosition | null;
  status?: LiveTrackStatus;
  distanceRemainingMeters?: number | null;
  etaMinutes?: number | null;
}): Promise<ActiveLiveShare> {
  const res = await fetch('/api/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const contentType = res.headers.get('content-type') || '';
  const data = (contentType.includes('application/json') ? await res.json().catch(() => ({})) : {}) as {
    error?: string;
    shareId?: string;
    ownerToken?: string;
    session?: LiveTrackSession;
  };
  if (!res.ok) {
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        'Live share links require the full-stack server. On-device GPS guidance still works here.'
      );
    }
    throw new Error(data.error || 'Could not start live sharing.');
  }
  if (!data.shareId || !data.ownerToken || !data.session) {
    throw new Error('Live sharing returned an unexpected response.');
  }
  const share: ActiveLiveShare = {
    shareId: data.shareId,
    ownerToken: data.ownerToken,
    shareUrl: buildLiveShareUrl(data.shareId),
    session: data.session,
  };
  saveActiveLiveShare(share);
  return share;
}

export async function pushLiveTrackUpdate(
  shareId: string,
  ownerToken: string,
  payload: {
    position?: LivePosition;
    status?: LiveTrackStatus;
    distanceRemainingMeters?: number | null;
    etaMinutes?: number | null;
    routePath?: LatLng[];
  }
): Promise<LiveTrackSession | null> {
  const res = await fetch(`/api/track/${encodeURIComponent(shareId)}/update`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (res.status === 404 || res.status === 410 || res.status === 401) {
    return null;
  }
  if (!res.ok) {
    throw new Error('Failed to sync live position.');
  }
  return (await res.json()) as LiveTrackSession;
}

export async function stopLiveTrackSession(
  shareId: string,
  ownerToken: string,
  arrived = false
): Promise<void> {
  try {
    await fetch(`/api/track/${encodeURIComponent(shareId)}/stop`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ arrived }),
    });
  } catch {
    // Best-effort stop on network drop
  } finally {
    saveActiveLiveShare(null);
  }
}

export async function fetchLiveTrackSession(shareId: string): Promise<LiveTrackSession | null> {
  const res = await fetch(`/api/track/${encodeURIComponent(shareId)}`);
  if (res.status === 404) return null;
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !contentType.includes('application/json')) {
    throw new Error('Could not load live tracking link.');
  }
  return (await res.json()) as LiveTrackSession;
}

export function subscribeLiveTrackSession(
  shareId: string,
  callbacks: {
    onUpdate: (session: LiveTrackSession) => void;
    onEnded?: (session: LiveTrackSession) => void;
    onNotFound?: () => void;
    onConnectionChange?: (connected: boolean) => void;
  }
): () => void {
  let closed = false;
  let source: EventSource | null = null;
  let pollTimer: number | null = null;

  const stopPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPollingFallback = () => {
    if (closed || pollTimer !== null) return;
    pollTimer = window.setInterval(async () => {
      if (closed) return;
      try {
        const s = await fetchLiveTrackSession(shareId);
        if (closed) return;
        if (!s) {
          callbacks.onNotFound?.();
          stopPolling();
          return;
        }
        callbacks.onUpdate(s);
        if (!s.active) {
          callbacks.onEnded?.(s);
          stopPolling();
        }
      } catch {
        callbacks.onConnectionChange?.(false);
      }
    }, 4000);
  };

  // Immediate snapshot fetch so 404s render instantly instead of waiting on SSE retry
  fetchLiveTrackSession(shareId)
    .then((initial) => {
      if (closed) return;
      if (!initial) {
        callbacks.onNotFound?.();
        return;
      }
      callbacks.onUpdate(initial);
      if (!initial.active) {
        callbacks.onEnded?.(initial);
        return;
      }

      if (typeof EventSource !== 'undefined') {
        source = new EventSource(`/api/track/${encodeURIComponent(shareId)}/stream`);
        source.onopen = () => {
          callbacks.onConnectionChange?.(true);
          stopPolling();
        };
        source.addEventListener('update', (evt) => {
          try {
            const parsed = JSON.parse((evt as MessageEvent).data) as LiveTrackSession;
            callbacks.onUpdate(parsed);
            if (!parsed.active) {
              callbacks.onEnded?.(parsed);
              source?.close();
              stopPolling();
            }
          } catch {
            // Ignore malformed event
          }
        });
        source.addEventListener('stopped', (evt) => {
          try {
            const parsed = JSON.parse((evt as MessageEvent).data) as LiveTrackSession;
            callbacks.onUpdate(parsed);
            callbacks.onEnded?.(parsed);
          } catch {
            // Ignore malformed event
          }
          source?.close();
          stopPolling();
        });
        source.addEventListener('expired', (evt) => {
          try {
            const parsed = JSON.parse((evt as MessageEvent).data) as LiveTrackSession;
            callbacks.onUpdate(parsed);
            callbacks.onEnded?.(parsed);
          } catch {
            // Ignore malformed event
          }
          source?.close();
          stopPolling();
        });
        source.onerror = () => {
          if (closed) return;
          callbacks.onConnectionChange?.(false);
          startPollingFallback();
        };
      } else {
        startPollingFallback();
      }
    })
    .catch(() => {
      if (!closed) {
        callbacks.onConnectionChange?.(false);
        startPollingFallback();
      }
    });

  return () => {
    closed = true;
    stopPolling();
    source?.close();
    source = null;
  };
}
