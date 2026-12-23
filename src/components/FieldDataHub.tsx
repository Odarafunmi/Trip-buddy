import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  LocateFixed,
  LogIn,
  LogOut,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase';
import { triggerDownload } from '../lib/gtfs';

export interface FieldCheckpointRecord {
  id?: number;
  stopOrder: number;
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

export interface FieldTripRecord {
  id: number;
  authorUid: string;
  testerName: string;
  originName: string;
  destinationName: string;
  tripDate: string;
  totalFareNgn: number;
  notes: string;
  status: 'submitted' | 'reviewed' | 'approved';
  createdAt: string;
  checkpoints: FieldCheckpointRecord[];
}

interface DraftCheckpoint {
  localId: string;
  boardedAt: string;
  droppedAt: string;
  boardingDescription: string;
  vehicleType: string;
  conductorCall: string;
  boardedTime: string;
  farePaid: string;
  notes: string;
  lat: number | null;
  lng: number | null;
}

interface FieldDraft {
  testerName: string;
  originName: string;
  destinationName: string;
  tripDate: string;
  notes: string;
  checkpoints: DraftCheckpoint[];
}

const DRAFT_STORAGE_KEY = 'trip_buddy_field_draft_v1';

const VEHICLE_OPTIONS: { id: string; label: string }[] = [
  { id: 'danfo', label: 'Danfo' },
  { id: 'korope', label: 'Korope' },
  { id: 'brt', label: 'BRT' },
  { id: 'keke', label: 'Keke' },
  { id: 'walk', label: 'Walk' },
  { id: 'train', label: 'Train' },
  { id: 'ferry', label: 'Ferry' },
  { id: 'other', label: 'Other' },
];

const SUPABASE_SCHEMA_SQL = `-- Trip Buddy Field Data Tables (PostgreSQL / Supabase compatible)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS field_trips (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  tester_name TEXT NOT NULL,
  origin_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  trip_date TEXT NOT NULL,
  total_fare_ngn INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS field_checkpoints (
  id SERIAL PRIMARY KEY,
  trip_id INTEGER NOT NULL REFERENCES field_trips(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL,
  boarded_at TEXT NOT NULL,
  dropped_at TEXT NOT NULL,
  boarding_description TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  conductor_call TEXT NOT NULL DEFAULT '',
  boarded_time TEXT NOT NULL,
  fare_paid_ngn INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep direct public browser access locked; server API uses service_role / sb_secret_ key
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_checkpoints ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.users, public.field_trips, public.field_checkpoints TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role;

DROP POLICY IF EXISTS "service_role_all_users" ON public.users;
DROP POLICY IF EXISTS "service_role_all_field_trips" ON public.field_trips;
DROP POLICY IF EXISTS "service_role_all_field_checkpoints" ON public.field_checkpoints;

CREATE POLICY "service_role_all_users"
  ON public.users FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_field_trips"
  ON public.field_trips FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_field_checkpoints"
  ON public.field_checkpoints FOR ALL TO service_role USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';`;

function currentTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyCheckpoint(boardedAt = ''): DraftCheckpoint {
  return {
    localId: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    boardedAt,
    droppedAt: '',
    boardingDescription: '',
    vehicleType: 'danfo',
    conductorCall: '',
    boardedTime: currentTimeHHMM(),
    farePaid: '',
    notes: '',
    lat: null,
    lng: null,
  };
}

function loadDraft(): FieldDraft {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FieldDraft;
      if (parsed && Array.isArray(parsed.checkpoints) && parsed.checkpoints.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return {
    testerName: '',
    originName: '',
    destinationName: '',
    tripDate: todayISO(),
    notes: '',
    checkpoints: [createEmptyCheckpoint()],
  };
}

function vehicleLabelSimple(id: string): string {
  return VEHICLE_OPTIONS.find((v) => v.id === id)?.label || id;
}

function csvCell(val: string | number | null | undefined): string {
  const raw = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function parseFare(raw: string): number {
  const cleaned = raw.replace(/[^\d.]/g, '');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.min(500000, Math.round(n)) : 0;
}

async function readApiJson<T extends { error?: string }>(
  res: Response,
  fallbackMessage: string
): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = (isJson ? await res.json().catch(() => ({})) : {}) as T;

  if (!res.ok) {
    if (typeof data.error === 'string' && data.error.trim()) {
      throw new Error(data.error);
    }
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        'The submission API is not available on this host. Deploy with the full-stack server (AI Studio Publish) or connect a backend/Supabase endpoint for static hosting like Vercel.'
      );
    }
    if (res.status === 401) {
      throw new Error('Your sign-in session expired. Please sign out and sign in with Google again.');
    }
    if (res.status >= 500) {
      throw new Error(`Server error (${res.status}). Please try again in a moment.`);
    }
    throw new Error(`${fallbackMessage} (HTTP ${res.status}).`);
  }

  if (!isJson) {
    throw new Error(
      'The submission API returned an unexpected page instead of data. Ensure this app is deployed with its backend server.'
    );
  }

  return data;
}

interface FieldDataHubProps {
  onNotify?: (message: string) => void;
  isAdmin?: boolean;
}

export function FieldDataHub({ onNotify, isAdmin = false }: FieldDataHubProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<'log' | 'list'>('log');
  const [draft, setDraft] = useState<FieldDraft>(() => loadDraft());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [gpsBusyId, setGpsBusyId] = useState<string | null>(null);

  const [trips, setTrips] = useState<FieldTripRecord[]>([]);
  const [loadingTrips, setLoadingTrips] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [scope, setScope] = useState<'all' | 'mine'>('all');
  const [search, setSearch] = useState('');
  const [expandedTripId, setExpandedTripId] = useState<number | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  // Subscribe to Firebase Auth state and clear in-memory data cleanly on sign-out
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setTrips([]);
        setListError(null);
        setFormError(null);
        setExpandedTripId(null);
        setSearch('');
        return;
      }
      if (nextUser.displayName) {
        setDraft((prev) =>
          prev.testerName.trim() ? prev : { ...prev, testerName: nextUser.displayName || '' }
        );
      }
    });
    return unsub;
  }, []);

  // Auto-save unfinished journey draft locally so testers never lose work on the bus
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft]);

  const fetchTrips = useCallback(async (targetScope: 'all' | 'mine') => {
    if (!auth.currentUser) return;
    setLoadingTrips(true);
    setListError(null);
    try {
      const res = await authFetch(`/api/field-trips?scope=${targetScope}`);
      const data = await readApiJson<{ trips?: FieldTripRecord[]; error?: string }>(
        res,
        'Could not load field submissions'
      );
      setTrips(Array.isArray(data.trips) ? data.trips : []);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load field submissions.');
    } finally {
      setLoadingTrips(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && user) {
      fetchTrips(scope);
    }
  }, [authReady, user, scope, fetchTrips]);

  const totalDraftFare = useMemo(
    () => draft.checkpoints.reduce((sum, cp) => sum + parseFare(cp.farePaid), 0),
    [draft.checkpoints]
  );

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return trips;
    return trips.filter((t) => {
      if (
        t.originName.toLowerCase().includes(q) ||
        t.destinationName.toLowerCase().includes(q) ||
        t.testerName.toLowerCase().includes(q)
      ) {
        return true;
      }
      return t.checkpoints.some(
        (cp) =>
          cp.boardedAt.toLowerCase().includes(q) ||
          cp.droppedAt.toLowerCase().includes(q) ||
          cp.boardingDescription.toLowerCase().includes(q) ||
          cp.vehicleType.toLowerCase().includes(q)
      );
    });
  }, [trips, search]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/unauthorized-domain') {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Google sign-in is not yet allowed on "${host}". Add this domain under Authentication → Settings → Authorized domains in your Firebase Console.`
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in window was closed before finishing. Please try again.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.'
        );
      }
    }
  };

  const updateCheckpoint = (localId: string, patch: Partial<DraftCheckpoint>) => {
    setDraft((prev) => ({
      ...prev,
      checkpoints: prev.checkpoints.map((cp) =>
        cp.localId === localId ? { ...cp, ...patch } : cp
      ),
    }));
  };

  const handleAddCheckpoint = () => {
    setDraft((prev) => {
      const last = prev.checkpoints[prev.checkpoints.length - 1];
      const nextBoardedAt = last?.droppedAt.trim() || '';
      return {
        ...prev,
        checkpoints: [...prev.checkpoints, createEmptyCheckpoint(nextBoardedAt)],
      };
    });
  };

  const handleRemoveCheckpoint = (localId: string) => {
    setDraft((prev) => {
      if (prev.checkpoints.length <= 1) return prev;
      return {
        ...prev,
        checkpoints: prev.checkpoints.filter((cp) => cp.localId !== localId),
      };
    });
  };

  const handleCaptureGps = (localId: string) => {
    if (!navigator.geolocation) {
      onNotify?.('GPS is not supported on this browser');
      return;
    }
    setGpsBusyId(localId);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        updateCheckpoint(localId, {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsBusyId(null);
        onNotify?.('GPS pin attached to checkpoint');
      },
      () => {
        setGpsBusyId(null);
        onNotify?.('Could not get GPS — allow location permission and retry');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleLoadExample = () => {
    setDraft({
      testerName: draft.testerName || user?.displayName || 'Field Tester',
      originName: 'Ketu',
      destinationName: 'Lekki',
      tripDate: todayISO(),
      notes: 'Sample multi-stop field log showing how to record transfers.',
      checkpoints: [
        {
          ...createEmptyCheckpoint('Ketu'),
          droppedAt: 'Estate',
          vehicleType: 'keke',
          boardingDescription: 'Entered a tricycle beside Ketu Bus Stop heading toward Obalende/Estate.',
          conductorCall: 'Estate! Obalende!',
          farePaid: '500',
        },
        {
          ...createEmptyCheckpoint('Estate'),
          droppedAt: 'Lekki',
          vehicleType: 'danfo',
          boardingDescription: 'Crossed the pedestrian bridge at Estate and boarded a yellow bus going to Lekki.',
          conductorCall: 'Lekki! Jakande!',
          farePaid: '800',
        },
      ],
    });
    setFormError(null);
    onNotify?.('Loaded Ketu → Estate → Lekki example');
  };

  const handleClearDraft = () => {
    setDraft({
      testerName: draft.testerName || user?.displayName || '',
      originName: '',
      destinationName: '',
      tripDate: todayISO(),
      notes: '',
      checkpoints: [createEmptyCheckpoint()],
    });
    setFormError(null);
    onNotify?.('Draft cleared');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!draft.originName.trim() || !draft.destinationName.trim()) {
      setFormError('Please enter where you are coming from and where you are going.');
      return;
    }

    for (let i = 0; i < draft.checkpoints.length; i++) {
      const cp = draft.checkpoints[i];
      if (!cp.boardedAt.trim() || !cp.droppedAt.trim() || !cp.boardingDescription.trim()) {
        setFormError(
          `Stop ${i + 1}: fill in where you boarded, where you dropped, and the boarding description.`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await authFetch('/api/field-trips', {
        method: 'POST',
        body: JSON.stringify({
          testerName: draft.testerName.trim() || user?.displayName || 'Field tester',
          originName: draft.originName.trim(),
          destinationName: draft.destinationName.trim(),
          tripDate: draft.tripDate || todayISO(),
          notes: draft.notes.trim(),
          checkpoints: draft.checkpoints.map((cp) => ({
            boardedAt: cp.boardedAt.trim(),
            droppedAt: cp.droppedAt.trim(),
            boardingDescription: cp.boardingDescription.trim(),
            vehicleType: cp.vehicleType,
            conductorCall: cp.conductorCall.trim(),
            boardedTime: cp.boardedTime || currentTimeHHMM(),
            farePaidNgn: parseFare(cp.farePaid),
            notes: cp.notes.trim(),
            lat: cp.lat,
            lng: cp.lng,
          })),
        }),
      });
      await readApiJson<{ trip?: FieldTripRecord; error?: string }>(
        res,
        'Could not submit journey'
      );
      setDraft({
        testerName: draft.testerName || user?.displayName || '',
        originName: '',
        destinationName: '',
        tripDate: todayISO(),
        notes: '',
        checkpoints: [createEmptyCheckpoint()],
      });
      onNotify?.('Journey saved to Trip Buddy database');
      setSubTab('list');
      await fetchTrips(scope);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save submission.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (
    tripId: number,
    nextStatus: 'submitted' | 'reviewed' | 'approved'
  ) => {
    try {
      const res = await authFetch(`/api/field-trips/${tripId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await readApiJson<{ error?: string }>(res, 'Failed to update status');
      setTrips((prev) =>
        prev.map((t) => (t.id === tripId ? { ...t, status: nextStatus } : t))
      );
      onNotify?.(`Marked as ${nextStatus}`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not update status');
    }
  };

  const handleDeleteTrip = async (tripId: number) => {
    try {
      const res = await authFetch(`/api/field-trips/${tripId}`, {
        method: 'DELETE',
      });
      await readApiJson<{ ok?: boolean; error?: string }>(res, 'Could not delete submission');
      setTrips((prev) => prev.filter((t) => t.id !== tripId));
      onNotify?.('Submission deleted');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not delete submission');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'trip_id',
      'trip_date',
      'tester_name',
      'origin_name',
      'destination_name',
      'trip_status',
      'total_fare_ngn',
      'stop_order',
      'boarded_at',
      'dropped_at',
      'vehicle_type',
      'boarding_description',
      'conductor_call',
      'boarded_time',
      'fare_paid_ngn',
      'lat',
      'lng',
      'checkpoint_notes',
    ];
    const rows: string[] = [headers.join(',')];
    for (const trip of filteredTrips) {
      for (const cp of trip.checkpoints) {
        rows.push(
          [
            trip.id,
            trip.tripDate,
            trip.testerName,
            trip.originName,
            trip.destinationName,
            trip.status,
            trip.totalFareNgn,
            cp.stopOrder,
            cp.boardedAt,
            cp.droppedAt,
            cp.vehicleType,
            cp.boardingDescription,
            cp.conductorCall,
            cp.boardedTime,
            cp.farePaidNgn,
            cp.lat,
            cp.lng,
            cp.notes,
          ]
            .map(csvCell)
            .join(',')
        );
      }
    }
    triggerDownload(new Blob([rows.join('\n')], { type: 'text/csv' }), 'trip_buddy_field_data.csv');
    onNotify?.('Field data CSV exported');
  };

  const handleExportJson = () => {
    triggerDownload(
      new Blob([JSON.stringify(filteredTrips, null, 2)], { type: 'application/json' }),
      'trip_buddy_field_data.json'
    );
    onNotify?.('Field data JSON exported');
  };

  const handleCopySupabaseSql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setCopiedSql(true);
      onNotify?.('Supabase SQL schema copied');
      window.setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      onNotify?.('Could not access clipboard');
    }
  };

  if (!authReady) {
    return (
      <div className="bg-white rounded-[28px] border border-[#DFE6E2] p-6 text-center text-xs text-[#6B7872]">
        Loading tester workspace...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="bg-white rounded-[28px] border border-[#DFE6E2] p-6 space-y-4">
        <div className="w-11 h-11 rounded-full bg-[#E6F4EE] text-[#008751] flex items-center justify-center">
          <Database className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#111815]">Field Data Collector</h2>
          <p className="text-xs text-[#4A5550] mt-1 leading-relaxed">
            Help map real Lagos journeys step by step. Log where you started, each bus or keke you boarded, the landmark, time, and fare paid—every submission saves directly to our PostgreSQL database.
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#F4F6F5] border border-[#EAEEEC] text-xs text-[#4A5550] space-y-1">
          <p className="font-semibold text-[#111815]">Example: Ketu → Lekki</p>
          <p>1. Ketu → Estate · Tricycle · ₦500 · Beside Ketu Bus Stop</p>
          <p>2. Estate → Lekki · Danfo · ₦800 · Crossed pedestrian bridge</p>
        </div>

        {authError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-3.5 py-2">
            {authError}
          </p>
        )}

        <button
          type="button"
          onClick={handleSignIn}
          className="w-full h-11 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <LogIn className="w-4 h-4" />
          Sign in with Google
        </button>

        <p className="text-[11px] text-[#6B7872] text-center">
          Sign in once to submit journeys and view team logs.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-[#111815] leading-tight">Field Data Hub</h2>
          <p className="text-[11px] text-[#6B7872] truncate">
            Signed in as {user.displayName || user.email}
          </p>
        </div>
        <button
          type="button"
          onClick={() => logOut()}
          className="h-9 px-3 rounded-full border border-[#DFE6E2] text-xs font-medium text-[#4A5550] hover:text-[#111815] hover:bg-[#F4F6F5] flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>

      {/* Sub-tabs: Log journey vs Submissions */}
      <div className="flex items-center p-1 bg-[#F4F6F5] rounded-full">
        <button
          type="button"
          onClick={() => setSubTab('log')}
          className={`flex-1 h-9 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
            subTab === 'log'
              ? 'bg-[#008751] text-white shadow-xs'
              : 'text-[#4A5550] hover:text-[#008751]'
          }`}
        >
          Log journey
        </button>
        <button
          type="button"
          onClick={() => {
            setSubTab('list');
            fetchTrips(scope);
          }}
          className={`flex-1 h-9 rounded-full text-xs font-semibold cursor-pointer transition-colors tabular-nums ${
            subTab === 'list'
              ? 'bg-[#008751] text-white shadow-xs'
              : 'text-[#4A5550] hover:text-[#008751]'
          }`}
        >
          Submissions ({trips.length})
        </button>
      </div>

      {/* LOG JOURNEY FORM */}
      {subTab === 'log' && (
        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          {/* Overall trip info */}
          <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#111815]">Trip overview</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadExample}
                  className="text-[11px] font-medium text-[#008751] underline cursor-pointer"
                >
                  Load example
                </button>
                <span className="text-[#DFE6E2]">·</span>
                <button
                  type="button"
                  onClick={handleClearDraft}
                  className="text-[11px] text-[#6B7872] hover:text-[#111815] cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                  Tester name
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={draft.testerName}
                  onChange={(e) => setDraft((p) => ({ ...p, testerName: e.target.value }))}
                  placeholder="Your name"
                  className="w-full h-10 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-[#6B7872] block mb-1">Date</label>
                <input
                  type="date"
                  value={draft.tripDate}
                  onChange={(e) => setDraft((p) => ({ ...p, tripDate: e.target.value }))}
                  className="w-full h-10 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                  Coming from *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={draft.originName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft((p) => ({
                      ...p,
                      originName: val,
                      checkpoints: p.checkpoints.map((cp, idx) =>
                        idx === 0 && (!cp.boardedAt || cp.boardedAt === p.originName)
                          ? { ...cp, boardedAt: val }
                          : cp
                      ),
                    }));
                  }}
                  placeholder="e.g. Ketu"
                  className="w-full h-10 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                  Going to *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={draft.destinationName}
                  onChange={(e) => setDraft((p) => ({ ...p, destinationName: e.target.value }))}
                  placeholder="e.g. Lekki"
                  className="w-full h-10 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                />
              </div>
            </div>

            <input
              type="text"
              maxLength={500}
              value={draft.notes}
              onChange={(e) => setDraft((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Optional overall trip note (rush hour, road work, weather)"
              className="w-full h-9 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
            />
          </div>

          {/* Step-by-step Checkpoints */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-semibold text-[#6B7872]">
                Step-by-step checkpoints ({draft.checkpoints.length})
              </h3>
              <span className="text-xs font-bold font-mono tabular-nums text-[#008751]">
                Total ₦{totalDraftFare.toLocaleString()}
              </span>
            </div>

            {draft.checkpoints.map((cp, idx) => (
              <div
                key={cp.localId}
                className="p-4 rounded-3xl bg-white border border-[#DFE6E2] space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#008751] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="text-xs font-bold text-[#111815]">
                      Stop {idx + 1} {cp.boardedAt && cp.droppedAt ? `· ${cp.boardedAt} → ${cp.droppedAt}` : ''}
                    </span>
                  </div>
                  {draft.checkpoints.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCheckpoint(cp.localId)}
                      aria-label={`Remove stop ${idx + 1}`}
                      className="w-7 h-7 rounded-full border border-[#DFE6E2] flex items-center justify-center text-[#6B7872] hover:text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                      Boarded at *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={cp.boardedAt}
                      onChange={(e) => updateCheckpoint(cp.localId, { boardedAt: e.target.value })}
                      placeholder={idx === 0 ? 'e.g. Ketu' : 'e.g. Estate'}
                      className="w-full h-9 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                      Dropped at *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={cp.droppedAt}
                      onChange={(e) => updateCheckpoint(cp.localId, { droppedAt: e.target.value })}
                      placeholder={idx === 0 ? 'e.g. Estate' : 'e.g. Lekki'}
                      className="w-full h-9 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                    />
                  </div>
                </div>

                {/* Vehicle selector pills */}
                <div>
                  <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                    Transport / bus entered *
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {VEHICLE_OPTIONS.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => updateCheckpoint(cp.localId, { vehicleType: v.id })}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                          cp.vehicleType === v.id
                            ? 'bg-[#008751] text-white'
                            : 'bg-[#F4F6F5] text-[#4A5550] hover:bg-[#E6F4EE] hover:text-[#008751]'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                    Where &amp; how you boarded *
                  </label>
                  <textarea
                    required
                    rows={2}
                    maxLength={400}
                    value={cp.boardingDescription}
                    onChange={(e) =>
                      updateCheckpoint(cp.localId, { boardingDescription: e.target.value })
                    }
                    placeholder="e.g. Crossed the pedestrian bridge at Estate and entered a bus going to Lekki"
                    className="w-full px-3 py-2 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white resize-none"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                      Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={cp.boardedTime}
                      onChange={(e) => updateCheckpoint(cp.localId, { boardedTime: e.target.value })}
                      className="w-full h-9 px-2 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs font-mono text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-[#6B7872] block mb-1">
                      Fare (₦) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={cp.farePaid}
                      onChange={(e) => updateCheckpoint(cp.localId, { farePaid: e.target.value })}
                      placeholder="500"
                      className="w-full h-9 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs font-mono text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                    />
                  </div>
                  <div className="flex flex-col justify-end">
                    <button
                      type="button"
                      onClick={() => handleCaptureGps(cp.localId)}
                      disabled={gpsBusyId === cp.localId}
                      className={`w-full h-9 rounded-xl border text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        cp.lat !== null
                          ? 'bg-[#E6F4EE] border-[#008751]/40 text-[#008751]'
                          : 'bg-[#F4F6F5] border-[#DFE6E2] text-[#4A5550] hover:bg-white'
                      }`}
                    >
                      <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                      {gpsBusyId === cp.localId
                        ? 'GPS...'
                        : cp.lat !== null
                        ? 'GPS saved'
                        : 'Pin GPS'}
                    </button>
                  </div>
                </div>

                {cp.lat !== null && cp.lng !== null && (
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#008751] px-2.5 py-1 rounded-lg bg-[#F1F8F5]">
                    <span>
                      {cp.lat.toFixed(5)}, {cp.lng.toFixed(5)}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCheckpoint(cp.localId, { lat: null, lng: null })}
                      className="underline cursor-pointer"
                    >
                      Clear GPS
                    </button>
                  </div>
                )}

                <input
                  type="text"
                  maxLength={120}
                  value={cp.conductorCall}
                  onChange={(e) => updateCheckpoint(cp.localId, { conductorCall: e.target.value })}
                  placeholder="Optional conductor call (e.g. Lekki! Jakande!)"
                  className="w-full h-9 px-3 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
                />
              </div>
            ))}

            <button
              type="button"
              onClick={handleAddCheckpoint}
              className="w-full h-10 rounded-full border border-dashed border-[#008751]/60 bg-[#F1F8F5] hover:bg-[#E6F4EE] text-[#008751] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add next stop / bus
            </button>
          </div>

          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-3.5 py-2">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-full bg-[#008751] hover:bg-[#006B40] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            {submitting
              ? 'Saving journey...'
              : `Submit journey (${draft.checkpoints.length} stop${draft.checkpoints.length === 1 ? '' : 's'} · ₦${totalDraftFare.toLocaleString()})`}
          </button>

          <p className="text-[11px] text-[#6B7872] text-center">
            Unfinished logs auto-save on this phone so you don&apos;t lose data in transit.
          </p>
        </form>
      )}

      {/* SUBMISSIONS LIST */}
      {subTab === 'list' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center p-0.5 bg-[#F4F6F5] rounded-full">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer ${
                  scope === 'all' ? 'bg-white text-[#008751] shadow-xs' : 'text-[#4A5550]'
                }`}
              >
                All testers
              </button>
              <button
                type="button"
                onClick={() => setScope('mine')}
                className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer ${
                  scope === 'mine' ? 'bg-white text-[#008751] shadow-xs' : 'text-[#4A5550]'
                }`}
              >
                My logs
              </button>
            </div>
            <button
              type="button"
              onClick={() => fetchTrips(scope)}
              className="text-xs font-medium text-[#008751] underline cursor-pointer"
            >
              Refresh
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B7872] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search stop, bus, or tester..."
              className="w-full h-9 pl-9 pr-3.5 rounded-full border border-[#DFE6E2] bg-white text-xs text-[#111815] focus:outline-none focus:border-[#008751]"
            />
          </div>

          {/* Export / Supabase portability bar (Admin only) */}
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={filteredTrips.length === 0}
                onClick={handleExportCsv}
                className="h-8 px-3 rounded-full border border-[#DFE6E2] bg-white hover:bg-[#F4F6F5] disabled:opacity-40 text-[11px] font-medium text-[#111815] flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3 text-[#008751]" />
                CSV
              </button>
              <button
                type="button"
                disabled={filteredTrips.length === 0}
                onClick={handleExportJson}
                className="h-8 px-3 rounded-full border border-[#DFE6E2] bg-white hover:bg-[#F4F6F5] disabled:opacity-40 text-[11px] font-medium text-[#111815] flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3 text-[#008751]" />
                JSON
              </button>
              <button
                type="button"
                onClick={handleCopySupabaseSql}
                className="h-8 px-3 rounded-full border border-[#DFE6E2] bg-white hover:bg-[#E6F4EE] text-[11px] font-medium text-[#008751] flex items-center gap-1 cursor-pointer"
              >
                {copiedSql ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedSql ? 'Copied SQL' : 'Supabase SQL'}
              </button>
            </div>
          )}

          {listError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-3.5 py-2">
              {listError}
            </p>
          )}

          {loadingTrips ? (
            <p className="text-xs text-[#6B7872] py-6 text-center">Loading submissions...</p>
          ) : filteredTrips.length === 0 ? (
            <div className="p-6 rounded-3xl bg-[#F4F6F5] border border-[#DFE6E2] text-center space-y-2">
              <p className="text-sm font-medium text-[#111815]">No journey logs yet</p>
              <p className="text-xs text-[#6B7872]">
                Switch to Log journey to record your first real Lagos trip.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('log')}
                className="h-8 px-4 rounded-full bg-[#008751] text-white text-xs font-semibold cursor-pointer"
              >
                Log a journey
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredTrips.map((trip) => {
                const isExpanded = expandedTripId === trip.id;
                const isOwner = trip.authorUid === user.uid;
                return (
                  <div
                    key={trip.id}
                    className="rounded-3xl bg-white border border-[#DFE6E2] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedTripId(isExpanded ? null : trip.id)}
                      className="w-full p-4 text-left flex items-start justify-between gap-2 cursor-pointer hover:bg-[#F9FBFA]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111815] truncate">
                          {trip.originName} → {trip.destinationName}
                        </p>
                        <p className="text-[11px] text-[#6B7872] mt-0.5 tabular-nums">
                          {trip.testerName} · {trip.tripDate} · {trip.checkpoints.length} stop
                          {trip.checkpoints.length === 1 ? '' : 's'} · ₦{trip.totalFareNgn.toLocaleString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${
                            trip.status === 'approved'
                              ? 'bg-[#E6F4EE] text-[#008751]'
                              : trip.status === 'reviewed'
                              ? 'bg-[#FFFBEB] text-amber-800'
                              : 'bg-[#F4F6F5] text-[#4A5550]'
                          }`}
                        >
                          {trip.status}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[#6B7872]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#6B7872]" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-1 border-t border-[#EAEEEC] space-y-3">
                        {trip.notes && (
                          <p className="text-xs text-[#4A5550] italic">{trip.notes}</p>
                        )}
                        <div className="space-y-2.5">
                          {trip.checkpoints.map((cp) => (
                            <div
                              key={`${trip.id}-${cp.stopOrder}`}
                              className="p-3 rounded-2xl bg-[#F4F6F5] border border-[#EAEEEC] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-[#111815]">
                                  {cp.stopOrder}. {cp.boardedAt} → {cp.droppedAt}
                                </span>
                                <span className="font-mono font-semibold text-[#008751] tabular-nums">
                                  ₦{cp.farePaidNgn.toLocaleString()}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#6B7872] tabular-nums">
                                {vehicleLabelSimple(cp.vehicleType)} · {cp.boardedTime}
                                {cp.conductorCall ? ` · “${cp.conductorCall}”` : ''}
                              </p>
                              <p className="text-xs text-[#4A5550] leading-relaxed">
                                {cp.boardingDescription}
                              </p>
                              {cp.lat !== null && cp.lng !== null && (
                                <p className="text-[10px] font-mono text-[#008751]">
                                  GPS: {cp.lat.toFixed(5)}, {cp.lng.toFixed(5)}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>

                        {(isAdmin || isOwner) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {isAdmin && trip.status !== 'reviewed' && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(trip.id, 'reviewed')}
                                className="px-3 py-1 rounded-full border border-[#DFE6E2] text-[11px] font-medium text-[#111815] hover:bg-[#F4F6F5] cursor-pointer"
                              >
                                Mark reviewed
                              </button>
                            )}
                            {isAdmin && trip.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(trip.id, 'approved')}
                                className="px-3 py-1 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-[11px] font-medium cursor-pointer"
                              >
                                Approve data
                              </button>
                            )}
                            {(isOwner || isAdmin) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteTrip(trip.id)}
                                className="ml-auto px-2.5 py-1 rounded-full border border-red-200 text-red-700 text-[11px] font-medium hover:bg-red-50 flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                Delete
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
