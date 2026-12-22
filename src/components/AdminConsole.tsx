import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Eye,
  Lock,
  LogOut,
  MapPin,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BoardingPoint,
  GtfsRoute,
  LatLng,
  Leg,
  PointType,
  ReportItem,
  RouteRequestItem,
  VehicleType,
} from '../types';
import {
  formatFareRange,
  formatShortDate,
  getLegConfidence,
  isLegStale,
  pointTypeLabel,
  vehicleLabel,
} from '../lib/geo';
import {
  buildVerifiedGtfsBundle,
  createZipBlob,
  exportBoardingPointsCsv,
  exportLegsCsv,
  importBoardingPointsCsv,
  triggerDownload,
} from '../lib/gtfs';

interface AdminConsoleProps {
  boardingPoints: BoardingPoint[];
  legs: Leg[];
  gtfsRoutes: GtfsRoute[];
  reports: ReportItem[];
  routeRequests: RouteRequestItem[];
  onSavePoint: (point: BoardingPoint) => void;
  onToggleArchivePoint: (pointId: string) => void;
  onSaveLeg: (leg: Leg) => void;
  onToggleArchiveLeg: (legId: string) => void;
  onVerifyLeg: (legId: string, verifier: string, method: 'ground_ride' | 'stop_inspection' | 'photo_check') => void;
  onUpdateReportStatus: (reportId: string, status: ReportItem['status']) => void;
  onImportPoints: (points: BoardingPoint[]) => void;
  onRemoveTestData: () => void;
  onRestoreSeedData: () => void;
  onPreviewTrip: (fromPointId: string, toPointId: string) => void;
  adminPickMode: boolean;
  onTogglePickMode: (active: boolean) => void;
  pickedCoords: LatLng | null;
  onClearPickedCoords: () => void;
  recordedTrace: LatLng[];
  onUpdateRecordedTrace: (updater: LatLng[] | ((prev: LatLng[]) => LatLng[])) => void;
}

type AdminTab = 'dashboard' | 'points' | 'legs' | 'reports' | 'export';

const ADMIN_PASSKEY = 'lagos-admin';

export function AdminConsole({
  boardingPoints,
  legs,
  gtfsRoutes,
  reports,
  routeRequests,
  onSavePoint,
  onToggleArchivePoint,
  onSaveLeg,
  onToggleArchiveLeg,
  onVerifyLeg,
  onUpdateReportStatus,
  onImportPoints,
  onRemoveTestData,
  onRestoreSeedData,
  onPreviewTrip,
  adminPickMode,
  onTogglePickMode,
  pickedCoords,
  onClearPickedCoords,
  recordedTrace,
  onUpdateRecordedTrace,
}: AdminConsoleProps) {
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [toast, setToast] = useState<string | null>(null);

  // Boarding point form state
  const [editingPointId, setEditingPointId] = useState<string | null>(null);
  const [ptName, setPtName] = useState('');
  const [ptAliases, setPtAliases] = useState('');
  const [ptType, setPtType] = useState<PointType>('bus_stop');
  const [ptLandmark, setPtLandmark] = useState('');
  const [ptNotes, setPtNotes] = useState('');
  const [ptLat, setPtLat] = useState('6.6122');
  const [ptLng, setPtLng] = useState('3.4139');
  const [ptPhoto, setPtPhoto] = useState('');

  // Leg form state
  const [editingLegId, setEditingLegId] = useState<string | null>(null);
  const [legFrom, setLegFrom] = useState(boardingPoints[1]?.id || boardingPoints[0]?.id || '');
  const [legTo, setLegTo] = useState(boardingPoints[2]?.id || boardingPoints[1]?.id || '');
  const [legVehicle, setLegVehicle] = useState<VehicleType>('danfo');
  const [legCall, setLegCall] = useState('');
  const [legFareMin, setLegFareMin] = useState('200');
  const [legFareMax, setLegFareMax] = useState('300');
  const [legMinutes, setLegMinutes] = useState('15');
  const [legNotes, setLegNotes] = useState('');
  const [legRouteId, setLegRouteId] = useState(gtfsRoutes[1]?.id || 'rt-ketu-ikd-danfo');

  // Admin search filters
  const [pointSearch, setPointSearch] = useState('');
  const [legSearch, setLegSearch] = useState('');

  // GPS trace recorder state
  const [recording, setRecording] = useState(false);
  const watchIdRef = useRef<number | null>(null);
  const traceCountRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    traceCountRef.current = recordedTrace.length;
  }, [recordedTrace.length]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    if (pickedCoords) {
      setPtLat(String(pickedCoords.lat));
      setPtLng(String(pickedCoords.lng));
      setTab('points');
      onTogglePickMode(false);
      showToast(`Picked coordinates ${pickedCoords.lat.toFixed(4)}, ${pickedCoords.lng.toFixed(4)}`);
      onClearPickedCoords();
    }
  }, [pickedCoords, onTogglePickMode, onClearPickedCoords]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  if (!unlocked) {
    return (
      <div className="bg-white rounded-[28px] border border-[#DFE6E2] p-6 space-y-4">
        <div className="w-11 h-11 rounded-full bg-[#E6F4EE] text-[#008751] flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#111815]">Admin workspace</h2>
          <p className="text-xs text-[#4A5550] mt-1 leading-relaxed">
            Manage boarding points, fares, ground verifications, problem reports, and verified GTFS exports.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (password.trim() === ADMIN_PASSKEY) {
              setUnlocked(true);
              setLoginError('');
            } else {
              setLoginError('Passphrase did not match. Demo hint: lagos-admin');
            }
          }}
          className="space-y-3"
        >
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter admin passphrase"
            className="w-full h-11 px-4 rounded-2xl border border-[#DFE6E2] bg-[#F4F6F5] text-sm text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
          />
          {loginError && <p className="text-xs text-red-700">{loginError}</p>}
          <button
            type="submit"
            className="w-full h-11 rounded-full bg-[#008751] text-white text-sm font-semibold hover:bg-[#006B40] transition-colors cursor-pointer"
          >
            Sign in
          </button>
        </form>
        <p className="text-[11px] text-[#6B7872]">
          Prototype access key: <span className="font-mono text-[#008751]">lagos-admin</span>
        </p>
      </div>
    );
  }

  const activeLegs = legs.filter((l) => !l.archived);
  const verifiedLegs = activeLegs.filter((l) => getLegConfidence(l).level === 'verified');
  const staleLegs = activeLegs.filter((l) => isLegStale(l, 90));
  const openReports = reports.filter((r) => r.status === 'open');
  const sortedRequests = [...routeRequests].sort((a, b) => b.count - a.count);
  const hasTestData = boardingPoints.some((p) => p.isTestData) || legs.some((l) => l.isTestData);
  const pointById: Record<string, BoardingPoint> = {};
  for (const p of boardingPoints) pointById[p.id] = p;

  const gtfsBundle = buildVerifiedGtfsBundle(boardingPoints, legs, gtfsRoutes);

  const resetPointForm = () => {
    setEditingPointId(null);
    setPtName('');
    setPtAliases('');
    setPtType('bus_stop');
    setPtLandmark('');
    setPtNotes('');
    setPtPhoto('');
  };

  const handleSavePointSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(ptLat);
    const lng = Number(ptLng);
    if (!ptName.trim() || Number.isNaN(lat) || Number.isNaN(lng)) return;
    onSavePoint({
      id: editingPointId || `bp-${Date.now()}`,
      name: ptName.trim(),
      localNames: ptAliases
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      lat,
      lng,
      type: ptType,
      landmark: ptLandmark.trim() || 'Landmark pending photo check',
      photoUrl: ptPhoto || undefined,
      notes: ptNotes.trim(),
      isTestData: false,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    showToast(editingPointId ? 'Boarding point updated' : 'Boarding point added');
    resetPointForm();
  };

  const resetLegForm = () => {
    setEditingLegId(null);
    setLegCall('');
    setLegNotes('');
    setLegFareMin('200');
    setLegFareMax('300');
    setLegMinutes('15');
    onUpdateRecordedTrace([]);
  };

  const handleSaveLegSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const fromPt = pointById[legFrom];
    const toPt = pointById[legTo];
    if (!fromPt || !toPt || fromPt.id === toPt.id) return;
    const minF = Number(legFareMin) || 0;
    const maxF = Math.max(minF, Number(legFareMax) || minF);
    const existing = editingLegId ? legs.find((l) => l.id === editingLegId) : undefined;
    const path =
      recordedTrace.length >= 2
        ? recordedTrace
        : existing?.path?.length
        ? existing.path
        : [
            { lat: fromPt.lat, lng: fromPt.lng },
            { lat: toPt.lat, lng: toPt.lng },
          ];
    onSaveLeg({
      id: editingLegId || `leg-${Date.now()}`,
      fromPointId: fromPt.id,
      toPointId: toPt.id,
      vehicle: legVehicle,
      conductorCall: legCall.trim() || `${toPt.name}!`,
      fareMin: minF,
      fareMax: maxF,
      minutes: Math.max(1, Number(legMinutes) || 10),
      path,
      notes: legNotes.trim(),
      gtfsRouteId: legRouteId,
      gtfsTripId: existing?.gtfsTripId || `trip-${Date.now()}`,
      directionLabel: `${fromPt.name} to ${toPt.name}`,
      verificationCount: existing?.verificationCount ?? 1,
      lastVerifiedDate: existing?.lastVerifiedDate ?? new Date().toISOString().slice(0, 10),
      verifications: existing?.verifications ?? [
        {
          id: `v-${Date.now()}`,
          legId: editingLegId || `leg-${Date.now()}`,
          date: new Date().toISOString().slice(0, 10),
          verifier: 'Admin',
          method: 'stop_inspection',
        },
      ],
      isTestData: existing?.isTestData ?? false,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    showToast(editingLegId ? 'Leg updated — live fares refreshed' : 'New directed leg saved');
    resetLegForm();
  };

  const toggleRecording = () => {
    if (recording) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setRecording(false);
      showToast(`Trace stopped (${traceCountRef.current} GPS points)`);
      return;
    }

    if (!navigator.geolocation) {
      showToast('GPS not available on this browser — use sample trace');
      return;
    }

    onUpdateRecordedTrace([]);
    traceCountRef.current = 0;
    setRecording(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const pt: LatLng = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        onUpdateRecordedTrace((prev) => [...prev, pt]);
      },
      () => {
        setRecording(false);
        showToast('Location permission denied — use sample trace instead');
      },
      { enableHighAccuracy: true, maximumAge: 3000 }
    );
  };

  const handleUseGpsForPoint = () => {
    if (!navigator.geolocation) {
      showToast('GPS unavailable');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPtLat(pos.coords.latitude.toFixed(6));
        setPtLng(pos.coords.longitude.toFixed(6));
        showToast('Current GPS coordinates captured');
      },
      () => showToast('Unable to get GPS location')
    );
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPtPhoto(reader.result);
        showToast('Landmark photo attached');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCsvImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const { points, errors } = importBoardingPointsCsv(text);
      if (points.length > 0) {
        onImportPoints(points);
        showToast(`Imported ${points.length} boarding point(s)`);
      }
      if (errors.length > 0) {
        showToast(errors[0]);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-[#111815]">Admin workspace</h2>
          <p className="text-[11px] text-[#6B7872]">
            {hasTestData ? 'Sample test data active' : 'Live corridor data'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onTogglePickMode(false);
            setUnlocked(false);
          }}
          className="h-9 px-3.5 rounded-full border border-[#DFE6E2] text-xs font-medium text-[#111815] hover:bg-[#F4F6F5] flex items-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Lock
        </button>
      </div>

      {toast && (
        <div className="px-3.5 py-2 rounded-2xl bg-[#008751] text-white text-xs font-medium">
          {toast}
        </div>
      )}

      {/* Segmented Admin Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#F4F6F5] rounded-full overflow-x-auto ln-scroll">
        {(
          [
            ['dashboard', 'Overview'],
            ['points', 'Stops'],
            ['legs', 'Legs'],
            ['reports', `Reports (${openReports.length})`],
            ['export', 'CSV & GTFS'],
          ] as [AdminTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setTab(key);
              if (key !== 'points') onTogglePickMode(false);
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === key
                ? 'bg-[#008751] text-white shadow-xs'
                : 'text-[#4A5550] hover:text-[#008751]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* DASHBOARD TAB */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2]">
              <p className="text-[11px] text-[#6B7872]">Verified legs</p>
              <p className="text-2xl font-bold text-[#008751] font-mono tabular-nums mt-1">
                {verifiedLegs.length}
                <span className="text-xs font-normal text-[#6B7872]"> / {activeLegs.length}</span>
              </p>
            </div>
            <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2]">
              <p className="text-[11px] text-[#6B7872]">Not checked in 90d</p>
              <p className="text-2xl font-bold text-[#D97706] font-mono tabular-nums mt-1">
                {staleLegs.length}
              </p>
            </div>
            <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2]">
              <p className="text-[11px] text-[#6B7872]">Open reports</p>
              <p className="text-2xl font-bold text-[#111815] font-mono tabular-nums mt-1">
                {openReports.length}
              </p>
            </div>
            <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2]">
              <p className="text-[11px] text-[#6B7872]">Boarding points</p>
              <p className="text-2xl font-bold text-[#111815] font-mono tabular-nums mt-1">
                {boardingPoints.filter((p) => !p.archived).length}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-3xl bg-[#F4F6F5] border border-[#DFE6E2] space-y-2">
            <h3 className="text-xs font-semibold text-[#111815]">Most requested corridors</h3>
            {sortedRequests.length === 0 ? (
              <p className="text-xs text-[#6B7872]">No missing corridor requests yet.</p>
            ) : (
              sortedRequests.slice(0, 5).map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 py-1.5 border-b border-[#DFE6E2] last:border-b-0 text-xs"
                >
                  <span className="text-[#111815] truncate">
                    {req.origin} → {req.destination}
                  </span>
                  <span className="font-mono font-semibold text-[#008751] tabular-nums shrink-0">
                    {req.count} req
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Sample test data management per PRD */}
          <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2] space-y-2.5">
            <h3 className="text-xs font-semibold text-[#111815]">Test data management</h3>
            <p className="text-xs text-[#4A5550] leading-relaxed">
              Sample Ketu → Ikorodu legs are tagged as test data so they can be cleared cleanly before launch.
            </p>
            <div className="flex items-center gap-2">
              {hasTestData && (
                <button
                  type="button"
                  onClick={() => {
                    onRemoveTestData();
                    showToast('All sample test data removed');
                  }}
                  className="flex-1 h-9 rounded-full border border-red-200 text-red-700 text-xs font-medium hover:bg-red-50 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove test data
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onRestoreSeedData();
                  showToast('Sample Ketu → Ikorodu corridor restored');
                }}
                className="flex-1 h-9 rounded-full border border-[#DFE6E2] text-[#111815] text-xs font-medium hover:bg-[#F4F6F5] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore sample data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOARDING POINTS TAB */}
      {tab === 'points' && (
        <div className="space-y-4">
          <form onSubmit={handleSavePointSubmit} className="p-4 rounded-3xl bg-white border border-[#DFE6E2] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#111815]">
                {editingPointId ? 'Edit boarding point' : 'Add boarding point'}
              </h3>
              {editingPointId && (
                <button
                  type="button"
                  onClick={resetPointForm}
                  className="text-[11px] text-[#6B7872] underline cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onTogglePickMode(!adminPickMode)}
                className={`flex-1 h-9 rounded-full text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer ${
                  adminPickMode
                    ? 'bg-[#008751] border-[#008751] text-white'
                    : 'bg-[#F4F6F5] border-[#DFE6E2] text-[#111815]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                {adminPickMode ? 'Tap map now...' : 'Tap map to pick'}
              </button>
              <button
                type="button"
                onClick={handleUseGpsForPoint}
                className="flex-1 h-9 rounded-full border border-[#DFE6E2] bg-[#F4F6F5] text-xs font-medium text-[#111815] hover:bg-white cursor-pointer"
              >
                Use current GPS
              </button>
            </div>

            <input
              type="text"
              required
              value={ptName}
              onChange={(e) => setPtName(e.target.value)}
              placeholder="Stop name (e.g. Mile 12 Market)"
              className="w-full h-10 px-3.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
            />
            <input
              type="text"
              value={ptAliases}
              onChange={(e) => setPtAliases(e.target.value)}
              placeholder="Local names (comma separated)"
              className="w-full h-10 px-3.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={ptType}
                onChange={(e) => setPtType(e.target.value as PointType)}
                className="h-10 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751]"
              >
                <option value="bus_stop">Bus stop</option>
                <option value="garage">Garage</option>
                <option value="brt_terminal">BRT terminal</option>
                <option value="keke_park">Keke park</option>
                <option value="junction">Junction</option>
                <option value="train_station">Train station</option>
                <option value="jetty">Ferry jetty</option>
              </select>
              <input
                type="text"
                value={ptLat}
                onChange={(e) => setPtLat(e.target.value)}
                placeholder="Lat"
                className="h-10 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] font-mono focus:outline-none focus:border-[#008751]"
              />
              <input
                type="text"
                value={ptLng}
                onChange={(e) => setPtLng(e.target.value)}
                placeholder="Lng"
                className="h-10 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] font-mono focus:outline-none focus:border-[#008751]"
              />
            </div>
            <input
              type="text"
              value={ptLandmark}
              onChange={(e) => setPtLandmark(e.target.value)}
              placeholder="Landmark cue (e.g. Beside pedestrian bridge)"
              className="w-full h-10 px-3.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
            />
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-[#4A5550] underline cursor-pointer">
                Attach landmark photo
                <input type="file" accept="image/*" onChange={handlePhotoUpload} className="sr-only" />
              </label>
              {ptPhoto && <span className="text-[11px] text-[#008751] font-medium">Photo ready</span>}
            </div>
            <button
              type="submit"
              className="w-full h-10 rounded-full bg-[#008751] text-white text-xs font-semibold hover:bg-[#006B40] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {editingPointId ? 'Save point changes' : 'Save boarding point'}
            </button>
          </form>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B7872] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={pointSearch}
              onChange={(e) => setPointSearch(e.target.value)}
              placeholder="Search boarding points..."
              className="w-full h-9 pl-9 pr-3.5 rounded-full border border-[#DFE6E2] bg-white text-xs text-[#111815] focus:outline-none focus:border-[#008751]"
            />
          </div>

          <div className="space-y-2">
            {boardingPoints
              .filter((pt) => {
                const q = pointSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  pt.name.toLowerCase().includes(q) ||
                  pt.landmark.toLowerCase().includes(q) ||
                  pt.localNames.some((n) => n.toLowerCase().includes(q))
                );
              })
              .map((pt) => (
              <div
                key={pt.id}
                className={`p-3 rounded-2xl border flex items-center justify-between gap-2 ${
                  pt.archived
                    ? 'bg-[#F4F6F5] border-[#DFE6E2] opacity-60'
                    : 'bg-white border-[#DFE6E2]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111815] truncate">
                    {pt.name} {pt.archived ? '(Archived)' : ''}
                  </p>
                  <p className="text-[11px] text-[#6B7872] truncate">
                    {pointTypeLabel(pt.type)} · {pt.lat.toFixed(4)}, {pt.lng.toFixed(4)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPointId(pt.id);
                      setPtName(pt.name);
                      setPtAliases(pt.localNames.join(', '));
                      setPtType(pt.type);
                      setPtLandmark(pt.landmark);
                      setPtNotes(pt.notes || '');
                      setPtLat(String(pt.lat));
                      setPtLng(String(pt.lng));
                      setPtPhoto(pt.photoUrl || '');
                    }}
                    className="px-2.5 py-1 rounded-full border border-[#DFE6E2] text-[11px] font-medium text-[#111815] hover:bg-[#F4F6F5] cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    title={pt.archived ? 'Restore' : 'Archive'}
                    onClick={() => onToggleArchivePoint(pt.id)}
                    className="w-7 h-7 rounded-full border border-[#DFE6E2] flex items-center justify-center text-[#4A5550] hover:bg-[#F4F6F5] cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* LEGS & GPS TRACE TAB */}
      {tab === 'legs' && (
        <div className="space-y-4">
          <form onSubmit={handleSaveLegSubmit} className="p-4 rounded-3xl bg-white border border-[#DFE6E2] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#111815]">
                {editingLegId ? 'Edit directed leg & fare' : 'Add directed leg'}
              </h3>
              {editingLegId && (
                <button
                  type="button"
                  onClick={resetLegForm}
                  className="text-[11px] text-[#6B7872] underline cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={legFrom}
                onChange={(e) => setLegFrom(e.target.value)}
                className="h-10 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815]"
              >
                {boardingPoints.filter((p) => !p.archived).map((p) => (
                  <option key={p.id} value={p.id}>
                    From: {p.name}
                  </option>
                ))}
              </select>
              <select
                value={legTo}
                onChange={(e) => setLegTo(e.target.value)}
                className="h-10 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815]"
              >
                {boardingPoints.filter((p) => !p.archived).map((p) => (
                  <option key={p.id} value={p.id}>
                    To: {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={legVehicle}
                onChange={(e) => setLegVehicle(e.target.value as VehicleType)}
                className="h-10 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815]"
              >
                <option value="danfo">Danfo</option>
                <option value="korope">Korope</option>
                <option value="brt">BRT</option>
                <option value="keke">Keke</option>
                <option value="train">Train</option>
                <option value="ferry">Ferry</option>
              </select>
              <select
                value={legRouteId}
                onChange={(e) => setLegRouteId(e.target.value)}
                className="h-10 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815]"
              >
                {gtfsRoutes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.shortName}
                  </option>
                ))}
              </select>
            </div>

            <input
              type="text"
              required
              value={legCall}
              onChange={(e) => setLegCall(e.target.value)}
              placeholder="Conductor call (e.g. Agric! Ikorodu Garage!)"
              className="w-full h-10 px-3.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
            />

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-[#6B7872] block mb-0.5">Fare min (₦)</label>
                <input
                  type="number"
                  value={legFareMin}
                  onChange={(e) => setLegFareMin(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#6B7872] block mb-0.5">Fare max (₦)</label>
                <input
                  type="number"
                  value={legFareMax}
                  onChange={(e) => setLegFareMax(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#6B7872] block mb-0.5">Minutes</label>
                <input
                  type="number"
                  value={legMinutes}
                  onChange={(e) => setLegMinutes(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] font-mono"
                />
              </div>
            </div>

            <input
              type="text"
              value={legNotes}
              onChange={(e) => setLegNotes(e.target.value)}
              placeholder="Boarding notes (Cowry card, lane cue, rush hour tip)"
              className="w-full h-10 px-3.5 rounded-xl border border-[#DFE6E2] bg-[#F4F6F5] text-xs text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
            />

            {/* Same-stop guard */}
            {legFrom && legTo && legFrom === legTo && (
              <p className="text-[11px] text-amber-800 bg-[#FFFBEB] border border-amber-200 rounded-xl px-3 py-1.5">
                Start and destination stops must be different.
              </p>
            )}

            {/* GPS trace recorder */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleRecording}
                className={`flex-1 h-9 rounded-full text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer ${
                  recording
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-[#F4F6F5] text-[#111815] border-[#DFE6E2]'
                }`}
              >
                {recording ? <Square className="w-3 h-3" /> : <Radio className="w-3.5 h-3.5 text-[#008751]" />}
                {recording ? `Stop GPS (${recordedTrace.length})` : 'Record GPS trace'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const sampleTrace: LatLng[] = [
                    { lat: 6.6018, lng: 3.3863 },
                    { lat: 6.6059, lng: 3.3976 },
                    { lat: 6.6122, lng: 3.4139 },
                    { lat: 6.6177, lng: 3.4292 },
                  ];
                  onUpdateRecordedTrace(sampleTrace);
                  showToast('Sample trace attached (red line on map)');
                }}
                className="px-3 h-9 rounded-full border border-[#DFE6E2] text-[11px] font-medium text-[#4A5550] hover:bg-[#F4F6F5] cursor-pointer whitespace-nowrap"
              >
                Sample trace
              </button>
            </div>

            {recordedTrace.length > 0 && (
              <div className="flex items-center justify-between text-[11px] px-3 py-1.5 rounded-xl bg-[#F1F8F5] text-[#008751]">
                <span className="tabular-nums">{recordedTrace.length} GPS point(s) ready on map</span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateRecordedTrace([]);
                    showToast('GPS trace cleared');
                  }}
                  className="font-semibold underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={!legFrom || !legTo || legFrom === legTo}
              className="w-full h-10 rounded-full bg-[#008751] text-white text-xs font-semibold hover:bg-[#006B40] disabled:opacity-40 transition-colors cursor-pointer"
            >
              {editingLegId ? 'Save & update public fare' : 'Add directed leg'}
            </button>
          </form>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B7872] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={legSearch}
              onChange={(e) => setLegSearch(e.target.value)}
              placeholder="Filter legs by stop, vehicle, or call..."
              className="w-full h-9 pl-9 pr-3.5 rounded-full border border-[#DFE6E2] bg-white text-xs text-[#111815] focus:outline-none focus:border-[#008751]"
            />
          </div>

          <div className="space-y-2">
            {legs
              .filter((leg) => {
                const q = legSearch.trim().toLowerCase();
                if (!q) return true;
                const fromName = (pointById[leg.fromPointId]?.name || leg.fromPointId).toLowerCase();
                const toName = (pointById[leg.toPointId]?.name || leg.toPointId).toLowerCase();
                return (
                  fromName.includes(q) ||
                  toName.includes(q) ||
                  leg.vehicle.toLowerCase().includes(q) ||
                  leg.conductorCall.toLowerCase().includes(q)
                );
              })
              .map((leg) => {
              const conf = getLegConfidence(leg);
              const fromName = pointById[leg.fromPointId]?.name || leg.fromPointId;
              const toName = pointById[leg.toPointId]?.name || leg.toPointId;
              return (
                <div
                  key={leg.id}
                  className={`p-3.5 rounded-2xl border space-y-2 ${
                    leg.archived ? 'bg-[#F4F6F5] border-[#DFE6E2] opacity-60' : 'bg-white border-[#DFE6E2]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#111815] truncate">
                        {vehicleLabel(leg.vehicle)} · {fromName} → {toName}
                      </p>
                      <p className="text-[11px] text-[#6B7872]">
                        {formatFareRange(leg.fareMin, leg.fareMax)} · {leg.minutes} min ·{' '}
                        <span className={conf.level === 'verified' ? 'text-[#008751] font-medium' : 'text-[#D97706]'}>
                          {conf.level === 'verified' ? 'Verified' : 'Needs check'}
                        </span>
                        {leg.lastVerifiedDate ? ` (${formatShortDate(leg.lastVerifiedDate)})` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLegId(leg.id);
                        setLegFrom(leg.fromPointId);
                        setLegTo(leg.toPointId);
                        setLegVehicle(leg.vehicle);
                        setLegCall(leg.conductorCall);
                        setLegFareMin(String(leg.fareMin));
                        setLegFareMax(String(leg.fareMax));
                        setLegMinutes(String(leg.minutes));
                        setLegNotes(leg.notes);
                        setLegRouteId(leg.gtfsRouteId);
                      }}
                      className="px-2.5 py-1 rounded-full border border-[#DFE6E2] text-[11px] font-medium text-[#111815] hover:bg-[#F4F6F5] cursor-pointer"
                    >
                      Edit fare
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onVerifyLeg(leg.id, 'Admin', 'ground_ride');
                        showToast('Marked verified today');
                      }}
                      className="px-2.5 py-1 rounded-full bg-[#E6F4EE] text-[#008751] text-[11px] font-medium hover:bg-[#D1EBDF] flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => onPreviewTrip(leg.fromPointId, leg.toPointId)}
                      className="px-2.5 py-1 rounded-full border border-[#DFE6E2] text-[11px] font-medium text-[#111815] hover:bg-[#F4F6F5] flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      Preview
                    </button>
                    <button
                      type="button"
                      title={leg.archived ? 'Restore leg' : 'Archive leg'}
                      onClick={() => {
                        onToggleArchiveLeg(leg.id);
                        showToast(leg.archived ? 'Leg restored' : 'Leg archived');
                      }}
                      className="px-2.5 py-1 rounded-full border border-[#DFE6E2] text-[11px] font-medium text-[#4A5550] hover:bg-[#F4F6F5] flex items-center gap-1 cursor-pointer"
                    >
                      <Archive className="w-3 h-3" />
                      {leg.archived ? 'Restore' : 'Archive'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* REPORTS & REQUESTS TAB */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#6B7872]">Problem reports</h3>
            {reports.length === 0 ? (
              <p className="text-xs text-[#6B7872]">No problem reports submitted yet.</p>
            ) : (
              reports.map((rep) => (
                <div
                  key={rep.id}
                  className="p-3.5 rounded-2xl bg-white border border-[#DFE6E2] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#111815]">{rep.targetLabel}</p>
                      <p className="text-[11px] text-[#6B7872]">
                        {rep.type.replace('_', ' ')} · {rep.status}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-[#4A5550]">{rep.message}</p>
                  <div className="flex items-center gap-1.5">
                    {rep.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => onUpdateReportStatus(rep.id, 'resolved')}
                        className="px-3 py-1 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-[11px] font-medium cursor-pointer transition-colors"
                      >
                        Mark resolved
                      </button>
                    )}
                    {rep.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => onUpdateReportStatus(rep.id, 'reviewed')}
                        className="px-3 py-1 rounded-full border border-[#DFE6E2] text-[11px] font-medium text-[#111815] hover:bg-[#F4F6F5] cursor-pointer"
                      >
                        Mark reviewed
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[#6B7872]">Route requests</h3>
            {sortedRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-2xl bg-[#F4F6F5] border border-[#DFE6E2] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111815] truncate">
                    {req.origin} → {req.destination}
                  </p>
                  <p className="text-[11px] text-[#6B7872]">
                    Last requested {formatShortDate(req.lastRequestedAt.slice(0, 10))}
                  </p>
                </div>
                <span className="text-xs font-bold font-mono tabular-nums text-[#008751] shrink-0">
                  {req.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CSV & GTFS EXPORT TAB */}
      {tab === 'export' && (
        <div className="space-y-4">
          <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2] space-y-3">
            <h3 className="text-sm font-bold text-[#111815]">CSV import &amp; export</h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  const csv = exportBoardingPointsCsv(boardingPoints);
                  triggerDownload(new Blob([csv], { type: 'text/csv' }), 'lagos_boarding_points.csv');
                  showToast('Exported boarding points CSV');
                }}
                className="h-10 rounded-full border border-[#DFE6E2] text-xs font-medium text-[#111815] hover:bg-[#F4F6F5] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Points CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  const csv = exportLegsCsv(legs);
                  triggerDownload(new Blob([csv], { type: 'text/csv' }), 'lagos_legs.csv');
                  showToast('Exported legs CSV');
                }}
                className="h-10 rounded-full border border-[#DFE6E2] text-xs font-medium text-[#111815] hover:bg-[#F4F6F5] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Legs CSV
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvImport}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full h-10 rounded-full bg-[#F4F6F5] text-xs font-medium text-[#111815] hover:bg-[#E6F4EE] hover:text-[#008751] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Import boarding points CSV
            </button>
          </div>

          <div className="p-4 rounded-3xl bg-white border border-[#DFE6E2] space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#111815]">GTFS feed export (verified only)</h3>
              <p className="text-xs text-[#4A5550] mt-1 leading-relaxed">
                Uses estimated headways (<span className="font-mono">frequencies.txt</span>) and marks stop times as approximate (<span className="font-mono">timepoint=0</span>).
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center p-3 rounded-2xl bg-[#F4F6F5] border border-[#EAEEEC]">
              <div>
                <p className="text-[10px] text-[#6B7872]">Stops</p>
                <p className="text-sm font-bold font-mono tabular-nums text-[#111815]">
                  {gtfsBundle.stopCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#6B7872]">Verified legs</p>
                <p className="text-sm font-bold font-mono tabular-nums text-[#008751]">
                  {gtfsBundle.verifiedLegCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#6B7872]">Excluded</p>
                <p className="text-sm font-bold font-mono tabular-nums text-[#D97706]">
                  {gtfsBundle.excludedLegCount}
                </p>
              </div>
            </div>

            {gtfsBundle.issues.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[#6B7872]">Validation checks</p>
                {gtfsBundle.issues.map((iss, i) => (
                  <p
                    key={i}
                    className={`text-[11px] px-3 py-2 rounded-xl border ${
                      iss.severity === 'error'
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-[#FFFBEB] border-amber-200 text-amber-900'
                    }`}
                  >
                    <span className="font-mono font-semibold">{iss.file}:</span> {iss.message}
                  </p>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={gtfsBundle.verifiedLegCount === 0}
              onClick={() => {
                const zip = createZipBlob(gtfsBundle.files);
                triggerDownload(zip, 'travel_buddy_gtfs.zip');
                showToast('GTFS .zip feed downloaded');
              }}
              className="w-full h-11 rounded-full bg-[#008751] text-white text-xs font-semibold hover:bg-[#006B40] disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              Download GTFS (.zip)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
