import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Compass,
  Flag,
  Layers,
  LocateFixed,
  Minus,
  Plus,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import L from 'leaflet';
import type {
  BoardingPoint,
  DrivingOption,
  LatLng,
  LivePosition,
  LiveTrackSession,
  PlaceOption,
  TravelMode,
  TripResult,
} from '../types';
import { LAGOS_DEFAULT_CENTER, formatFareRange, pointTypeLabel } from '../lib/geo';
import { RouteSparkline } from './MiniRouteThumbnail';

export interface InteractiveMapProps {
  boardingPoints: BoardingPoint[];
  selectedPointId: string | null;
  onSelectPoint: (point: BoardingPoint | null) => void;
  origin: PlaceOption | null;
  destination: PlaceOption | null;
  mode: TravelMode;
  tripResult: TripResult | null;
  drivingOptions: DrivingOption[];
  selectedDrivingId: string;
  onSelectDrivingId?: (id: string) => void;
  snappedLegPaths?: Record<string, LatLng[]>;
  snappedWalkPaths?: Record<string, LatLng[]>;
  activeStepIndex: number | null;
  adminPickMode?: boolean;
  onAdminMapClick?: (coords: LatLng) => void;
  pickedCoords?: LatLng | null;
  recordedTrace?: LatLng[];
  onLocateUser: () => void;
  onReportPoint?: (point: BoardingPoint) => void;
  onSetPointAsOrigin?: (point: BoardingPoint) => void;
  onSetPointAsDestination?: (point: BoardingPoint) => void;
  liveUserPos?: LivePosition | null;
  liveTrail?: LatLng[];
  liveFollow?: boolean;
  onDisableLiveFollow?: () => void;
  remoteTracker?: LiveTrackSession | null;
}

type TileProviderKey = 'osm_de' | 'esri_street';

// Verified free, zero-API-key, zero-watermark full-color tile providers:
// - osm_de: Detailed Lagos roads, buildings, green parks, blue lagoon & street names up to zoom 19.
// - esri_street: Clean Google Maps-style cream land, blue water, green parks & orange highways.
const TILE_PROVIDERS: Record<
  TileProviderKey,
  { url: string; attribution: string; maxNativeZoom: number; label: string }
> = {
  osm_de: {
    url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxNativeZoom: 19,
    label: 'Detailed color map',
  },
  esri_street: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxNativeZoom: 16,
    label: 'Clean road map',
  },
};

function getVehicleColor(vehicle: string): string {
  switch (vehicle) {
    case 'brt':
      return '#1D4ED8';
    case 'danfo':
      return '#F59E0B';
    case 'korope':
      return '#EAB308';
    case 'keke':
      return '#D97706';
    case 'train':
      return '#008751';
    case 'ferry':
      return '#0284C7';
    default:
      return '#4A5550';
  }
}

function buildMarkerHtml(point: BoardingPoint, isSelected: boolean, isInRoute: boolean): string {
  const isHub = point.type === 'brt_terminal' || point.type === 'garage';
  const dotColor =
    point.type === 'brt_terminal'
      ? '#1D4ED8'
      : point.type === 'jetty'
      ? '#0284C7'
      : isInRoute
      ? '#F59E0B'
      : '#008751';
  const size = isSelected ? 34 : isHub ? 28 : 22;
  const ring = isSelected
    ? 'box-shadow: 0 0 0 5px rgba(0,135,81,0.28), 0 4px 12px rgba(17,24,21,0.2);'
    : 'box-shadow: 0 2px 8px rgba(17,24,21,0.2);';

  const label =
    point.type === 'brt_terminal'
      ? 'B'
      : point.type === 'garage'
      ? 'G'
      : point.type === 'keke_park'
      ? 'K'
      : point.type === 'jetty'
      ? 'F'
      : '';

  const textColor = dotColor === '#F59E0B' ? '#111815' : '#FFFFFF';

  return `<div style="width:${size}px;height:${size}px;border-radius:999px;background:${dotColor};border:2.5px solid #ffffff;display:flex;align-items:center;justify-content:center;color:${textColor};font-family:'Plus Jakarta Sans',sans-serif;font-weight:700;font-size:${
    isSelected ? '11px' : '10px'
  };${ring}transition:transform 160ms ease;cursor:pointer;">${label || '<span style="width:6px;height:6px;border-radius:99px;background:#fff;"></span>'}</div>`;
}

export function InteractiveMap(props: InteractiveMapProps) {
  const {
    boardingPoints,
    selectedPointId,
    onSelectPoint,
    origin,
    destination,
    mode,
    tripResult,
    drivingOptions,
    selectedDrivingId,
    onSelectDrivingId,
    snappedLegPaths,
    snappedWalkPaths,
    activeStepIndex,
    adminPickMode,
    onAdminMapClick,
    pickedCoords,
    recordedTrace,
    onLocateUser,
    onReportPoint,
    onSetPointAsOrigin,
    onSetPointAsDestination,
    liveUserPos,
    liveTrail,
    liveFollow,
    onDisableLiveFollow,
    remoteTracker,
  } = props;

  // Default to full-color OpenStreetMap DE tiles showing Lagos water, parks, land, buildings & roads (no API key)
  const [tileKey, setTileKey] = useState<TileProviderKey>('osm_de');
  const [layerToast, setLayerToast] = useState<string | null>(null);
  const [showLegend, setShowLegend] = useState(false);
  const [dismissedCalloutId, setDismissedCalloutId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const liveLayerRef = useRef<L.LayerGroup | null>(null);
  const trackerFittedIdRef = useRef<string | null>(null);
  const tileErrorCountRef = useRef(0);
  const failedProvidersRef = useRef<Set<TileProviderKey>>(new Set());

  const onAdminClickRef = useRef(onAdminMapClick);
  const adminModeRef = useRef(adminPickMode);
  const onSelectRef = useRef(onSelectPoint);
  const onSelectDrivingRef = useRef(onSelectDrivingId);
  const onDisableFollowRef = useRef(onDisableLiveFollow);

  onAdminClickRef.current = onAdminMapClick;
  adminModeRef.current = adminPickMode;
  onSelectRef.current = onSelectPoint;
  onSelectDrivingRef.current = onSelectDrivingId;
  onDisableFollowRef.current = onDisableLiveFollow;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [LAGOS_DEFAULT_CENTER.lat, LAGOS_DEFAULT_CENTER.lng],
      zoom: 12,
      zoomControl: false,
      attributionControl: true,
    });

    const group = L.layerGroup().addTo(map);
    const liveGroup = L.layerGroup().addTo(map);
    layerGroupRef.current = group;
    liveLayerRef.current = liveGroup;
    mapRef.current = map;

    map.on('dragstart', () => {
      onDisableFollowRef.current?.();
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (adminModeRef.current && onAdminClickRef.current) {
        onAdminClickRef.current({
          lat: Number(e.latlng.lat.toFixed(6)),
          lng: Number(e.latlng.lng.toFixed(6)),
        });
      }
    });

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(containerRef.current);
    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
      liveLayerRef.current = null;
    };
  }, []);

  // Load crisp full-color Lagos tiles (zero API key, zero watermark) with automatic fallback
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    tileErrorCountRef.current = 0;
    const cfg = TILE_PROVIDERS[tileKey];
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 19,
      maxNativeZoom: cfg.maxNativeZoom,
    }).addTo(map);

    layer.on('tileerror', () => {
      tileErrorCountRef.current += 1;
      if (tileErrorCountRef.current >= 4) {
        failedProvidersRef.current.add(tileKey);
        const altKey: TileProviderKey = tileKey === 'osm_de' ? 'esri_street' : 'osm_de';
        if (!failedProvidersRef.current.has(altKey)) {
          setTileKey(altKey);
          setLayerToast(`Switched to ${TILE_PROVIDERS[altKey].label}`);
          window.setTimeout(() => setLayerToast(null), 2400);
        }
      }
    });

    layer.bringToBack();
    tileLayerRef.current = layer;
  }, [tileKey]);

  // Draw active transit legs, driving routes, walk paths, GPS trace, and markers
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const fitCoords: [number, number][] = [];
    const activePointIds = new Set<string>();

    if (mode === 'transit' && tripResult) {
      if (tripResult.confidence === 'none' && origin && destination) {
        const fallbackRoad = drivingOptions.find((d) => d.isPrimary)?.path;
        const coords: [number, number][] =
          fallbackRoad && fallbackRoad.length >= 2
            ? fallbackRoad.map((pt) => [pt.lat, pt.lng])
            : [
                [origin.lat, origin.lng],
                [destination.lat, destination.lng],
              ];
        L.polyline(coords, {
          color: '#FFFFFF',
          weight: 8,
          opacity: 0.9,
          lineCap: 'round',
        }).addTo(group);
        L.polyline(coords, {
          color: '#6B7872',
          weight: 4,
          dashArray: '8 8',
          opacity: 0.95,
          lineCap: 'round',
        }).addTo(group);
        coords.forEach((c) => fitCoords.push(c));
      } else {
        tripResult.steps.forEach((step, idx) => {
          const isFocused = activeStepIndex === null || activeStepIndex === idx;
          if (step.kind === 'walk') {
            const walkKey = `${step.fromCoords.lat.toFixed(4)},${step.fromCoords.lng.toFixed(4)}->${step.toCoords.lat.toFixed(4)},${step.toCoords.lng.toFixed(4)}`;
            const walkGeom = step.geometry || snappedWalkPaths?.[walkKey];
            const coords: [number, number][] =
              walkGeom && walkGeom.length >= 2
                ? walkGeom.map((pt) => [pt.lat, pt.lng])
                : [
                    [step.fromCoords.lat, step.fromCoords.lng],
                    [step.toCoords.lat, step.toCoords.lng],
                  ];
            L.polyline(coords, {
              color: '#4A5550',
              weight: isFocused ? 3.5 : 2,
              dashArray: '5 6',
              opacity: isFocused ? 0.92 : 0.25,
              lineCap: 'round',
            }).addTo(group);
            if (isFocused) coords.forEach((c) => fitCoords.push(c));
          } else {
            activePointIds.add(step.fromPoint.id);
            activePointIds.add(step.toPoint.id);
            const snapped = snappedLegPaths?.[step.leg.id];
            const pathPts = snapped && snapped.length >= 2 ? snapped : step.leg.path;
            const coords: [number, number][] = pathPts.map((pt) => [pt.lat, pt.lng]);

            // Crisp white outer casing so route pops cleanly against green parks, blue water & roads
            L.polyline(coords, {
              color: '#FFFFFF',
              weight: isFocused ? 10 : 6,
              opacity: isFocused ? 0.96 : 0.4,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(group);

            L.polyline(coords, {
              color: getVehicleColor(step.leg.vehicle),
              weight: isFocused ? 5.5 : 3,
              opacity: isFocused ? 1 : 0.35,
              dashArray: step.confidence === 'partial' ? '9 7' : undefined,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(group);

            if (isFocused) coords.forEach((c) => fitCoords.push(c));
          }
        });
      }
    } else if (mode === 'drive' && drivingOptions.length > 0) {
      const ordered = [...drivingOptions].sort(
        (a, b) => (a.id === selectedDrivingId ? 1 : 0) - (b.id === selectedDrivingId ? 1 : 0)
      );
      ordered.forEach((opt) => {
        const isSelected = opt.id === selectedDrivingId;
        const coords: [number, number][] = opt.path.map((pt) => [pt.lat, pt.lng]);
        if (isSelected) {
          L.polyline(coords, {
            color: '#FFFFFF',
            weight: 10,
            opacity: 0.94,
            lineCap: 'round',
          }).addTo(group);
        }
        const poly = L.polyline(coords, {
          color: isSelected ? '#008751' : '#8A9791',
          weight: isSelected ? 5.5 : 4,
          opacity: isSelected ? 0.98 : 0.72,
          dashArray: isSelected ? undefined : '7 7',
          lineCap: 'round',
        }).addTo(group);
        poly.on('click', () => onSelectDrivingRef.current?.(opt.id));
        poly.bindTooltip(`${opt.durationMinutes} min · ${opt.distanceKm} km`, {
          sticky: true,
        });
        if (isSelected) coords.forEach((c) => fitCoords.push(c));
      });
    }

    if (recordedTrace && recordedTrace.length >= 2) {
      const coords: [number, number][] = recordedTrace.map((pt) => [pt.lat, pt.lng]);
      L.polyline(coords, {
        color: '#DC2626',
        weight: 4,
        opacity: 0.92,
      }).addTo(group);
      coords.forEach((c) => fitCoords.push(c));
    }

    boardingPoints
      .filter((p) => !p.archived)
      .forEach((point) => {
        const isSelected = selectedPointId === point.id;
        const isInRoute = activePointIds.has(point.id);
        const size = isSelected
          ? 34
          : point.type === 'brt_terminal' || point.type === 'garage'
          ? 28
          : 22;
        const icon = L.divIcon({
          className: 'ln-marker-icon',
          html: buildMarkerHtml(point, isSelected, isInRoute),
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
        const marker = L.marker([point.lat, point.lng], { icon }).addTo(group);
        marker.on('click', () => {
          if (!adminModeRef.current) {
            onSelectRef.current(point);
          }
        });
        marker.bindTooltip(point.name, {
          direction: 'top',
          offset: [0, -14],
          opacity: 0.96,
        });
      });

    if (origin && !origin.boardingPointId) {
      const icon = L.divIcon({
        className: 'ln-marker-icon',
        html: `<div style="width:24px;height:24px;border-radius:99px;background:#008751;border:2.5px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,0.28);color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;">A</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([origin.lat, origin.lng], { icon })
        .bindTooltip(origin.name, { direction: 'top', offset: [0, -12] })
        .addTo(group);
      fitCoords.push([origin.lat, origin.lng]);
    }
    if (destination && !destination.boardingPointId) {
      const icon = L.divIcon({
        className: 'ln-marker-icon',
        html: `<div style="width:24px;height:24px;border-radius:99px;background:#F59E0B;border:2.5px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,0.28);color:#111815;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;">B</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([destination.lat, destination.lng], { icon })
        .bindTooltip(destination.name, { direction: 'top', offset: [0, -12] })
        .addTo(group);
      fitCoords.push([destination.lat, destination.lng]);
    }

    if (pickedCoords) {
      const pickIcon = L.divIcon({
        className: 'ln-marker-icon',
        html: `<div style="width:20px;height:20px;border-radius:99px;background:#DC2626;border:3px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,0.3);"></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10],
      });
      L.marker([pickedCoords.lat, pickedCoords.lng], { icon: pickIcon })
        .bindTooltip('New stop pin', { direction: 'top', offset: [0, -10] })
        .addTo(group);
    }

    if (fitCoords.length >= 2) {
      try {
        const bounds = L.latLngBounds(fitCoords);
        const isMobile = window.innerWidth < 1024;
        map.fitBounds(bounds, {
          paddingTopLeft: isMobile ? [28, 68] : [56, 56],
          paddingBottomRight: isMobile
            ? [28, Math.min(340, Math.round(window.innerHeight * 0.44))]
            : [56, 56],
          maxZoom: 15,
          animate: true,
        });
      } catch {
        // Ignore invalid bounds
      }
    }
  }, [
    boardingPoints,
    selectedPointId,
    origin,
    destination,
    mode,
    tripResult,
    drivingOptions,
    selectedDrivingId,
    snappedLegPaths,
    snappedWalkPaths,
    activeStepIndex,
    pickedCoords,
    recordedTrace,
  ]);

  // Render live GPS position (commuter) OR remote shared traveler (receiver) on dedicated layer
  useEffect(() => {
    const map = mapRef.current;
    const liveGroup = liveLayerRef.current;
    if (!map || !liveGroup) return;

    liveGroup.clearLayers();

    const buildHeadingDotHtml = (color: string, heading: number | null | undefined, label?: string) => {
      const cone =
        typeof heading === 'number' && Number.isFinite(heading)
          ? `<div style="position:absolute;top:-12px;left:50%;transform:translateX(-50%) rotate(${heading}deg);transform-origin:50% 24px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:12px solid ${color};opacity:0.9;"></div>`
          : '';
      const inner = label
        ? `<span style="font-size:10px;font-weight:700;color:#fff;font-family:'Plus Jakarta Sans',sans-serif;">${label}</span>`
        : '';
      return `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">${cone}<div style="width:20px;height:20px;border-radius:999px;background:${color};border:3px solid #fff;box-shadow:0 0 0 6px rgba(0,135,81,0.2),0 3px 10px rgba(17,24,21,0.32);display:flex;align-items:center;justify-content:center;">${inner}</div></div>`;
    };

    if (remoteTracker) {
      const fitPts: [number, number][] = [];

      if (remoteTracker.routePath && remoteTracker.routePath.length >= 2) {
        const coords: [number, number][] = remoteTracker.routePath.map((pt) => [pt.lat, pt.lng]);
        L.polyline(coords, {
          color: '#FFFFFF',
          weight: 9,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(liveGroup);
        L.polyline(coords, {
          color: '#008751',
          weight: 4.5,
          opacity: 0.72,
          dashArray: '8 6',
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(liveGroup);
        coords.forEach((c) => fitPts.push(c));
      }

      if (remoteTracker.trail && remoteTracker.trail.length >= 2) {
        const trailCoords: [number, number][] = remoteTracker.trail.map((pt) => [pt.lat, pt.lng]);
        L.polyline(trailCoords, {
          color: '#008751',
          weight: 5,
          opacity: 0.96,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(liveGroup);
        trailCoords.forEach((c) => fitPts.push(c));
      }

      if (remoteTracker.destinationCoords) {
        const destIcon = L.divIcon({
          className: 'ln-marker-icon',
          html: `<div style="width:26px;height:26px;border-radius:999px;background:#F59E0B;border:2.5px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,0.28);color:#111815;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;">B</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });
        L.marker([remoteTracker.destinationCoords.lat, remoteTracker.destinationCoords.lng], {
          icon: destIcon,
        })
          .bindTooltip(remoteTracker.destinationName, { direction: 'top', offset: [0, -14] })
          .addTo(liveGroup);
        fitPts.push([remoteTracker.destinationCoords.lat, remoteTracker.destinationCoords.lng]);
      }

      if (remoteTracker.position) {
        const { lat, lng, accuracy, heading } = remoteTracker.position;
        if (accuracy && accuracy > 8 && accuracy < 1500) {
          L.circle([lat, lng], {
            radius: accuracy,
            color: '#008751',
            weight: 1,
            opacity: 0.35,
            fillColor: '#008751',
            fillOpacity: 0.1,
          }).addTo(liveGroup);
        }
        const initial = remoteTracker.travelerName.trim().slice(0, 1).toUpperCase() || 'T';
        const markerIcon = L.divIcon({
          className: 'ln-marker-icon',
          html: buildHeadingDotHtml('#008751', heading, initial),
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });
        L.marker([lat, lng], { icon: markerIcon, zIndexOffset: 900 })
          .bindTooltip(`${remoteTracker.travelerName} (Live)`, {
            direction: 'top',
            offset: [0, -16],
          })
          .addTo(liveGroup);
        fitPts.push([lat, lng]);

        if (liveFollow) {
          map.panTo([lat, lng], { animate: true });
        }
      }

      if (trackerFittedIdRef.current !== remoteTracker.shareId && fitPts.length >= 2) {
        trackerFittedIdRef.current = remoteTracker.shareId;
        try {
          const isMobile = window.innerWidth < 1024;
          map.fitBounds(L.latLngBounds(fitPts), {
            paddingTopLeft: isMobile ? [32, 72] : [64, 64],
            paddingBottomRight: isMobile
              ? [32, Math.min(360, Math.round(window.innerHeight * 0.48))]
              : [64, 64],
            maxZoom: 16,
            animate: true,
          });
        } catch {
          // Ignore invalid bounds
        }
      } else if (
        trackerFittedIdRef.current !== remoteTracker.shareId &&
        remoteTracker.position
      ) {
        trackerFittedIdRef.current = remoteTracker.shareId;
        map.setView([remoteTracker.position.lat, remoteTracker.position.lng], 15, {
          animate: true,
        });
      }
      return;
    }

    trackerFittedIdRef.current = null;

    if (liveTrail && liveTrail.length >= 2) {
      const coords: [number, number][] = liveTrail.map((pt) => [pt.lat, pt.lng]);
      L.polyline(coords, {
        color: '#2563EB',
        weight: 4,
        opacity: 0.78,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(liveGroup);
    }

    if (liveUserPos) {
      if (liveUserPos.accuracy && liveUserPos.accuracy > 8 && liveUserPos.accuracy < 1500) {
        L.circle([liveUserPos.lat, liveUserPos.lng], {
          radius: liveUserPos.accuracy,
          color: '#2563EB',
          weight: 1,
          opacity: 0.35,
          fillColor: '#2563EB',
          fillOpacity: 0.1,
        }).addTo(liveGroup);
      }
      const userIcon = L.divIcon({
        className: 'ln-marker-icon',
        html: buildHeadingDotHtml('#2563EB', liveUserPos.heading),
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([liveUserPos.lat, liveUserPos.lng], { icon: userIcon, zIndexOffset: 900 })
        .bindTooltip('You are here', { direction: 'top', offset: [0, -16] })
        .addTo(liveGroup);

      if (liveFollow) {
        map.panTo([liveUserPos.lat, liveUserPos.lng], { animate: true });
      }
    }
  }, [liveUserPos, liveTrail, liveFollow, remoteTracker]);

  useEffect(() => {
    setDismissedCalloutId(null);
  }, [selectedPointId]);

  const selectedPoint =
    boardingPoints.find((p) => p.id === selectedPointId && p.id !== dismissedCalloutId) || null;
  const activeDriving = drivingOptions.find((d) => d.id === selectedDrivingId) || drivingOptions[0];

  const distanceSummary =
    mode === 'drive' && activeDriving
      ? `${activeDriving.distanceKm} km · ${activeDriving.durationMinutes} min`
      : tripResult && tripResult.confidence !== 'none'
      ? `${tripResult.totalDistanceKm} km · ${tripResult.totalMinutes} min`
      : tripResult?.confidence === 'none'
      ? `${tripResult.totalDistanceKm} km road est.`
      : 'Ketu — Ikorodu corridor';

  const handleToggleLayer = () => {
    setTileKey((prev) => {
      const next: TileProviderKey = prev === 'osm_de' ? 'esri_street' : 'osm_de';
      setLayerToast(TILE_PROVIDERS[next].label);
      window.setTimeout(() => setLayerToast(null), 1800);
      return next;
    });
  };

  return (
    <div className="relative w-full h-full min-h-[280px] overflow-hidden bg-[#D9E8F2]">
      {/* Full-color Google Maps-style Lagos Map Canvas */}
      <div
        ref={containerRef}
        className={`w-full h-full z-0 ${adminPickMode ? 'cursor-crosshair' : ''}`}
      />

      {layerToast && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[445] bg-[#111815]/90 text-white px-3.5 py-1.5 rounded-full text-[11px] font-medium shadow-md pointer-events-none whitespace-nowrap">
          {layerToast}
        </div>
      )}

      {/* Stacked circular map controls */}
      <div className="absolute right-3.5 bottom-[43dvh] lg:bottom-5 z-[420] flex flex-col gap-2">
        <button
          type="button"
          onClick={handleToggleLayer}
          title={
            tileKey === 'osm_de'
              ? 'Switch to clean road map'
              : 'Switch to detailed color map'
          }
          aria-label="Toggle map style"
          className={`w-10 h-10 rounded-full border flex items-center justify-center shadow-sm transition-colors cursor-pointer ${
            tileKey === 'esri_street'
              ? 'bg-[#008751] border-[#008751] text-white'
              : 'bg-white/95 border-[#DFE6E2] text-[#111815] hover:bg-[#F1F8F5]'
          }`}
        >
          <Layers className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            const isMobile = window.innerWidth < 1024;
            if (isMobile) {
              mapRef.current?.setView([LAGOS_DEFAULT_CENTER.lat - 0.04, LAGOS_DEFAULT_CENTER.lng], 11, {
                animate: true,
              });
            } else {
              mapRef.current?.setView([LAGOS_DEFAULT_CENTER.lat, LAGOS_DEFAULT_CENTER.lng], 12, {
                animate: true,
              });
            }
          }}
          title="Recenter Lagos corridor"
          aria-label="Recenter Lagos corridor"
          className="w-10 h-10 rounded-full bg-white/95 border border-[#DFE6E2] text-[#111815] flex items-center justify-center shadow-sm hover:bg-[#F1F8F5] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn()}
          title="Zoom in"
          aria-label="Zoom in"
          className="w-10 h-10 rounded-full bg-white/95 border border-[#DFE6E2] text-[#111815] flex items-center justify-center shadow-sm hover:bg-[#F1F8F5] transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut()}
          title="Zoom out"
          aria-label="Zoom out"
          className="w-10 h-10 rounded-full bg-white/95 border border-[#DFE6E2] text-[#111815] flex items-center justify-center shadow-sm hover:bg-[#F1F8F5] transition-colors cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onLocateUser}
          title="Use my location"
          aria-label="Use my location"
          className="w-10 h-10 rounded-full bg-[#008751] text-white flex items-center justify-center shadow-sm hover:bg-[#006B40] transition-colors cursor-pointer"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      {/* Admin pick banner */}
      {adminPickMode && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[450] bg-[#008751] text-white px-4 py-2 rounded-full text-xs font-medium shadow-md whitespace-nowrap">
          Tap anywhere on the Lagos map to place a boarding point
        </div>
      )}

      {/* Selected stop callout card — Desktop AND compact Mobile overlay above sheet! */}
      {selectedPoint && !adminPickMode && (
        <div className="absolute left-3.5 right-16 bottom-[42dvh] lg:right-auto lg:bottom-auto lg:top-24 lg:left-6 z-[460] lg:w-[300px] bg-white rounded-3xl border border-[#DFE6E2] shadow-[0_12px_36px_rgba(17,24,21,0.14)] p-3.5 lg:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#008751]">
                {pointTypeLabel(selectedPoint.type)}
                {selectedPoint.isTestData ? ' · Test data' : ''}
              </p>
              <h3 className="text-sm lg:text-base font-semibold text-[#111815] leading-snug mt-0.5 truncate">
                {selectedPoint.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setDismissedCalloutId(selectedPoint.id);
                onSelectPoint(null);
              }}
              aria-label="Close stop card"
              className="w-7 h-7 rounded-full border border-[#DFE6E2] flex items-center justify-center text-[#4A5550] hover:bg-[#F4F6F5] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-xs text-[#4A5550] mt-1.5 leading-relaxed line-clamp-2 lg:line-clamp-none">
            {selectedPoint.landmark}
          </p>

          {selectedPoint.localNames.length > 0 && (
            <p className="hidden lg:block text-[11px] text-[#6B7872] mt-1.5">
              Also called: {selectedPoint.localNames.join(', ')}
            </p>
          )}

          {selectedPoint.photoUrl && (
            <img
              src={selectedPoint.photoUrl}
              alt={`${selectedPoint.name} landmark`}
              referrerPolicy="no-referrer"
              className="hidden lg:block w-full h-24 object-cover rounded-2xl mt-3 border border-[#DFE6E2]"
            />
          )}

          <div className="hidden lg:flex items-center justify-between mt-3 pt-3 border-t border-[#EAEEEC]">
            <RouteSparkline color="#008751" />
            <span className="text-[11px] font-mono tabular-nums text-[#6B7872]">
              {selectedPoint.lat.toFixed(4)}, {selectedPoint.lng.toFixed(4)}
            </span>
          </div>

          <div className="flex items-center gap-2 mt-2.5 lg:mt-3">
            {onSetPointAsOrigin && (
              <button
                type="button"
                onClick={() => {
                  onSetPointAsOrigin(selectedPoint);
                  setDismissedCalloutId(selectedPoint.id);
                }}
                className="flex-1 h-8 lg:h-9 rounded-full border border-[#DFE6E2] text-xs font-medium text-[#111815] hover:bg-[#F4F6F5] transition-colors cursor-pointer"
              >
                Start here
              </button>
            )}
            {onSetPointAsDestination && (
              <button
                type="button"
                onClick={() => {
                  onSetPointAsDestination(selectedPoint);
                  setDismissedCalloutId(selectedPoint.id);
                }}
                className="flex-1 h-8 lg:h-9 rounded-full bg-[#008751] text-white text-xs font-medium hover:bg-[#006B40] transition-colors cursor-pointer"
              >
                Go here
              </button>
            )}
          </div>

          {onReportPoint && (
            <button
              type="button"
              onClick={() => onReportPoint(selectedPoint)}
              className="mt-1.5 lg:mt-2 w-full flex items-center justify-center gap-1 text-[11px] text-[#6B7872] hover:text-[#008751] py-0.5 lg:py-1 cursor-pointer"
            >
              <Flag className="w-3 h-3" />
              Report stop issue
              <ChevronRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Subtle warning/verified badge on map */}
      {!adminPickMode && mode === 'transit' && tripResult && tripResult.confidence === 'partial' && (
        <div className="hidden lg:flex items-center gap-2.5 absolute bottom-16 left-5 z-[420] bg-white/95 backdrop-blur-md border border-amber-200 rounded-2xl px-3.5 py-2.5 shadow-sm max-w-[300px]">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
          <p className="text-xs text-[#111815] leading-snug">
            <span className="font-semibold">Not fully verified.</span> One or more legs need a fresh fare check.
          </p>
        </div>
      )}

      {!adminPickMode && mode === 'transit' && tripResult && tripResult.confidence === 'verified' && (
        <div className="hidden lg:flex items-center gap-2 absolute bottom-16 left-5 z-[420] bg-white/95 backdrop-blur-md border border-[#CBE4D8] rounded-2xl px-3.5 py-2 shadow-sm">
          <CheckCircle2 className="w-4 h-4 text-[#008751] shrink-0" />
          <span className="text-xs font-medium text-[#111815]">
            Verified · {tripResult.summaryText} · {formatFareRange(tripResult.fareMin, tripResult.fareMax)}
          </span>
        </div>
      )}

      {/* Bottom-left distance pill + collapsible route color legend */}
      <div className="hidden lg:flex items-center gap-2 absolute bottom-5 left-5 z-[420]">
        <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md border border-[#DFE6E2] rounded-full px-3.5 py-1.5 shadow-sm">
          <Compass className="w-3.5 h-3.5 text-[#008751]" />
          <span className="text-xs font-semibold text-[#111815] tabular-nums">{distanceSummary}</span>
          {tripResult && tripResult.confidence !== 'none' && mode === 'transit' && (
            <span className="text-xs text-[#6B7872]">
              · {tripResult.vehicleCount} {tripResult.vehicleCount === 1 ? 'vehicle' : 'vehicles'}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowLegend((v) => !v)}
          className="bg-white/95 backdrop-blur-md border border-[#DFE6E2] rounded-full px-3 py-1.5 text-[11px] font-medium text-[#4A5550] hover:text-[#008751] shadow-sm cursor-pointer"
        >
          {showLegend ? 'Hide key' : 'Map key'}
        </button>

        {showLegend && (
          <div className="flex items-center gap-3 bg-white/95 backdrop-blur-md border border-[#DFE6E2] rounded-full px-3.5 py-1.5 text-[11px] text-[#4A5550] shadow-sm">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-full bg-[#008751]" /> Drive
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-full bg-[#1D4ED8]" /> BRT
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-full bg-[#F59E0B]" /> Danfo/Keke
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0 border-t-2 border-dashed border-[#4A5550]" /> Walk
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
