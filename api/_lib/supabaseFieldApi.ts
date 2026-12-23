import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export interface VercelReq {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  on?: (event: string, listener: (chunk?: unknown) => void) => void;
}

export interface VercelRes {
  status: (code: number) => VercelRes;
  json: (payload: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

const ALLOWED_VEHICLES = new Set([
  'danfo',
  'korope',
  'brt',
  'keke',
  'walk',
  'train',
  'ferry',
  'other',
]);

export const ALLOWED_STATUSES = new Set(['submitted', 'reviewed', 'approved']);

function getAdminAuth() {
  const app = getApps().length
    ? getApp()
    : initializeApp({
        projectId: process.env['FIREBASE_PROJECT_ID'] || firebaseConfig.projectId,
      });
  return getAuth(app);
}

export function getQueryParam(req: VercelReq, name: string): string {
  const fromQuery = req.query?.[name];
  if (typeof fromQuery === 'string') return fromQuery;
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') return fromQuery[0];
  if (req.url) {
    try {
      const url = new URL(req.url, 'http://localhost');
      return url.searchParams.get(name) || '';
    } catch {
      return '';
    }
  }
  return '';
}

export async function readJsonBody(req: VercelReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    return req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
  }
  if (Buffer.isBuffer(req.body)) {
    const text = req.body.toString('utf8');
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }
  if (typeof req.on === 'function') {
    const text = await new Promise<string>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on!('data', (chunk) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk ?? ''));
        total += buf.length;
        if (total > 128 * 1024) {
          reject(new Error('PAYLOAD_TOO_LARGE'));
          return;
        }
        chunks.push(buf);
      });
      req.on!('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on!('error', (err) => reject(err));
    });
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }
  return {};
}

export async function requireFirebaseUser(
  req: VercelReq,
  res: VercelRes
): Promise<DecodedIdToken | null> {
  const rawAuth = req.headers.authorization || req.headers.Authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in with Google to continue.' });
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Please sign in with Google to continue.' });
    return null;
  }
  try {
    return await getAdminAuth().verifyIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return null;
  }
}

export function getSupabaseConfig(): { url: string; serviceKey: string } | null {
  const rawUrl = (process.env['SUPABASE_URL'] || process.env['VITE_SUPABASE_URL'] || '').trim();
  const serviceKey = (process.env['SUPABASE_SERVICE_ROLE_KEY'] || '').trim();
  if (!rawUrl || !serviceKey) return null;
  return { url: rawUrl.replace(/\/+$/, ''), serviceKey };
}

export function sendSupabaseNotConfigured(res: VercelRes): void {
  res.status(503).json({
    error:
      'Database is not connected yet on this deployment. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your Vercel project Environment Variables and run the Supabase SQL schema once.',
  });
}

export async function supabaseRequest<T>(
  cfg: { url: string; serviceKey: string },
  pathAndQuery: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('apikey', cfg.serviceKey);
  headers.set('Authorization', `Bearer ${cfg.serviceKey}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    console.error(`Supabase REST error ${response.status} on ${pathAndQuery}:`, text.slice(0, 400));
    throw new Error('Could not complete database request. Ensure the Supabase SQL tables are created.');
  }
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return undefined as T;
  return (await response.json()) as T;
}

export function cleanString(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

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

export interface NormalizedCheckpoint {
  boardedAt: string;
  droppedAt: string;
  boardingDescription: string;
  vehicleType: string;
  conductorCall: string;
  boardedTime: string;
  farePaidNgn: number;
  notes: string;
  lat: number | null;
  lng: number | null;
}

export interface NormalizedTrip {
  testerName: string;
  originName: string;
  destinationName: string;
  tripDate: string;
  notes: string;
  checkpoints: NormalizedCheckpoint[];
}

export function validateTripPayload(
  body: Record<string, unknown>,
  fallbackName?: string
): { ok: true; data: NormalizedTrip } | { ok: false; error: string } {
  const originName = cleanString(body.originName, '', 100);
  const destinationName = cleanString(body.destinationName, '', 100);
  const testerName = cleanString(
    body.testerName,
    cleanString(fallbackName, 'Field tester', 60),
    60
  );
  const today = new Date().toISOString().slice(0, 10);
  const tripDateRaw = cleanString(body.tripDate, today, 10);
  const tripDate = /^\d{4}-\d{2}-\d{2}$/.test(tripDateRaw) ? tripDateRaw : today;
  const notes = cleanString(body.notes, '', 500);

  if (!originName || !destinationName) {
    return { ok: false, error: 'Please enter where you started and where you are going.' };
  }
  if (!Array.isArray(body.checkpoints) || body.checkpoints.length === 0) {
    return { ok: false, error: 'Please add at least one checkpoint/stop.' };
  }
  if (body.checkpoints.length > 20) {
    return { ok: false, error: 'Maximum of 20 checkpoints per journey.' };
  }

  const checkpoints: NormalizedCheckpoint[] = [];
  for (let i = 0; i < body.checkpoints.length; i++) {
    const raw = (body.checkpoints[i] ?? {}) as Record<string, unknown>;
    const boardedAt = cleanString(raw.boardedAt, '', 100);
    const droppedAt = cleanString(raw.droppedAt, '', 100);
    const boardingDescription = cleanString(raw.boardingDescription, '', 400);
    const rawVehicle = cleanString(raw.vehicleType, 'danfo', 20).toLowerCase();
    const vehicleType = ALLOWED_VEHICLES.has(rawVehicle) ? rawVehicle : 'other';
    const conductorCall = cleanString(raw.conductorCall, '', 120);
    const timeRaw = cleanString(raw.boardedTime, '12:00', 8);
    const boardedTime = /^\d{2}:\d{2}$/.test(timeRaw) ? timeRaw : '12:00';
    const rawFare =
      typeof raw.farePaidNgn === 'number' && Number.isFinite(raw.farePaidNgn)
        ? raw.farePaidNgn
        : Number(raw.farePaidNgn) || 0;
    const farePaidNgn = Math.max(0, Math.min(500000, Math.round(rawFare)));
    const cpNotes = cleanString(raw.notes, '', 300);

    if (!boardedAt || !droppedAt || !boardingDescription) {
      return {
        ok: false,
        error: `Stop ${i + 1} needs where you boarded, where you dropped, and a boarding description.`,
      };
    }

    const lat =
      typeof raw.lat === 'number' && isValidCoord(raw.lat, raw.lng)
        ? Number(raw.lat.toFixed(6))
        : null;
    const lng =
      typeof raw.lng === 'number' && isValidCoord(raw.lat, raw.lng)
        ? Number(raw.lng.toFixed(6))
        : null;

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

  return {
    ok: true,
    data: {
      testerName,
      originName,
      destinationName,
      tripDate,
      notes,
      checkpoints,
    },
  };
}

export interface SupabaseTripRow {
  id: number;
  user_id: number;
  tester_name: string;
  origin_name: string;
  destination_name: string;
  trip_date: string;
  total_fare_ngn: number;
  notes: string;
  status: string;
  created_at: string;
  users?: { uid: string } | { uid: string }[] | null;
}

export interface SupabaseCheckpointRow {
  id: number;
  trip_id: number;
  stop_order: number;
  boarded_at: string;
  dropped_at: string;
  boarding_description: string;
  vehicle_type: string;
  conductor_call: string;
  boarded_time: string;
  fare_paid_ngn: number;
  notes: string;
  lat: number | null;
  lng: number | null;
}

export function mapCheckpoint(row: SupabaseCheckpointRow) {
  return {
    id: row.id,
    stopOrder: row.stop_order,
    boardedAt: row.boarded_at,
    droppedAt: row.dropped_at,
    boardingDescription: row.boarding_description,
    vehicleType: row.vehicle_type,
    conductorCall: row.conductor_call || '',
    boardedTime: row.boarded_time,
    farePaidNgn: row.fare_paid_ngn,
    notes: row.notes || '',
    lat: row.lat,
    lng: row.lng,
  };
}

export function extractAuthorUid(row: SupabaseTripRow): string {
  if (!row.users) return '';
  if (Array.isArray(row.users)) return row.users[0]?.uid || '';
  return row.users.uid || '';
}

export function mapTrip(row: SupabaseTripRow, checkpoints: SupabaseCheckpointRow[], authorUid?: string) {
  return {
    id: row.id,
    userId: row.user_id,
    authorUid: authorUid ?? extractAuthorUid(row),
    testerName: row.tester_name,
    originName: row.origin_name,
    destinationName: row.destination_name,
    tripDate: row.trip_date,
    totalFareNgn: row.total_fare_ngn,
    notes: row.notes || '',
    status: row.status,
    createdAt: row.created_at,
    checkpoints: checkpoints.map(mapCheckpoint),
  };
}
