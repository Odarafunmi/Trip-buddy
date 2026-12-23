import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isAdminUser,
  requireAdmin,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  createFieldTrip,
  deleteFieldTrip,
  listFieldTrips,
  updateFieldTripStatus,
  type CheckpointInput,
} from './src/db/fieldData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type LiveTrackStatus =
  | 'waiting_gps'
  | 'on_the_way'
  | 'stationary'
  | 'off_route'
  | 'arrived'
  | 'stopped'
  | 'expired';

interface LatLng {
  lat: number;
  lng: number;
}

interface LivePosition {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number | null;
  speedMps?: number | null;
  timestamp: number;
}

interface PublicTrackSession {
  shareId: string;
  travelerName: string;
  originName: string;
  destinationName: string;
  destinationCoords: LatLng;
  mode: 'transit' | 'drive';
  summaryText: string;
  routePath: LatLng[];
  position: LivePosition | null;
  trail: LatLng[];
  status: LiveTrackStatus;
  distanceRemainingMeters: number | null;
  etaMinutes: number | null;
  active: boolean;
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null;
  viewerCount: number;
}

interface StoredTrackSession extends PublicTrackSession {
  ownerToken: string;
  clients: Set<Response>;
}

const MAX_SESSIONS = 500;
const MAX_TRAIL_POINTS = 150;
const MAX_ROUTE_POINTS = 200;
const DEFAULT_EXPIRY_MS = 60 * 60 * 1000; // 1 hour
const MAX_EXPIRY_MS = 6 * 60 * 60 * 1000; // 6 hours
const CLEANUP_INTERVAL_MS = 60 * 1000;

const sessions = new Map<string, StoredTrackSession>();

function isValidCoord(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function cleanString(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function sanitizePath(input: unknown, maxPoints: number): LatLng[] {
  if (!Array.isArray(input)) return [];
  const valid: LatLng[] = [];
  for (const item of input) {
    if (
      item &&
      typeof item === 'object' &&
      isValidCoord((item as LatLng).lat, (item as LatLng).lng)
    ) {
      valid.push({
        lat: Number((item as LatLng).lat.toFixed(6)),
        lng: Number((item as LatLng).lng.toFixed(6)),
      });
    }
  }
  if (valid.length <= maxPoints) return valid;
  // Downsample evenly while keeping first and last point
  const sampled: LatLng[] = [];
  const step = (valid.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    sampled.push(valid[Math.round(i * step)]);
  }
  return sampled;
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h =
    s1 * s1 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function toPublicSession(s: StoredTrackSession): PublicTrackSession {
  const now = Date.now();
  const isExpired = s.expiresAt !== null && now >= s.expiresAt;
  return {
    shareId: s.shareId,
    travelerName: s.travelerName,
    originName: s.originName,
    destinationName: s.destinationName,
    destinationCoords: s.destinationCoords,
    mode: s.mode,
    summaryText: s.summaryText,
    routePath: s.routePath,
    position: s.position,
    trail: s.trail,
    status: isExpired && s.active ? 'expired' : s.status,
    distanceRemainingMeters: s.distanceRemainingMeters,
    etaMinutes: s.etaMinutes,
    active: s.active && !isExpired,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    expiresAt: s.expiresAt,
    viewerCount: s.clients.size,
  };
}

function tokensMatch(expected: string, provided: string | undefined): boolean {
  if (!provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim();
}

function broadcast(session: StoredTrackSession, eventName = 'update'): void {
  const payload = JSON.stringify(toPublicSession(session));
  const chunk = `event: ${eventName}\ndata: ${payload}\n\n`;
  for (const res of session.clients) {
    try {
      res.write(chunk);
    } catch {
      session.clients.delete(res);
    }
  }
}

function pruneSessions(): void {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    const expired = session.expiresAt !== null && now >= session.expiresAt;
    if (expired && session.active) {
      session.active = false;
      session.status = 'expired';
      session.updatedAt = now;
      broadcast(session, 'expired');
    }
    // Keep stopped/expired sessions around briefly (30 min) so viewers see the ended state
    if (!session.active && now - session.updatedAt > 30 * 60 * 1000) {
      for (const client of session.clients) {
        try {
          client.end();
        } catch {
          // Ignore closed streams
        }
      }
      session.clients.clear();
      sessions.delete(id);
    }
  }
}

setInterval(pruneSessions, CLEANUP_INTERVAL_MS).unref();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '128kb' }));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, activeSessions: sessions.size });
});

// Create a live tracking room
app.post('/api/track', (req: Request, res: Response) => {
  pruneSessions();
  if (sessions.size >= MAX_SESSIONS) {
    // Evict oldest inactive session first, or reject
    let evicted = false;
    for (const [id, s] of sessions.entries()) {
      if (!s.active) {
        sessions.delete(id);
        evicted = true;
        break;
      }
    }
    if (!evicted) {
      res.status(503).json({ error: 'Live tracking is busy right now. Please try again shortly.' });
      return;
    }
  }

  const body = req.body ?? {};
  const dest = body.destinationCoords;
  if (!dest || !isValidCoord(dest.lat, dest.lng)) {
    res.status(400).json({ error: 'A valid destination coordinate is required.' });
    return;
  }

  const shareId = crypto.randomBytes(6).toString('base64url');
  const ownerToken = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();

  let expiresAt: number | null = now + DEFAULT_EXPIRY_MS;
  if (body.durationMinutes === 0 || body.durationMinutes === null) {
    // Cap "Until I stop" at 6 hours server-side for safety & memory hygiene
    expiresAt = now + MAX_EXPIRY_MS;
  } else if (typeof body.durationMinutes === 'number' && Number.isFinite(body.durationMinutes)) {
    const clampedMs = Math.min(Math.max(body.durationMinutes, 5), 360) * 60 * 1000;
    expiresAt = now + clampedMs;
  }

  let initialPosition: LivePosition | null = null;
  const initialTrail: LatLng[] = [];
  if (
    body.initialPosition &&
    isValidCoord(body.initialPosition.lat, body.initialPosition.lng)
  ) {
    initialPosition = {
      lat: Number(body.initialPosition.lat.toFixed(6)),
      lng: Number(body.initialPosition.lng.toFixed(6)),
      accuracy:
        typeof body.initialPosition.accuracy === 'number' &&
        Number.isFinite(body.initialPosition.accuracy)
          ? Math.round(Math.max(0, Math.min(5000, body.initialPosition.accuracy)))
          : undefined,
      heading:
        typeof body.initialPosition.heading === 'number' &&
        Number.isFinite(body.initialPosition.heading)
          ? Math.round(((body.initialPosition.heading % 360) + 360) % 360)
          : null,
      speedMps:
        typeof body.initialPosition.speedMps === 'number' &&
        Number.isFinite(body.initialPosition.speedMps)
          ? Number(Math.max(0, Math.min(80, body.initialPosition.speedMps)).toFixed(2))
          : null,
      timestamp: now,
    };
    initialTrail.push({ lat: initialPosition.lat, lng: initialPosition.lng });
  }

  const allowedStatuses: LiveTrackStatus[] = [
    'waiting_gps',
    'on_the_way',
    'stationary',
    'off_route',
    'arrived',
  ];
  const initialStatus: LiveTrackStatus = allowedStatuses.includes(body.status)
    ? body.status
    : initialPosition
    ? 'on_the_way'
    : 'waiting_gps';

  const session: StoredTrackSession = {
    shareId,
    ownerToken,
    travelerName: cleanString(body.travelerName, 'Trip Buddy user', 40),
    originName: cleanString(body.originName, 'Starting point', 80),
    destinationName: cleanString(body.destinationName, 'Destination', 80),
    destinationCoords: {
      lat: Number(dest.lat.toFixed(6)),
      lng: Number(dest.lng.toFixed(6)),
    },
    mode: body.mode === 'drive' ? 'drive' : 'transit',
    summaryText: cleanString(body.summaryText, 'Lagos trip', 80),
    routePath: sanitizePath(body.routePath, MAX_ROUTE_POINTS),
    position: initialPosition,
    trail: initialTrail,
    status: initialStatus,
    distanceRemainingMeters:
      typeof body.distanceRemainingMeters === 'number' &&
      Number.isFinite(body.distanceRemainingMeters)
        ? Math.max(0, Math.round(body.distanceRemainingMeters))
        : null,
    etaMinutes:
      typeof body.etaMinutes === 'number' && Number.isFinite(body.etaMinutes)
        ? Math.max(0, Math.round(body.etaMinutes))
        : null,
    active: true,
    createdAt: now,
    updatedAt: now,
    expiresAt,
    viewerCount: 0,
    clients: new Set<Response>(),
  };

  sessions.set(shareId, session);
  res.status(201).json({
    shareId,
    ownerToken,
    session: toPublicSession(session),
  });
});

// Get sanitized live tracking session snapshot
app.get('/api/track/:id', (req: Request, res: Response) => {
  const session = sessions.get(String(req.params.id));
  if (!session) {
    res.status(404).json({ error: 'This live tracking link was not found or has expired.' });
    return;
  }
  const pub = toPublicSession(session);
  res.json(pub);
});

// Real-time Server-Sent Events stream for viewers
app.get('/api/track/:id/stream', (req: Request, res: Response) => {
  const session = sessions.get(String(req.params.id));
  if (!session) {
    res.status(404).json({ error: 'This live tracking link was not found or has expired.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  session.clients.add(res);
  // Send immediate snapshot and notify updated viewer count
  res.write(`event: update\ndata: ${JSON.stringify(toPublicSession(session))}\n\n`);
  broadcast(session, 'update');

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
      session.clients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    session.clients.delete(res);
    if (session.active) {
      broadcast(session, 'update');
    }
  });
});

// Push live GPS position update (requires ownerToken)
app.post('/api/track/:id/update', (req: Request, res: Response) => {
  const session = sessions.get(String(req.params.id));
  if (!session) {
    res.status(404).json({ error: 'Tracking session not found.' });
    return;
  }
  if (!tokensMatch(session.ownerToken, getBearerToken(req))) {
    res.status(401).json({ error: 'Unauthorized update.' });
    return;
  }

  const now = Date.now();
  if (!session.active || (session.expiresAt !== null && now >= session.expiresAt)) {
    session.active = false;
    session.status = session.status === 'stopped' ? 'stopped' : 'expired';
    res.status(410).json({ error: 'Tracking session has ended.', session: toPublicSession(session) });
    return;
  }

  const body = req.body ?? {};
  if (body.position && isValidCoord(body.position.lat, body.position.lng)) {
    const nextPos: LivePosition = {
      lat: Number(body.position.lat.toFixed(6)),
      lng: Number(body.position.lng.toFixed(6)),
      accuracy:
        typeof body.position.accuracy === 'number' && Number.isFinite(body.position.accuracy)
          ? Math.round(Math.max(0, Math.min(5000, body.position.accuracy)))
          : undefined,
      heading:
        typeof body.position.heading === 'number' && Number.isFinite(body.position.heading)
          ? Math.round(((body.position.heading % 360) + 360) % 360)
          : null,
      speedMps:
        typeof body.position.speedMps === 'number' && Number.isFinite(body.position.speedMps)
          ? Number(Math.max(0, Math.min(80, body.position.speedMps)).toFixed(2))
          : null,
      timestamp: now,
    };
    session.position = nextPos;

    const lastPt = session.trail[session.trail.length - 1];
    if (!lastPt || haversineMeters(lastPt, nextPos) >= 6) {
      session.trail.push({ lat: nextPos.lat, lng: nextPos.lng });
      if (session.trail.length > MAX_TRAIL_POINTS) {
        session.trail.splice(0, session.trail.length - MAX_TRAIL_POINTS);
      }
    }
  }

  const allowedStatuses: LiveTrackStatus[] = [
    'waiting_gps',
    'on_the_way',
    'stationary',
    'off_route',
    'arrived',
  ];
  if (allowedStatuses.includes(body.status)) {
    session.status = body.status;
  }

  if (
    typeof body.distanceRemainingMeters === 'number' &&
    Number.isFinite(body.distanceRemainingMeters)
  ) {
    session.distanceRemainingMeters = Math.max(0, Math.round(body.distanceRemainingMeters));
  }

  if (typeof body.etaMinutes === 'number' && Number.isFinite(body.etaMinutes)) {
    session.etaMinutes = Math.max(0, Math.round(body.etaMinutes));
  }

  if (Array.isArray(body.routePath) && body.routePath.length >= 2) {
    session.routePath = sanitizePath(body.routePath, MAX_ROUTE_POINTS);
  }

  session.updatedAt = now;
  const pub = toPublicSession(session);
  broadcast(session, 'update');
  res.json(pub);
});

// Stop live sharing immediately (requires ownerToken)
app.post('/api/track/:id/stop', (req: Request, res: Response) => {
  const session = sessions.get(String(req.params.id));
  if (!session) {
    res.status(404).json({ error: 'Tracking session not found.' });
    return;
  }
  if (!tokensMatch(session.ownerToken, getBearerToken(req))) {
    res.status(401).json({ error: 'Unauthorized stop request.' });
    return;
  }

  session.active = false;
  session.status = req.body?.arrived ? 'arrived' : 'stopped';
  session.updatedAt = Date.now();
  const pub = toPublicSession(session);
  broadcast(session, 'stopped');
  res.json(pub);
});

// ---------------- FIELD DATA / TESTER SUBMISSIONS (PostgreSQL / Cloud SQL) ----------------

const ALLOWED_FIELD_VEHICLES = new Set([
  'danfo',
  'korope',
  'brt',
  'keke',
  'walk',
  'train',
  'ferry',
  'other',
]);

const ALLOWED_TRIP_STATUSES = new Set(['submitted', 'reviewed', 'approved']);

app.get('/api/field-trips', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const scope = req.query.scope === 'mine' ? 'mine' : 'all';
    const rows = await listFieldTrips({
      uid: req.user!.uid,
      all: scope === 'all',
      limit: 120,
    });
    res.json({ trips: rows });
  } catch (error) {
    console.error('Failed to list field trips:', error);
    const message = error instanceof Error ? error.message : 'Failed to load submissions.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/field-trips', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = req.body ?? {};
    const originName = cleanString(body.originName, '', 100);
    const destinationName = cleanString(body.destinationName, '', 100);
    const testerName = cleanString(
      body.testerName,
      cleanString(req.user!.name, 'Field tester', 60),
      60
    );
    const tripDateRaw = cleanString(body.tripDate, new Date().toISOString().slice(0, 10), 10);
    const tripDate = /^\d{4}-\d{2}-\d{2}$/.test(tripDateRaw)
      ? tripDateRaw
      : new Date().toISOString().slice(0, 10);
    const notes = cleanString(body.notes, '', 500);

    if (!originName || !destinationName) {
      res.status(400).json({ error: 'Please enter where you started and where you are going.' });
      return;
    }

    if (!Array.isArray(body.checkpoints) || body.checkpoints.length === 0) {
      res.status(400).json({ error: 'Please add at least one checkpoint/stop.' });
      return;
    }

    if (body.checkpoints.length > 20) {
      res.status(400).json({ error: 'Maximum of 20 checkpoints per journey.' });
      return;
    }

    const checkpoints: CheckpointInput[] = [];
    for (let i = 0; i < body.checkpoints.length; i++) {
      const raw = body.checkpoints[i] ?? {};
      const boardedAt = cleanString(raw.boardedAt, '', 100);
      const droppedAt = cleanString(raw.droppedAt, '', 100);
      const boardingDescription = cleanString(raw.boardingDescription, '', 400);
      const rawVehicle = cleanString(raw.vehicleType, 'danfo', 20).toLowerCase();
      const vehicleType = ALLOWED_FIELD_VEHICLES.has(rawVehicle) ? rawVehicle : 'other';
      const conductorCall = cleanString(raw.conductorCall, '', 120);
      const timeRaw = cleanString(raw.boardedTime, '12:00', 8);
      const boardedTime = /^\d{2}:\d{2}$/.test(timeRaw) ? timeRaw : '12:00';
      const farePaidNgn =
        typeof raw.farePaidNgn === 'number' && Number.isFinite(raw.farePaidNgn)
          ? Math.max(0, Math.min(500000, Math.round(raw.farePaidNgn)))
          : Math.max(0, Math.min(500000, Math.round(Number(raw.farePaidNgn) || 0)));
      const cpNotes = cleanString(raw.notes, '', 300);

      if (!boardedAt || !droppedAt || !boardingDescription) {
        res.status(400).json({
          error: `Stop ${i + 1} needs where you boarded, where you dropped, and a boarding description.`,
        });
        return;
      }

      const lat =
        typeof raw.lat === 'number' && isValidCoord(raw.lat, raw.lng) ? Number(raw.lat.toFixed(6)) : null;
      const lng =
        typeof raw.lng === 'number' && isValidCoord(raw.lat, raw.lng) ? Number(raw.lng.toFixed(6)) : null;

      checkpoints.push({
        boardedAt,
        droppedAt,
        boardingDescription,
        vehicleType,
        conductorCall,
        boardedTime,
        farePaidNgn,
        notes: cpNotes,
        lat,
        lng,
      });
    }

    const created = await createFieldTrip(
      req.user!.uid,
      req.user!.email || '',
      typeof req.user!.name === 'string' ? req.user!.name : null,
      {
        testerName,
        originName,
        destinationName,
        tripDate,
        notes,
        checkpoints,
      }
    );

    res.status(201).json({ trip: created });
  } catch (error) {
    console.error('Failed to create field trip:', error);
    const message = error instanceof Error ? error.message : 'Failed to save submission.';
    res.status(500).json({ error: message });
  }
});

app.get('/api/admin/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({
    isAdmin: isAdminUser(req.user),
    email: req.user?.email || '',
  });
});

app.patch(
  '/api/field-trips/:id/status',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    try {
      const tripId = Number(req.params.id);
      if (!Number.isInteger(tripId) || tripId <= 0) {
        res.status(400).json({ error: 'Invalid trip ID.' });
        return;
      }
      const status = String(req.body?.status || '');
      if (!ALLOWED_TRIP_STATUSES.has(status)) {
        res.status(400).json({ error: 'Invalid status value.' });
        return;
      }
      const updated = await updateFieldTripStatus(
        tripId,
        status as 'submitted' | 'reviewed' | 'approved'
      );
      if (!updated) {
        res.status(404).json({ error: 'Submission not found.' });
        return;
      }
      res.json({ trip: updated });
    } catch (error) {
      console.error('Failed to update field trip status:', error);
      const message = error instanceof Error ? error.message : 'Failed to update status.';
      res.status(500).json({ error: message });
    }
  }
);

app.delete('/api/field-trips/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tripId = Number(req.params.id);
    if (!Number.isInteger(tripId) || tripId <= 0) {
      res.status(400).json({ error: 'Invalid trip ID.' });
      return;
    }
    const result = await deleteFieldTrip(tripId, req.user!.uid, isAdminUser(req.user));
    if (!result.ok) {
      res.status(result.status).json({
        error:
          result.status === 403
            ? 'You can only delete your own submissions.'
            : 'Submission not found.',
      });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete field trip:', error);
    const message = error instanceof Error ? error.message : 'Failed to delete submission.';
    res.status(500).json({ error: message });
  }
});

// Ensure unknown API routes and body-parse errors always return JSON (never HTML)
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use(
  (
    err: unknown,
    req: Request,
    res: Response,
    next: express.NextFunction
  ) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    console.error('Unhandled API error:', err);
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error:
        status === 413
          ? 'Your submission is too large. Please shorten your notes or split the trip.'
          : status === 400
          ? 'Invalid request payload.'
          : 'Unexpected server error while processing your request.',
    });
  }
);

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    // Keep Vite CSS style injection working while preventing @vite/client from
    // opening HMR WebSockets that fail through the proxied preview environment.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheets = new Map();
export function updateStyle(id, content) {
  let style = sheets.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheets.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheets.get(id);
  if (style) {
    style.remove();
    sheets.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const hash = (url.match(/#.*$/) || [''])[0];
  const search = url.slice(pathname.length, url.length - hash.length);
  return pathname + (search ? search + '&' : '?') + queryToInject + hash;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req: Request, res: Response, next) => {
        if (req.method === 'GET' && !req.path.startsWith('/api/')) {
          res.sendFile(path.join(distDir, 'index.html'));
          return;
        }
        next();
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Trip Buddy server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Trip Buddy server:', err);
  process.exit(1);
});
