import crypto from 'node:crypto';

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

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

const DEFAULT_ADMIN_EMAILS = ['odarafunmipeculiar@gmail.com'];

export function isAdminUser(user: VerifiedFirebaseUser | null | undefined): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  const rawList = process.env['ADMIN_EMAILS'];
  const allowlist = (rawList && rawList.trim() ? rawList.split(',') : DEFAULT_ADMIN_EMAILS)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(user.email.trim().toLowerCase());
}

const DEFAULT_FIREBASE_PROJECT_ID = 'flash-optics-7m2sj';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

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

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiryMs = 0;
let cachedCertsFetchedMs = 0;

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  return Buffer.from(pad ? normalized + '='.repeat(4 - pad) : normalized, 'base64');
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiryMs) {
    return cachedCerts;
  }
  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error(`Could not fetch Google auth certificates (HTTP ${response.status}).`);
  }
  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = certs;
  cachedCertsFetchedMs = now;
  cachedCertsExpiryMs = now + maxAgeSec * 1000;
  return certs;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported token header.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem && Date.now() - cachedCertsFetchedMs > 60_000) {
    certs = await fetchGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValid = verifier.verify(certPem, base64UrlDecode(signatureB64));
  if (!isValid) {
    throw new Error('Invalid token signature.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  const projectId = (
    process.env['FIREBASE_PROJECT_ID'] ||
    process.env['VITE_FIREBASE_PROJECT_ID'] ||
    DEFAULT_FIREBASE_PROJECT_ID
  ).trim();
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid token subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) {
    throw new Error('Token expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('Token issued in the future.');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 60) {
    throw new Error('Invalid auth_time.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null,
  };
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
): Promise<VerifiedFirebaseUser | null> {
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
    return await verifyFirebaseIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return null;
  }
}

function normalizeSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname === 'supabase.com' || parsed.hostname === 'app.supabase.com') {
      const match = parsed.pathname.match(/\/project\/([a-z0-9-]+)/i);
      if (match) {
        return `https://${match[1]}.supabase.co`;
      }
    }
    return parsed.origin;
  } catch {
    return trimmed;
  }
}

export function getSupabaseConfig(): { url: string; serviceKey: string } | null {
  const rawUrl = (process.env['SUPABASE_URL'] || process.env['VITE_SUPABASE_URL'] || '').trim();
  const serviceKey = (process.env['SUPABASE_SERVICE_ROLE_KEY'] || '').trim();
  if (!rawUrl || !serviceKey) return null;
  return { url: normalizeSupabaseUrl(rawUrl), serviceKey };
}

export function sendSupabaseNotConfigured(res: VercelRes): void {
  res.status(503).json({
    error:
      'Database is not connected yet on this deployment. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your Vercel project Environment Variables and run the Supabase SQL schema once.',
  });
}

function safeSupabaseMessage(text: string): { code: string; message: string } {
  try {
    const parsed = JSON.parse(text) as { code?: unknown; message?: unknown; error?: unknown };
    const code = typeof parsed.code === 'string' ? parsed.code.slice(0, 32) : '';
    const msgSource =
      typeof parsed.message === 'string'
        ? parsed.message
        : typeof parsed.error === 'string'
        ? parsed.error
        : '';
    return { code, message: msgSource.replace(/sb_secret_[^\s"']+/g, '[redacted]').slice(0, 160) };
  } catch {
    return {
      code: '',
      message: text.replace(/sb_secret_[^\s"']+/g, '[redacted]').replace(/\s+/g, ' ').trim().slice(0, 120),
    };
  }
}

export async function supabaseRequest<T>(
  cfg: { url: string; serviceKey: string },
  pathAndQuery: string,
  init: RequestInit = {}
): Promise<T> {
  if (!cfg.url.startsWith('https://') && !cfg.url.startsWith('http://')) {
    throw new Error('SUPABASE_URL must start with https:// (copy Project URL from Supabase Settings → Data API).');
  }

  const headers = new Headers(init.headers);
  headers.set('apikey', cfg.serviceKey);
  // Modern Supabase secret keys (sb_secret_*) are NOT JWTs and must only be sent in apikey header.
  if (!cfg.serviceKey.startsWith('sb_secret_')) {
    headers.set('Authorization', `Bearer ${cfg.serviceKey}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const fullUrl = `${cfg.url}/rest/v1/${pathAndQuery}`;
  const response = await fetch(fullUrl, {
    ...init,
    headers,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const tableName = pathAndQuery.split('?')[0];
    let host = cfg.url;
    try {
      host = new URL(cfg.url).hostname;
    } catch {
      // Keep raw string
    }
    const { code, message } = safeSupabaseMessage(text);
    console.error(`Supabase REST error ${response.status} on ${host}/${tableName}:`, code, message);

    if (code === '42501') {
      throw new Error(
        `Supabase permission error (42501) on "${tableName}": ${message || 'service_role lacks table/sequence permission or RLS policy.'}`
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Supabase rejected the API key (${response.status}${code ? ` ${code}` : ''}) on ${host}. Check SUPABASE_SERVICE_ROLE_KEY in Vercel (use the sb_secret_ or service_role key).`
      );
    }
    if (code === 'PGRST205' || message.includes('Could not find the table')) {
      throw new Error(
        `Table "${tableName}" not found in "${host}" (${code || 'PGRST205'}). Make sure Vercel SUPABASE_URL matches your Trip Buddy Supabase project and run NOTIFY pgrst, 'reload schema'; in SQL Editor.`
      );
    }
    if (response.status === 404) {
      throw new Error(
        `Supabase returned 404 for "${tableName}" on "${host}"${code ? ` (${code})` : ''}${message ? `: ${message}` : '. Double-check SUPABASE_URL in Vercel.'}`
      );
    }
    throw new Error(
      `Supabase error (${response.status}${code ? ` ${code}` : ''}): ${message || 'Please check your Supabase setup and try again.'}`
    );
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
