import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowUpDown,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Compass,
  Database,
  Map as MapIcon,
  Radio,
  Search,
  Shield,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ActiveLiveShare,
  BoardingPoint,
  DrivingOption,
  LatLng,
  Leg,
  LivePosition,
  PlaceOption,
  PointType,
  ReportItem,
  RoutingPriority,
  SavedRoute,
  TransitSegment,
  TravelMode,
} from './types';
import { LAGOS_SEARCH_PLACES } from './data/lagosData';
import {
  formatFareRange,
  getLegConfidence,
  haversineMeters,
  isInsideLagos,
  pointTypeLabel,
  vehicleLabel,
} from './lib/geo';
import {
  computeFallbackDrivingOptions,
  computeTransitTrip,
} from './lib/routing';
import {
  fetchOsrmDrivingRoutes,
  fetchOsrmRoadGeometry,
  fetchOsrmWalkingPath,
  reverseGeocodeFree,
} from './lib/freeRouting';
import {
  computeRouteProgress,
  createLiveTrackSession,
  loadActiveLiveShare,
  pushLiveTrackUpdate,
  saveActiveLiveShare,
  stopLiveTrackSession,
} from './lib/liveTracking';
import { getSeedState, loadAppState, saveAppState } from './lib/storage';
import { InteractiveMap } from './components/InteractiveMap';
import { PlaceSearchInput } from './components/PlaceSearchInput';
import { TripDetailPanel } from './components/TripDetailPanel';
import { ActiveNavigationView } from './components/ActiveNavigationView';
import { ReportModal } from './components/ReportModal';
import { AdminConsole } from './components/AdminConsole';
import { LiveShareModal } from './components/LiveShareModal';
import { LiveTrackerView } from './components/LiveTrackerView';
import { FieldDataHub } from './components/FieldDataHub';
import { AdminAccessGate } from './components/AdminAccessGate';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase';

type AppView = 'route' | 'stops' | 'data' | 'saved' | 'admin';

function detectAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/admin') return true;
  const params = new URLSearchParams(window.location.search);
  return params.get('admin') === '1' || params.get('admin') === 'true';
}

export default function App() {
  const [state, setState] = useState(() => loadAppState());
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => detectAdminRoute());
  const [view, setView] = useState<AppView>(() => (detectAdminRoute() ? 'admin' : 'route'));
  const [mode, setMode] = useState<TravelMode>('transit');
  const [priority, setPriority] = useState<RoutingPriority>('fewest_transfers');

  // Firebase Auth + server-verified Admin check (only grants admin UI when on /admin AND verified by /api/admin/me)
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminChecking, setAdminChecking] = useState<boolean>(() => detectAdminRoute());
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      if (cancelled) return;
      setAuthUser(nextUser);
      setAdminAuthError(null);
      if (!nextUser) {
        setIsAdmin(false);
        setAdminChecking(false);
        return;
      }
      setAdminChecking(true);
      try {
        const res = await authFetch('/api/admin/me');
        const contentType = res.headers.get('content-type') || '';
        const data = (contentType.includes('application/json') ? await res.json().catch(() => ({})) : {}) as {
          isAdmin?: boolean;
        };
        if (!cancelled) {
          setIsAdmin(Boolean(res.ok && data.isAdmin));
        }
      } catch {
        if (!cancelled) setIsAdmin(false);
      } finally {
        if (!cancelled) setAdminChecking(false);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const canUseAdmin = isAdminRoute && isAdmin;

  // Ensure regular links never stay on the 'admin' view
  useEffect(() => {
    if (!isAdminRoute && view === 'admin') {
      setView('route');
      setAdminPickMode(false);
    }
  }, [isAdminRoute, view]);

  const handleAdminSignIn = useCallback(async () => {
    setAdminAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAdminAuthError(
          `Google sign-in is not yet allowed on "${host}". Add this domain under Authentication → Settings → Authorized domains in Firebase Console.`
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setAdminAuthError('Sign-in window was closed before finishing. Please try again.');
      } else if (code === 'auth/popup-blocked') {
        setAdminAuthError('Sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else {
        setAdminAuthError(
          err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.'
        );
      }
    }
  }, []);

  const handleExitAdminRoute = useCallback(() => {
    setIsAdminRoute(false);
    setAdminPickMode(false);
    setView('route');
    try {
      const url = new URL(window.location.href);
      if (url.pathname.replace(/\/+$/, '') === '/admin') {
        url.pathname = '/';
      }
      url.searchParams.delete('admin');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history error in restricted sandboxes
    }
  }, []);

  // Persist changes locally so edits in Admin, reports, requests & saved routes survive refresh
  useEffect(() => {
    saveAppState(state);
  }, [state]);

  // Combined searchable places (live boarding points + Lagos neighborhoods + outside-Lagos guard tests)
  const searchPlaces = useMemo<PlaceOption[]>(() => {
    const bpPlaces: PlaceOption[] = state.boardingPoints
      .filter((p) => !p.archived)
      .map((p) => ({
        id: `place-${p.id}`,
        name: p.name,
        area: `${pointTypeLabel(p.type)} · ${p.localNames[0] || 'Lagos corridor'}`,
        lat: p.lat,
        lng: p.lng,
        insideLagos: isInsideLagos(p.lat, p.lng),
        source: 'boarding_point',
        boardingPointId: p.id,
      }));
    return [...bpPlaces, ...LAGOS_SEARCH_PLACES];
  }, [state.boardingPoints]);

  const [origin, setOrigin] = useState<PlaceOption | null>(
    () =>
      searchPlaces.find((p) => p.boardingPointId === 'bp-ketu') ||
      searchPlaces[0] ||
      null
  );
  const [destination, setDestination] = useState<PlaceOption | null>(
    () =>
      searchPlaces.find((p) => p.boardingPointId === 'bp-ikorodu-garage') ||
      searchPlaces[1] ||
      null
  );

  const [originError, setOriginError] = useState<string | null>(null);
  const [destError, setDestError] = useState<string | null>(null);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [showConsentPrompt, setShowConsentPrompt] = useState(false);

  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [selectedDrivingId, setSelectedDrivingId] = useState('drv-primary');
  const [activeHighlightStep, setActiveHighlightStep] = useState<number | null>(null);

  // Active step-by-step navigation state
  const [navActive, setNavActive] = useState(false);
  const [navStepIndex, setNavStepIndex] = useState(0);
  const [navCompleted, setNavCompleted] = useState(false);

  // Mobile bottom sheet expand/collapse
  const [mobileSheetExpanded, setMobileSheetExpanded] = useState(() => detectAdminRoute());

  // Report modal state
  const [reportTarget, setReportTarget] = useState<{
    type: 'leg' | 'point';
    id: string;
    label: string;
  } | null>(null);
  const [requestSentKey, setRequestSentKey] = useState<string | null>(null);

  // Admin map pick & live GPS trace state
  const [adminPickMode, setAdminPickMode] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<LatLng | null>(null);
  const [recordedTrace, setRecordedTrace] = useState<LatLng[]>([]);

  // Stops tab search & type filter state
  const [stopsSearch, setStopsSearch] = useState('');
  const [stopsTypeFilter, setStopsTypeFilter] = useState<'all' | PointType>('all');

  // Offline / online network awareness
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Floating non-intrusive toast notification
  const [appToast, setAppToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showAppToast = useCallback((msg: string) => {
    setAppToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setAppToast(null), 2600);
  }, []);
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Boundary guard validation
  const outsideLagosError =
    origin && !origin.insideLagos
      ? `${origin.name} is outside Lagos State. Trip Buddy only supports trips within Lagos.`
      : destination && !destination.insideLagos
      ? `${destination.name} is outside Lagos State. Trip Buddy only supports trips within Lagos.`
      : null;

  // Same origin & destination guard (< 60 meters apart)
  const isSamePlace =
    Boolean(origin && destination && !outsideLagosError) &&
    haversineMeters(
      { lat: origin!.lat, lng: origin!.lng },
      { lat: destination!.lat, lng: destination!.lng }
    ) < 60;

  const tripResult = useMemo(() => {
    if (!origin || !destination || outsideLagosError || isSamePlace) return null;
    return computeTransitTrip(
      origin,
      destination,
      state.boardingPoints,
      state.legs,
      priority
    );
  }, [origin, destination, outsideLagosError, isSamePlace, state.boardingPoints, state.legs, priority]);

  const fallbackDrivingOptions = useMemo(() => {
    if (!origin || !destination || outsideLagosError || isSamePlace) return [];
    return computeFallbackDrivingOptions(origin, destination);
  }, [origin, destination, outsideLagosError, isSamePlace]);

  // Live free OSRM driving routes (real Lagos street geometry, alternatives, turn-by-turn steps)
  const [liveDrivingOptions, setLiveDrivingOptions] = useState<DrivingOption[] | null>(null);
  const [drivingLoading, setDrivingLoading] = useState(false);

  useEffect(() => {
    if (!origin || !destination || outsideLagosError || isSamePlace || isOffline) {
      setLiveDrivingOptions(null);
      setDrivingLoading(false);
      return;
    }
    const controller = new AbortController();
    setDrivingLoading(true);
    fetchOsrmDrivingRoutes(
      { lat: origin.lat, lng: origin.lng },
      { lat: destination.lat, lng: destination.lng },
      controller.signal
    ).then((routes) => {
      if (controller.signal.aborted) return;
      if (routes && routes.length > 0) {
        setLiveDrivingOptions(routes);
        setSelectedDrivingId(routes[0].id);
      } else {
        setLiveDrivingOptions(null);
        setSelectedDrivingId('drv-primary');
      }
      setDrivingLoading(false);
    });
    return () => controller.abort();
  }, [origin?.lat, origin?.lng, destination?.lat, destination?.lng, outsideLagosError, isSamePlace, isOffline]);

  const drivingOptions = liveDrivingOptions ?? fallbackDrivingOptions;

  // Live free OSRM street-snapping for active transit legs & walk segments
  const [snappedLegPaths, setSnappedLegPaths] = useState<Record<string, LatLng[]>>({});
  const [snappedWalkPaths, setSnappedWalkPaths] = useState<Record<string, LatLng[]>>({});
  const attemptedSnapKeys = useMemo(() => new Set<string>(), []);

  useEffect(() => {
    if (!tripResult || tripResult.steps.length === 0) return;
    const controller = new AbortController();

    tripResult.steps.forEach((step) => {
      if (step.kind === 'leg') {
        const key = `leg:${step.leg.id}`;
        if (attemptedSnapKeys.has(key)) return;
        attemptedSnapKeys.add(key);
        fetchOsrmRoadGeometry(step.leg.path, controller.signal).then((path) => {
          if (!controller.signal.aborted && path) {
            setSnappedLegPaths((prev) => ({ ...prev, [step.leg.id]: path }));
          }
        });
      } else {
        const rawKey = `${step.fromCoords.lat.toFixed(4)},${step.fromCoords.lng.toFixed(4)}->${step.toCoords.lat.toFixed(4)},${step.toCoords.lng.toFixed(4)}`;
        const key = `walk:${rawKey}`;
        if (attemptedSnapKeys.has(key)) return;
        attemptedSnapKeys.add(key);
        fetchOsrmWalkingPath(step.fromCoords, step.toCoords, controller.signal).then((path) => {
          if (!controller.signal.aborted && path) {
            setSnappedWalkPaths((prev) => ({ ...prev, [rawKey]: path }));
          }
        });
      }
    });

    return () => controller.abort();
  }, [tripResult, attemptedSnapKeys]);

  // Live GPS tracking & real-time cross-device sharing state
  const [trackingViewId, setTrackingViewId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('track');
    } catch {
      return null;
    }
  });
  const [showLiveShareModal, setShowLiveShareModal] = useState(false);
  const [activeShare, setActiveShare] = useState<ActiveLiveShare | null>(() =>
    loadActiveLiveShare()
  );
  const [creatingShare, setCreatingShare] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  const [gpsActive, setGpsActive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [livePos, setLivePos] = useState<LivePosition | null>(null);
  const [liveTrail, setLiveTrail] = useState<LatLng[]>([]);
  const [liveFollow, setLiveFollow] = useState(true);
  const gpsWatchIdRef = useRef<number | null>(null);
  const lastPushAtRef = useRef<number>(0);
  const lastPushStatusRef = useRef<string | null>(null);

  const activeRoutePath = useMemo<LatLng[]>(() => {
    if (mode === 'drive') {
      const selected =
        drivingOptions.find((d) => d.id === selectedDrivingId) || drivingOptions[0];
      return selected?.path ?? [];
    }
    if (!tripResult || tripResult.steps.length === 0) return [];
    const pts: LatLng[] = [];
    tripResult.steps.forEach((step) => {
      if (step.kind === 'walk') {
        const rawKey = `${step.fromCoords.lat.toFixed(4)},${step.fromCoords.lng.toFixed(4)}->${step.toCoords.lat.toFixed(4)},${step.toCoords.lng.toFixed(4)}`;
        const seg = step.geometry || snappedWalkPaths[rawKey];
        if (seg && seg.length >= 2) {
          pts.push(...seg);
        } else {
          pts.push(step.fromCoords, step.toCoords);
        }
      } else {
        const snapped = snappedLegPaths[step.leg.id];
        pts.push(...(snapped && snapped.length >= 2 ? snapped : step.leg.path));
      }
    });
    return pts;
  }, [mode, drivingOptions, selectedDrivingId, tripResult, snappedLegPaths, snappedWalkPaths]);

  const liveProgress = useMemo(() => {
    if (!livePos || !destination) return null;
    return computeRouteProgress(
      livePos,
      activeRoutePath,
      { lat: destination.lat, lng: destination.lng },
      mode
    );
  }, [livePos, activeRoutePath, destination, mode]);

  const stopLiveGps = useCallback(() => {
    if (gpsWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      gpsWatchIdRef.current = null;
    }
    setGpsActive(false);
  }, []);

  const startLiveGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Live GPS is not supported by this browser.');
      return;
    }
    if (gpsWatchIdRef.current !== null) {
      setGpsActive(true);
      setLiveFollow(true);
      return;
    }
    setGpsError(null);
    setGpsActive(true);
    setLiveFollow(true);

    gpsWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const nextPos: LivePosition = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
          speedMps: Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
          timestamp: Date.now(),
        };
        setLivePos(nextPos);
        setGpsError(null);
        setLiveTrail((prev) => {
          const last = prev[prev.length - 1];
          if (!last || haversineMeters(last, nextPos) >= 6) {
            return [...prev.slice(-149), { lat: nextPos.lat, lng: nextPos.lng }];
          }
          return prev;
        });
      },
      (err) => {
        setGpsActive(false);
        gpsWatchIdRef.current = null;
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('Location permission denied. Enable location in your browser settings to share live movement.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError('GPS signal is unavailable right now. Move near an open window or try again.');
        } else {
          setGpsError('Could not lock onto your GPS signal yet. Tap to try again.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 2500, timeout: 12000 }
    );
  }, []);

  useEffect(() => {
    return () => {
      if (gpsWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      }
    };
  }, []);

  // Re-attach GPS watch if user refreshes with an active share session
  useEffect(() => {
    if (activeShare && !gpsActive && !gpsError) {
      startLiveGps();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push throttled live GPS updates to the Express/SSE tracking room whenever activeShare is live
  useEffect(() => {
    if (!activeShare || !livePos || isOffline) return;
    const now = Date.now();
    const statusChanged =
      liveProgress && liveProgress.status !== lastPushStatusRef.current;
    if (!statusChanged && now - lastPushAtRef.current < 3000) return;

    lastPushAtRef.current = now;
    lastPushStatusRef.current = liveProgress?.status ?? 'on_the_way';

    pushLiveTrackUpdate(activeShare.shareId, activeShare.ownerToken, {
      position: livePos,
      status: liveProgress?.status ?? 'on_the_way',
      distanceRemainingMeters: liveProgress?.distanceRemainingMeters ?? null,
      etaMinutes: liveProgress?.etaMinutes ?? null,
      routePath: activeRoutePath.length >= 2 ? activeRoutePath : undefined,
    })
      .then((updated) => {
        if (!updated) {
          saveActiveLiveShare(null);
          setActiveShare(null);
          showAppToast('Live tracking session ended or expired');
          return;
        }
        setActiveShare((prev) => {
          if (!prev || prev.shareId !== updated.shareId) return prev;
          const next = { ...prev, session: updated };
          saveActiveLiveShare(next);
          return next;
        });
      })
      .catch(() => {
        // Keep silent on transient mobile data drops; next GPS tick retries automatically
      });
  }, [activeShare, livePos, liveProgress, activeRoutePath, isOffline, showAppToast]);

  const handleStartLiveShare = async (travelerName: string, durationMinutes: number) => {
    if (!destination) {
      setShareError('Choose a destination before sharing your live trip.');
      return;
    }
    setCreatingShare(true);
    setShareError(null);
    if (!gpsActive) {
      startLiveGps();
    }
    try {
      const share = await createLiveTrackSession({
        travelerName,
        originName: origin?.name || 'Current location',
        destinationName: destination.name,
        destinationCoords: { lat: destination.lat, lng: destination.lng },
        mode,
        summaryText:
          mode === 'drive'
            ? drivingOptions.find((d) => d.id === selectedDrivingId)?.label || 'Drive route'
            : tripResult?.summaryText || 'Lagos trip',
        routePath: activeRoutePath,
        durationMinutes,
        initialPosition: livePos,
        status: liveProgress?.status ?? (livePos ? 'on_the_way' : 'waiting_gps'),
        distanceRemainingMeters: liveProgress?.distanceRemainingMeters ?? null,
        etaMinutes: liveProgress?.etaMinutes ?? null,
      });
      setActiveShare(share);
      lastPushAtRef.current = 0;
      lastPushStatusRef.current = null;
      showAppToast('Live tracking link ready to share');
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Could not create live tracking link.');
    } finally {
      setCreatingShare(false);
    }
  };

  const handleStopLiveShare = async () => {
    if (!activeShare) return;
    const { shareId, ownerToken } = activeShare;
    const arrived = Boolean(liveProgress?.isArrived);
    setActiveShare(null);
    saveActiveLiveShare(null);
    await stopLiveTrackSession(shareId, ownerToken, arrived);
    showAppToast('Live location sharing stopped');
  };

  const handleRecalculateFromGps = async () => {
    if (!livePos) return;
    const label = await reverseGeocodeFree(livePos.lat, livePos.lng);
    const gpsOrigin: PlaceOption = {
      id: 'gps-current',
      name: label,
      area: `${livePos.lat.toFixed(4)}, ${livePos.lng.toFixed(4)} · Lagos`,
      lat: livePos.lat,
      lng: livePos.lng,
      insideLagos: isInsideLagos(livePos.lat, livePos.lng),
      source: 'gps',
    };
    setOrigin(gpsOrigin);
    setOriginError(null);
    setLiveTrail([{ lat: livePos.lat, lng: livePos.lng }]);
    setLiveFollow(true);
    showAppToast('Route updated from your live location');
  };

  const routeKey = `${origin?.name ?? ''}->${destination?.name ?? ''}`;
  const isCurrentSaved = state.savedRoutes.some(
    (r) =>
      r.originName === origin?.name &&
      r.destinationName === destination?.name &&
      r.mode === mode
  );

  const handleSelectOrigin = (place: PlaceOption | null) => {
    setOrigin(place);
    setNavActive(false);
    setNavCompleted(false);
    setActiveHighlightStep(null);
    if (place && !isInsideLagos(place.lat, place.lng)) {
      setOriginError('This location is outside Lagos. Please pick a starting point inside Lagos.');
    } else {
      setOriginError(null);
    }
  };

  const handleSelectDestination = (place: PlaceOption | null) => {
    setDestination(place);
    setNavActive(false);
    setNavCompleted(false);
    setActiveHighlightStep(null);
    if (place && !isInsideLagos(place.lat, place.lng)) {
      setDestError('This destination is outside Lagos. State-to-state trips are not supported.');
    } else {
      setDestError(null);
    }
  };

  const handleSwap = () => {
    const prevO = origin;
    const prevD = destination;
    setOrigin(prevD);
    setDestination(prevO);
    setOriginError(
      prevD && !prevD.insideLagos ? 'Outside Lagos. Pick a starting point inside Lagos.' : null
    );
    setDestError(
      prevO && !prevO.insideLagos ? 'Outside Lagos. Pick a destination inside Lagos.' : null
    );
    setNavActive(false);
    setNavCompleted(false);
    setActiveHighlightStep(null);
  };

  // Explicit user-consent location request (per PRD rules)
  const requestBrowserLocation = () => {
    setShowConsentPrompt(false);
    if (!navigator.geolocation) {
      setLocationNotice('Location access is not supported in this browser.');
      return;
    }
    setLocationNotice('Checking your location...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        if (!isInsideLagos(latitude, longitude)) {
          setLocationNotice(
            'Your current location appears to be outside Lagos. Please search for a Lagos area instead.'
          );
          return;
        }
        const label = await reverseGeocodeFree(latitude, longitude);
        const gpsPlace: PlaceOption = {
          id: 'gps-current',
          name: label,
          area: `${latitude.toFixed(4)}, ${longitude.toFixed(4)} · Lagos`,
          lat: latitude,
          lng: longitude,
          insideLagos: true,
          source: 'gps',
        };
        setOrigin(gpsPlace);
        setOriginError(null);
        setLocationNotice(null);
      },
      () => {
        setLocationNotice('Location permission declined. Type your Lagos starting point instead.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSaveRoute = () => {
    if (!origin || !destination) return;
    if (isCurrentSaved) {
      setState((prev) => ({
        ...prev,
        savedRoutes: prev.savedRoutes.filter(
          (r) =>
            !(
              r.originName === origin.name &&
              r.destinationName === destination.name &&
              r.mode === mode
            )
        ),
      }));
      showAppToast('Removed from saved routes');
      return;
    }
    const newSaved: SavedRoute = {
      id: `sav-${Date.now()}`,
      originName: origin.name,
      destinationName: destination.name,
      originLat: origin.lat,
      originLng: origin.lng,
      destLat: destination.lat,
      destLng: destination.lng,
      mode,
      fareMin: mode === 'transit' ? tripResult?.fareMin : undefined,
      fareMax: mode === 'transit' ? tripResult?.fareMax : undefined,
      minutes:
        mode === 'drive'
          ? drivingOptions[0]?.durationMinutes ?? 20
          : tripResult?.totalMinutes ?? 20,
      vehicleLabel:
        mode === 'drive'
          ? 'Drive'
          : tripResult?.summaryText || 'Transit',
      savedAt: new Date().toISOString().slice(0, 10),
    };
    setState((prev) => ({ ...prev, savedRoutes: [newSaved, ...prev.savedRoutes] }));
    showAppToast('Route saved on this device');
  };

  const handleRequestMissingRoute = () => {
    if (!origin || !destination) return;
    setState((prev) => {
      const existing = prev.routeRequests.find(
        (r) =>
          r.origin.toLowerCase() === origin.name.toLowerCase() &&
          r.destination.toLowerCase() === destination.name.toLowerCase()
      );
      if (existing) {
        return {
          ...prev,
          routeRequests: prev.routeRequests.map((r) =>
            r.id === existing.id
              ? { ...r, count: r.count + 1, lastRequestedAt: new Date().toISOString() }
              : r
          ),
        };
      }
      return {
        ...prev,
        routeRequests: [
          {
            id: `req-${Date.now()}`,
            origin: origin.name,
            destination: destination.name,
            originCoords: { lat: origin.lat, lng: origin.lng },
            destCoords: { lat: destination.lat, lng: destination.lng },
            count: 1,
            lastRequestedAt: new Date().toISOString(),
          },
          ...prev.routeRequests,
        ],
      };
    });
    setRequestSentKey(routeKey);
    showAppToast('Route request added for review');
  };

  const handleSubmitReport = (payload: Omit<ReportItem, 'id' | 'status' | 'createdAt'>) => {
    const newReport: ReportItem = {
      ...payload,
      id: `rep-${Date.now()}`,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({ ...prev, reports: [newReport, ...prev.reports] }));
    showAppToast('Report sent — thank you for helping');
  };

  const handleQuickPreset = (originName: string, destName: string) => {
    const o = searchPlaces.find((p) => p.name === originName) || null;
    const d = searchPlaces.find((p) => p.name === destName) || null;
    setOrigin(o);
    setDestination(d);
    setOriginError(null);
    setDestError(null);
    setMode('transit');
    setView('route');
    setNavActive(false);
    setActiveHighlightStep(null);
    if (originName === 'Ketu Bus Stop' && destName === 'Agric Bus Stop') {
      setPriority('lowest_fare');
    }
  };

  const handleLoadSavedRoute = (saved: SavedRoute) => {
    const o: PlaceOption =
      searchPlaces.find((p) => p.name === saved.originName) || {
        id: `saved-o-${saved.id}`,
        name: saved.originName,
        area: 'Lagos',
        lat: saved.originLat,
        lng: saved.originLng,
        insideLagos: isInsideLagos(saved.originLat, saved.originLng),
        source: 'local',
      };
    const d: PlaceOption =
      searchPlaces.find((p) => p.name === saved.destinationName) || {
        id: `saved-d-${saved.id}`,
        name: saved.destinationName,
        area: 'Lagos',
        lat: saved.destLat,
        lng: saved.destLng,
        insideLagos: isInsideLagos(saved.destLat, saved.destLng),
        source: 'local',
      };
    setOrigin(o);
    setDestination(d);
    setOriginError(null);
    setDestError(null);
    setMode(saved.mode);
    setView('route');
    setNavActive(false);
    setNavCompleted(false);
    setActiveHighlightStep(null);
  };

  // Admin state mutations
  const handleSavePoint = (point: BoardingPoint) => {
    setState((prev) => {
      const exists = prev.boardingPoints.some((p) => p.id === point.id);
      return {
        ...prev,
        boardingPoints: exists
          ? prev.boardingPoints.map((p) => (p.id === point.id ? point : p))
          : [...prev.boardingPoints, point],
      };
    });
  };

  const handleToggleArchivePoint = (pointId: string) => {
    setState((prev) => ({
      ...prev,
      boardingPoints: prev.boardingPoints.map((p) =>
        p.id === pointId ? { ...p, archived: !p.archived } : p
      ),
    }));
  };

  const handleSaveLeg = (leg: Leg) => {
    setState((prev) => {
      const exists = prev.legs.some((l) => l.id === leg.id);
      return {
        ...prev,
        legs: exists ? prev.legs.map((l) => (l.id === leg.id ? leg : l)) : [leg, ...prev.legs],
      };
    });
  };

  const handleToggleArchiveLeg = (legId: string) => {
    setState((prev) => ({
      ...prev,
      legs: prev.legs.map((l) =>
        l.id === legId ? { ...l, archived: !l.archived } : l
      ),
    }));
  };

  const handleVerifyLeg = (
    legId: string,
    verifier: string,
    method: 'ground_ride' | 'stop_inspection' | 'photo_check'
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    setState((prev) => ({
      ...prev,
      legs: prev.legs.map((l) => {
        if (l.id !== legId) return l;
        return {
          ...l,
          verificationCount: Math.max(2, l.verificationCount + 1),
          lastVerifiedDate: today,
          verifications: [
            { id: `v-${Date.now()}`, legId, date: today, verifier, method },
            ...l.verifications,
          ],
          updatedAt: today,
        };
      }),
    }));
  };

  const handleUpdateReportStatus = (reportId: string, status: ReportItem['status']) => {
    setState((prev) => ({
      ...prev,
      reports: prev.reports.map((r) => (r.id === reportId ? { ...r, status } : r)),
    }));
  };

  const handleImportPoints = (incoming: BoardingPoint[]) => {
    setState((prev) => {
      const byId: Record<string, BoardingPoint> = {};
      for (const p of prev.boardingPoints) byId[p.id] = p;
      for (const p of incoming) byId[p.id] = p;
      return { ...prev, boardingPoints: Object.values(byId) };
    });
  };

  const handleRemoveTestData = () => {
    setState((prev) => ({
      ...prev,
      boardingPoints: prev.boardingPoints.filter((p) => !p.isTestData),
      legs: prev.legs.filter((l) => !l.isTestData),
    }));
  };

  const handleRestoreSeedData = () => {
    const seed = getSeedState();
    setState((prev) => ({
      ...prev,
      boardingPoints: seed.boardingPoints,
      legs: seed.legs,
      gtfsRoutes: seed.gtfsRoutes,
    }));
  };

  const handlePreviewTrip = (fromPointId: string, toPointId: string) => {
    const o = searchPlaces.find((p) => p.boardingPointId === fromPointId) || null;
    const d = searchPlaces.find((p) => p.boardingPointId === toPointId) || null;
    if (o && d) {
      setOrigin(o);
      setDestination(d);
      setMode('transit');
      setView('route');
      setMobileSheetExpanded(true);
    }
  };

  const openReportsCount = state.reports.filter((r) => r.status === 'open').length;

  const navItems: { id: AppView; label: string; icon: typeof Compass }[] = [
    { id: 'route', label: 'Route', icon: Compass },
    { id: 'stops', label: 'Stops', icon: MapIcon },
    { id: 'data', label: 'Data', icon: Database },
    { id: 'saved', label: 'Saved', icon: Bookmark },
    ...(canUseAdmin ? [{ id: 'admin' as AppView, label: 'Admin', icon: Shield }] : []),
  ];

  const renderPanelContent = () => {
    if (view === 'data') {
      return <FieldDataHub onNotify={showAppToast} isAdmin={canUseAdmin} />;
    }

    if (view === 'admin' && isAdminRoute) {
      if (!canUseAdmin) {
        return (
          <AdminAccessGate
            user={authUser}
            checking={adminChecking}
            isAdmin={isAdmin}
            authError={adminAuthError}
            onSignIn={handleAdminSignIn}
            onSignOut={() => void logOut()}
            onBackToApp={handleExitAdminRoute}
          />
        );
      }
      return (
        <AdminConsole
          boardingPoints={state.boardingPoints}
          legs={state.legs}
          gtfsRoutes={state.gtfsRoutes}
          reports={state.reports}
          routeRequests={state.routeRequests}
          onSavePoint={handleSavePoint}
          onToggleArchivePoint={handleToggleArchivePoint}
          onSaveLeg={handleSaveLeg}
          onToggleArchiveLeg={handleToggleArchiveLeg}
          onVerifyLeg={handleVerifyLeg}
          onUpdateReportStatus={handleUpdateReportStatus}
          onImportPoints={handleImportPoints}
          onRemoveTestData={handleRemoveTestData}
          onRestoreSeedData={handleRestoreSeedData}
          onPreviewTrip={handlePreviewTrip}
          adminPickMode={adminPickMode}
          onTogglePickMode={setAdminPickMode}
          pickedCoords={pickedCoords}
          onClearPickedCoords={() => setPickedCoords(null)}
          recordedTrace={recordedTrace}
          onUpdateRecordedTrace={setRecordedTrace}
        />
      );
    }

    if (view === 'stops') {
      const filterOptions: { id: 'all' | PointType; label: string }[] = [
        { id: 'all', label: 'All' },
        { id: 'brt_terminal', label: 'BRT' },
        { id: 'garage', label: 'Garage' },
        { id: 'bus_stop', label: 'Bus stop' },
        { id: 'keke_park', label: 'Keke' },
      ];
      const filteredPoints = state.boardingPoints.filter((p) => {
        if (p.archived) return false;
        if (stopsTypeFilter !== 'all' && p.type !== stopsTypeFilter) return false;
        const q = stopsSearch.trim().toLowerCase();
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.landmark.toLowerCase().includes(q) ||
          p.localNames.some((n) => n.toLowerCase().includes(q))
        );
      });

      return (
        <div className="space-y-3">
          <div>
            <h2 className="text-lg font-bold text-[#111815]">Lagos boarding points</h2>
            <p className="text-xs text-[#6B7872] mt-0.5">
              Tap any stop to view landmark cues and plan a route.
            </p>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#6B7872] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={stopsSearch}
              onChange={(e) => setStopsSearch(e.target.value)}
              placeholder="Search stop or landmark..."
              className="w-full h-10 pl-10 pr-9 rounded-full bg-[#F4F6F5] border border-transparent focus:border-[#008751] focus:bg-white text-sm text-[#111815] focus:outline-none"
            />
            {stopsSearch && (
              <button
                type="button"
                onClick={() => setStopsSearch('')}
                aria-label="Clear stop search"
                className="w-6 h-6 rounded-full hover:bg-[#DFE6E2] flex items-center justify-center text-[#6B7872] absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto ln-scroll pb-0.5">
            {filterOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStopsTypeFilter(opt.id)}
                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  stopsTypeFilter === opt.id
                    ? 'bg-[#008751] text-white'
                    : 'bg-[#F4F6F5] text-[#4A5550] hover:bg-[#E6F4EE] hover:text-[#008751]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {filteredPoints.length === 0 ? (
            <div className="p-5 rounded-3xl bg-[#F4F6F5] border border-[#DFE6E2] text-center space-y-1">
              <p className="text-sm font-medium text-[#111815]">No matching stops</p>
              <button
                type="button"
                onClick={() => {
                  setStopsSearch('');
                  setStopsTypeFilter('all');
                }}
                className="text-xs font-semibold text-[#008751] underline cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredPoints.map((pt) => {
                const outgoingCount = state.legs.filter(
                  (l) => !l.archived && l.fromPointId === pt.id
                ).length;
                const verifiedCount = state.legs.filter(
                  (l) =>
                    !l.archived &&
                    l.fromPointId === pt.id &&
                    getLegConfidence(l).level === 'verified'
                ).length;
                return (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => {
                      setSelectedPointId(pt.id);
                      setMobileSheetExpanded(false);
                    }}
                    className={`w-full p-3.5 rounded-2xl border text-left transition-colors cursor-pointer ${
                      selectedPointId === pt.id
                        ? 'bg-[#F1F8F5] border-[#008751]'
                        : 'bg-[#F4F6F5] border-[#DFE6E2] hover:bg-white hover:border-[#008751]/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#111815] truncate">{pt.name}</p>
                        <p className="text-[11px] text-[#6B7872] truncate mt-0.5">
                          {pointTypeLabel(pt.type)} · {pt.landmark}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[#008751] font-medium shrink-0">
                        {verifiedCount}/{outgoingCount} legs
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (view === 'saved') {
      return (
        <div className="space-y-3">
          <div>
            <h2 className="text-lg font-bold text-[#111815]">Saved on this device</h2>
            <p className="text-xs text-[#6B7872] mt-0.5">
              Quickly reopen routes without typing them again.
            </p>
          </div>
          {state.savedRoutes.length === 0 ? (
            <div className="p-6 rounded-3xl bg-[#F4F6F5] border border-[#DFE6E2] text-center">
              <p className="text-sm font-medium text-[#111815]">No saved routes yet</p>
              <p className="text-xs text-[#6B7872] mt-1">
                Plan a trip and tap the bookmark button to save it here.
              </p>
            </div>
          ) : (
            state.savedRoutes.map((route) => (
              <div
                key={route.id}
                className="p-4 rounded-3xl bg-white border border-[#DFE6E2] hover:border-[#008751]/40 transition-colors flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => handleLoadSavedRoute(route)}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <p className="text-sm font-bold text-[#111815] truncate">
                    {route.originName} → {route.destinationName}
                  </p>
                  <p className="text-xs text-[#6B7872] tabular-nums mt-0.5">
                    {route.vehicleLabel} · {route.minutes} min
                    {route.fareMin !== undefined && route.fareMax !== undefined
                      ? ` · ${formatFareRange(route.fareMin, route.fareMax)}`
                      : ''}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setState((prev) => ({
                      ...prev,
                      savedRoutes: prev.savedRoutes.filter((r) => r.id !== route.id),
                    }));
                    showAppToast('Removed from saved routes');
                  }}
                  className="text-[11px] text-[#6B7872] hover:text-red-700 cursor-pointer shrink-0"
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      );
    }

    // Default: ROUTE PLANNER & GUIDANCE VIEW
    return (
      <div className="space-y-4">
        {isOffline && (
          <div className="px-3.5 py-2 rounded-2xl bg-[#FFFBEB] border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>You&apos;re offline — saved routes and mapped stops still work.</span>
          </div>
        )}
        {/* Compact Origin / Destination Picker */}
        <div className="space-y-2 relative">
          <PlaceSearchInput
            label="Starting point"
            placeholder="Where are you starting from?"
            value={origin}
            places={searchPlaces}
            onSelect={handleSelectOrigin}
            onUseCurrentLocation={() => setShowConsentPrompt(true)}
            error={originError}
          />
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <PlaceSearchInput
                label="Destination"
                placeholder="Where in Lagos are you going?"
                value={destination}
                places={searchPlaces}
                onSelect={handleSelectDestination}
                error={destError}
              />
            </div>
            <button
              type="button"
              onClick={handleSwap}
              title="Swap origin and destination"
              aria-label="Swap origin and destination"
              className="w-11 h-12 rounded-2xl bg-[#F4F6F5] border border-transparent hover:border-[#008751]/40 hover:bg-[#E6F4EE] flex items-center justify-center text-[#008751] cursor-pointer shrink-0 transition-colors"
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Location consent banner (never grabs GPS silently) */}
        {showConsentPrompt && (
          <div className="p-3.5 rounded-2xl bg-[#F1F8F5] border border-[#008751]/25 space-y-2.5">
            <p className="text-xs text-[#111815] leading-relaxed">
              Allow location access once to set your starting point? Trip Buddy does not store your movement history.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowConsentPrompt(false)}
                className="flex-1 h-8 rounded-full border border-[#DFE6E2] bg-white text-xs font-medium text-[#4A5550] cursor-pointer hover:bg-[#F4F6F5]"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={requestBrowserLocation}
                className="flex-1 h-8 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-xs font-medium cursor-pointer transition-colors"
              >
                Allow location
              </button>
            </div>
          </div>
        )}

        {locationNotice && (
          <div className="text-xs text-[#4A5550] bg-[#F4F6F5] border border-[#DFE6E2] rounded-2xl px-3.5 py-2 flex items-center justify-between gap-2">
            <span>{locationNotice}</span>
            <button
              type="button"
              onClick={() => setLocationNotice(null)}
              aria-label="Dismiss notice"
              className="text-[#6B7872] hover:text-[#111815] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Outside Lagos Clear Guard */}
        {outsideLagosError ? (
          <div className="p-5 rounded-3xl bg-[#F4F6F5] border border-red-200 space-y-3">
            <h3 className="text-sm font-bold text-red-900">Outside Lagos coverage area</h3>
            <p className="text-xs text-red-800 leading-relaxed">{outsideLagosError}</p>
            <button
              type="button"
              onClick={() => handleQuickPreset('Ketu Bus Stop', 'Ikorodu Garage')}
              className="h-9 px-4 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              Reset to Ketu → Ikorodu
            </button>
          </div>
        ) : isSamePlace ? (
          <div className="p-5 rounded-3xl bg-[#F1F8F5] border border-[#008751]/25 space-y-3">
            <h3 className="text-sm font-bold text-[#111815]">Same starting point and destination</h3>
            <p className="text-xs text-[#4A5550] leading-relaxed">
              You&apos;re already at <strong>{origin?.name}</strong>. Pick a different destination or try one of our mapped Lagos corridors.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleQuickPreset('Ketu Bus Stop', 'Ikorodu Garage')}
                className="h-9 px-4 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                Ketu → Ikorodu
              </button>
              <button
                type="button"
                onClick={() => {
                  setDestination(null);
                  setDestError(null);
                }}
                className="h-9 px-4 rounded-full border border-[#DFE6E2] bg-white text-xs font-medium text-[#111815] hover:bg-[#F4F6F5] cursor-pointer"
              >
                Change destination
              </button>
            </div>
          </div>
        ) : navActive && tripResult && tripResult.confidence !== 'none' ? (
          <ActiveNavigationView
            trip={tripResult}
            stepIndex={navStepIndex}
            completed={navCompleted}
            onPrev={() => {
              const prev = Math.max(0, navStepIndex - 1);
              setNavStepIndex(prev);
              setActiveHighlightStep(prev);
            }}
            onNext={() => {
              if (navStepIndex >= tripResult.steps.length - 1) {
                setNavCompleted(true);
                setActiveHighlightStep(null);
              } else {
                const next = navStepIndex + 1;
                setNavStepIndex(next);
                setActiveHighlightStep(next);
              }
            }}
            onExit={() => {
              setNavActive(false);
              setNavCompleted(false);
              setActiveHighlightStep(null);
            }}
            gpsActive={gpsActive}
            gpsError={gpsError}
            livePos={livePos}
            progress={liveProgress}
            isLiveSharing={Boolean(activeShare)}
            onEnableGps={startLiveGps}
            onRecalculateFromGps={handleRecalculateFromGps}
            onShareLive={() => setShowLiveShareModal(true)}
          />
        ) : (
          <TripDetailPanel
            mode={mode}
            onModeChange={setMode}
            priority={priority}
            onPriorityChange={setPriority}
            tripResult={tripResult}
            drivingOptions={drivingOptions}
            drivingLoading={drivingLoading}
            selectedDrivingId={selectedDrivingId}
            onSelectDrivingId={setSelectedDrivingId}
            onStartNavigation={() => {
              setNavActive(true);
              setNavCompleted(false);
              setNavStepIndex(0);
              setActiveHighlightStep(0);
              setMobileSheetExpanded(true);
              if (gpsActive) {
                setLiveFollow(true);
              }
            }}
            onSaveRoute={handleSaveRoute}
            isCurrentSaved={isCurrentSaved}
            onRequestRoute={handleRequestMissingRoute}
            requestSent={requestSentKey === routeKey}
            onReportLeg={(seg: TransitSegment) =>
              setReportTarget({
                type: 'leg',
                id: seg.leg.id,
                label: `${seg.fromPoint.name} → ${seg.toPoint.name} (${vehicleLabel(seg.leg.vehicle)})`,
              })
            }
            onHighlightStep={setActiveHighlightStep}
            activeHighlightStep={activeHighlightStep}
            savedRoutes={state.savedRoutes}
            onLoadSavedRoute={handleLoadSavedRoute}
            onQuickPreset={handleQuickPreset}
            onCopiedSummary={() => showAppToast('Trip summary copied')}
            isOffline={isOffline}
            onShareLive={() => setShowLiveShareModal(true)}
            isLiveSharing={Boolean(activeShare)}
            liveViewerCount={activeShare?.session.viewerCount}
          />
        )}
      </div>
    );
  };

  // Dedicated real-time viewer screen when opening a shared ?track=<shareId> link
  if (trackingViewId) {
    return (
      <LiveTrackerView
        shareId={trackingViewId}
        isSenderPreview={Boolean(activeShare && activeShare.shareId === trackingViewId)}
        onExit={() => {
          setTrackingViewId(null);
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('track');
            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          } catch {
            // Ignore history error in restricted sandboxes
          }
        }}
      />
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-white text-[#111815] overflow-hidden flex flex-col lg:flex-row lg:p-3.5 lg:gap-4">
      {/* LEFT / MAIN INTERACTIVE MAP PANEL (matches Roam reference ~62% desktop, full-bleed mobile) */}
      <section className="relative flex-1 lg:w-[62%] lg:flex-none h-full lg:rounded-[28px] lg:border lg:border-[#DFE6E2] overflow-hidden">
        <InteractiveMap
          boardingPoints={state.boardingPoints}
          selectedPointId={selectedPointId}
          onSelectPoint={(pt) => setSelectedPointId(pt ? pt.id : null)}
          origin={origin}
          destination={destination}
          mode={mode}
          tripResult={tripResult}
          drivingOptions={drivingOptions}
          selectedDrivingId={selectedDrivingId}
          onSelectDrivingId={setSelectedDrivingId}
          snappedLegPaths={snappedLegPaths}
          snappedWalkPaths={snappedWalkPaths}
          activeStepIndex={activeHighlightStep}
          adminPickMode={adminPickMode}
          onAdminMapClick={(coords) => setPickedCoords(coords)}
          pickedCoords={pickedCoords}
          recordedTrace={recordedTrace}
          onLocateUser={() => {
            if (gpsActive && livePos) {
              setLiveFollow(true);
              showAppToast('Centered on your live GPS position');
            } else {
              setShowConsentPrompt(true);
            }
          }}
          liveUserPos={livePos}
          liveTrail={liveTrail}
          liveFollow={liveFollow}
          onDisableLiveFollow={() => setLiveFollow(false)}
          onReportPoint={(pt) =>
            setReportTarget({
              type: 'point',
              id: pt.id,
              label: pt.name,
            })
          }
          onSetPointAsOrigin={(pt) => {
            const match = searchPlaces.find((p) => p.boardingPointId === pt.id);
            if (match) handleSelectOrigin(match);
            setView('route');
            showAppToast(`Start set to ${pt.name}`);
          }}
          onSetPointAsDestination={(pt) => {
            const match = searchPlaces.find((p) => p.boardingPointId === pt.id);
            if (match) handleSelectDestination(match);
            setView('route');
            showAppToast(`Destination set to ${pt.name}`);
          }}
        />

        {/* Floating Map Top Header — echoes Roam reference minimalist chrome */}
        <header className="absolute top-3.5 left-3.5 right-3.5 z-[440] flex items-center justify-between gap-2 pointer-events-none">
          {/* Wordmark + compact Live indicator when sharing */}
          <div className="flex items-center gap-2 pointer-events-auto">
            <div className="h-10 px-4 rounded-full bg-white/95 backdrop-blur-md border border-[#DFE6E2] shadow-xs flex items-center">
              <span className="text-sm font-bold tracking-tight text-[#008751] whitespace-nowrap">
                Trip Buddy
              </span>
            </div>
            {activeShare && (
              <button
                type="button"
                onClick={() => setShowLiveShareModal(true)}
                className="h-10 px-3 rounded-full bg-[#008751] hover:bg-[#006B40] text-white shadow-xs flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
              >
                <Radio className="w-3.5 h-3.5" />
                Live
              </button>
            )}
          </div>

          {/* Centered Circular Icon Switcher (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex pointer-events-auto items-center gap-1 p-1 rounded-full bg-white/95 backdrop-blur-md border border-[#DFE6E2] shadow-xs"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView(item.id);
                    if (item.id !== 'admin') setAdminPickMode(false);
                  }}
                  title={item.label}
                  aria-label={item.label}
                  className={`h-8 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#008751] text-white'
                      : 'text-[#4A5550] hover:text-[#008751] hover:bg-[#E6F4EE]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                  {item.id === 'admin' && openReportsCount > 0 && !active && (
                    <span className="text-[10px] font-mono text-[#D97706]">{openReportsCount}</span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Compact Right Quick Action (Admin link only, once verified) */}
          {canUseAdmin ? (
            <button
              type="button"
              onClick={() => {
                setView(view === 'admin' ? 'route' : 'admin');
                setMobileSheetExpanded(true);
              }}
              aria-label="Toggle admin mode"
              className="pointer-events-auto w-10 h-10 rounded-full bg-white/95 backdrop-blur-md border border-[#DFE6E2] shadow-xs flex items-center justify-center text-[#008751] hover:bg-[#E6F4EE] cursor-pointer"
            >
              {view === 'admin' ? <Compass className="w-4 h-4" /> : <SlidersHorizontal className="w-4 h-4" />}
            </button>
          ) : (
            <div className="w-10 h-10 hidden lg:block" aria-hidden="true" />
          )}
        </header>
      </section>

      {/* RIGHT DETAIL PANEL (Desktop: crisp scrollable ~38% pure white pane) */}
      <aside className="hidden lg:flex flex-col flex-1 min-w-[380px] max-w-[520px] h-full overflow-y-auto ln-scroll px-1 pb-4">
        {renderPanelContent()}
      </aside>

      {/* MOBILE BOTTOM SHEET DRAWER (echoes Roam mobile Image 1!) */}
      <div
        className={`lg:hidden fixed left-0 right-0 bottom-0 z-[500] bg-white rounded-t-[28px] border-t border-[#DFE6E2] shadow-[0_-10px_40px_rgba(17,24,21,0.08)] flex flex-col transition-[height] duration-300 ${
          mobileSheetExpanded ? 'h-[82dvh]' : 'h-[40dvh]'
        }`}
      >
        {/* Drag / Expand Toggle Handle + Quick Nav */}
        <div className="px-4 pt-2.5 pb-2 border-b border-[#EAEEEC] shrink-0">
          <button
            type="button"
            onClick={() => setMobileSheetExpanded((prev) => !prev)}
            className="w-full flex flex-col items-center cursor-pointer pb-1"
            aria-label={mobileSheetExpanded ? 'Collapse sheet' : 'Expand sheet'}
          >
            <span className="w-10 h-1 rounded-full bg-[#C5D0CA]" />
            <div className="w-full flex items-center justify-between mt-2">
              <span className="text-xs font-semibold text-[#111815] truncate max-w-[75%]">
                {origin && destination
                  ? `${origin.name} → ${destination.name}`
                  : 'Plan a Lagos trip'}
              </span>
              <span className="flex items-center gap-1 text-[11px] font-medium text-[#008751]">
                {mobileSheetExpanded ? (
                  <>
                    Map <ChevronDown className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Details <ChevronUp className="w-3.5 h-3.5" />
                  </>
                )}
              </span>
            </div>
          </button>

          {/* Compact mobile nav switcher */}
          <div
            className={`grid ${
              canUseAdmin ? 'grid-cols-5' : 'grid-cols-4'
            } gap-1 mt-1.5 bg-[#F4F6F5] p-0.5 rounded-full`}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView(item.id);
                    if (item.id === 'admin' || item.id === 'data') setMobileSheetExpanded(true);
                  }}
                  className={`h-8 rounded-full flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    active ? 'bg-[#008751] text-white shadow-xs' : 'text-[#4A5550] hover:text-[#008751]'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto ln-scroll px-4 py-3 pb-safe">
          {renderPanelContent()}
        </div>
      </div>

      {/* Live Location Sharing Modal */}
      <LiveShareModal
        open={showLiveShareModal}
        onClose={() => setShowLiveShareModal(false)}
        destinationName={destination?.name || 'Destination'}
        originName={origin?.name || 'Current location'}
        gpsActive={gpsActive}
        gpsError={gpsError}
        livePos={livePos}
        progress={liveProgress}
        activeShare={activeShare}
        creating={creatingShare}
        shareError={shareError}
        onEnableGps={startLiveGps}
        onStartShare={handleStartLiveShare}
        onStopShare={handleStopLiveShare}
        onPreviewTracker={(shareId) => setTrackingViewId(shareId)}
        onCopiedLink={() => showAppToast('Live tracking link copied')}
      />

      {/* Report Issue Modal */}
      {reportTarget && (
        <ReportModal
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          targetLabel={reportTarget.label}
          onClose={() => setReportTarget(null)}
          onSubmit={handleSubmitReport}
        />
      )}

      {/* Subtle floating confirmation toast */}
      {appToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1200] px-4 py-2 rounded-full bg-[#111815] text-white text-xs font-medium shadow-[0_8px_24px_rgba(17,24,21,0.22)] pointer-events-none whitespace-nowrap"
        >
          {appToast}
        </div>
      )}
    </div>
  );
}
