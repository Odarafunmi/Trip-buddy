import type { BoardingPoint, GtfsRoute, Leg, VehicleType } from '../types';
import { getLegConfidence } from './geo';

function escapeCsv(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBoardingPointsCsv(points: BoardingPoint[]): string {
  const header = ['id', 'name', 'local_names', 'lat', 'lng', 'type', 'landmark', 'notes', 'archived'];
  const rows = points.map((p) => [
    p.id,
    p.name,
    p.localNames.join('|'),
    p.lat,
    p.lng,
    p.type,
    p.landmark,
    p.notes ?? '',
    p.archived ? 'true' : 'false',
  ]);
  return [header, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
}

export function exportLegsCsv(legs: Leg[]): string {
  const header = [
    'id',
    'from_point_id',
    'to_point_id',
    'vehicle',
    'conductor_call',
    'fare_min',
    'fare_max',
    'minutes',
    'gtfs_route_id',
    'gtfs_trip_id',
    'direction_label',
    'verification_count',
    'last_verified_date',
    'notes',
  ];
  const rows = legs.map((l) => [
    l.id,
    l.fromPointId,
    l.toPointId,
    l.vehicle,
    l.conductorCall,
    l.fareMin,
    l.fareMax,
    l.minutes,
    l.gtfsRouteId,
    l.gtfsTripId,
    l.directionLabel,
    l.verificationCount,
    l.lastVerifiedDate ?? '',
    l.notes,
  ]);
  return [header, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function importBoardingPointsCsv(csv: string): {
  points: BoardingPoint[];
  errors: string[];
} {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { points: [], errors: ['CSV needs a header row and at least one boarding point row.'] };
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idx = (k: string) => headers.indexOf(k);
  const points: BoardingPoint[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const name = cols[idx('name')]?.trim();
    const lat = Number(cols[idx('lat')]);
    const lng = Number(cols[idx('lng')]);
    if (!name || Number.isNaN(lat) || Number.isNaN(lng)) {
      errors.push(`Row ${i + 1}: missing valid name, lat, or lng.`);
      continue;
    }
    points.push({
      id: cols[idx('id')]?.trim() || `bp-csv-${Date.now()}-${i}`,
      name,
      localNames: (cols[idx('local_names')] || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean),
      lat,
      lng,
      type: (cols[idx('type')]?.trim() as BoardingPoint['type']) || 'bus_stop',
      landmark: cols[idx('landmark')]?.trim() || 'Imported landmark pending review',
      notes: cols[idx('notes')]?.trim() || '',
      archived: cols[idx('archived')]?.trim() === 'true',
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  }
  return { points, errors };
}

function gtfsRouteType(vehicle: VehicleType): number {
  switch (vehicle) {
    case 'train':
      return 2; // Rail
    case 'ferry':
      return 4; // Ferry
    case 'brt':
    case 'danfo':
    case 'korope':
    case 'keke':
    default:
      return 3; // Bus / road transit
  }
}

function formatGtfsTime(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export interface GtfsValidationIssue {
  severity: 'error' | 'warning';
  file: string;
  message: string;
}

export interface GtfsBundle {
  files: Record<string, string>;
  verifiedLegCount: number;
  excludedLegCount: number;
  stopCount: number;
  routeCount: number;
  issues: GtfsValidationIssue[];
}

/**
 * Generates a verified-only GTFS feed with approximate frequency intervals
 * suitable for informal Lagos transport (per PRD GTFS section).
 */
export function buildVerifiedGtfsBundle(
  boardingPoints: BoardingPoint[],
  legs: Leg[],
  gtfsRoutes: GtfsRoute[]
): GtfsBundle {
  const activePoints = boardingPoints.filter((p) => !p.archived);
  const pointById: Record<string, BoardingPoint> = {};
  for (const p of activePoints) pointById[p.id] = p;

  const activeLegs = legs.filter((l) => !l.archived);
  const verifiedLegs = activeLegs.filter((l) => getLegConfidence(l).level === 'verified');
  const excludedLegCount = activeLegs.length - verifiedLegs.length;

  const usedStopIds = new Set<string>();
  const usedRouteIds = new Set<string>();
  const issues: GtfsValidationIssue[] = [];

  for (const leg of verifiedLegs) {
    if (!pointById[leg.fromPointId] || !pointById[leg.toPointId]) {
      issues.push({
        severity: 'error',
        file: 'stop_times.txt',
        message: `Leg ${leg.id} references a missing or archived boarding point.`,
      });
      continue;
    }
    usedStopIds.add(leg.fromPointId);
    usedStopIds.add(leg.toPointId);
    usedRouteIds.add(leg.gtfsRouteId);
  }

  if (verifiedLegs.length === 0) {
    issues.push({
      severity: 'error',
      file: 'trips.txt',
      message: 'No verified legs found. Verify at least one leg before exporting GTFS.',
    });
  }

  if (excludedLegCount > 0) {
    issues.push({
      severity: 'warning',
      file: 'trips.txt',
      message: `${excludedLegCount} unverified or stale leg(s) excluded from this GTFS feed.`,
    });
  }

  const agencyTxt = [
    'agency_id,agency_name,agency_url,agency_timezone',
    'TRAVEL_BUDDY,Travel Buddy Verified Feed,https://travelbuddy.app,Africa/Lagos',
  ].join('\n');

  const stopsRows = Array.from(usedStopIds)
    .map((id) => pointById[id])
    .filter(Boolean)
    .map((p) => {
      if (!p.landmark) {
        issues.push({
          severity: 'warning',
          file: 'stops.txt',
          message: `Stop "${p.name}" has no landmark description.`,
        });
      }
      return [p.id, p.name, p.lat.toFixed(6), p.lng.toFixed(6), p.landmark].map(escapeCsv).join(',');
    });
  const stopsTxt = ['stop_id,stop_name,stop_lat,stop_lon,stop_desc', ...stopsRows].join('\n');

  const routeById: Record<string, GtfsRoute> = {};
  for (const r of gtfsRoutes) routeById[r.id] = r;

  const routesRows = Array.from(usedRouteIds).map((rid) => {
    const r = routeById[rid];
    const sampleLeg = verifiedLegs.find((l) => l.gtfsRouteId === rid);
    if (!r) {
      issues.push({
        severity: 'warning',
        file: 'routes.txt',
        message: `Auto-generated metadata for route ID ${rid}.`,
      });
    }
    return [
      rid,
      'LAGOS_NAV',
      r?.shortName ?? rid.toUpperCase(),
      r?.longName ?? sampleLeg?.directionLabel ?? rid,
      gtfsRouteType(r?.vehicle ?? sampleLeg?.vehicle ?? 'danfo'),
      (r?.color ?? '#F59E0B').replace('#', ''),
    ]
      .map(escapeCsv)
      .join(',');
  });
  const routesTxt = [
    'route_id,agency_id,route_short_name,route_long_name,route_type,route_color',
    ...routesRows,
  ].join('\n');

  const calendarTxt = [
    'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
    'DAILY_APPROX,1,1,1,1,1,1,1,20260101,20271231',
  ].join('\n');

  const tripsRows: string[] = [];
  const stopTimesRows: string[] = [];
  const freqRows: string[] = [];

  for (const leg of verifiedLegs) {
    const fromPt = pointById[leg.fromPointId];
    const toPt = pointById[leg.toPointId];
    if (!fromPt || !toPt) continue;

    tripsRows.push(
      [leg.gtfsRouteId, 'DAILY_APPROX', leg.gtfsTripId, leg.directionLabel || toPt.name]
        .map(escapeCsv)
        .join(',')
    );

    // timepoint=0 explicitly marks times as approximate for informal transit
    stopTimesRows.push(
      [leg.gtfsTripId, formatGtfsTime(6 * 3600), formatGtfsTime(6 * 3600), fromPt.id, 1, 0].join(',')
    );
    stopTimesRows.push(
      [
        leg.gtfsTripId,
        formatGtfsTime(6 * 3600 + leg.minutes * 60),
        formatGtfsTime(6 * 3600 + leg.minutes * 60),
        toPt.id,
        2,
        0,
      ].join(',')
    );

    const headway = routeById[leg.gtfsRouteId]?.headwaySeconds ?? 360;
    freqRows.push([leg.gtfsTripId, '05:30:00', '22:00:00', headway, 0].join(','));
  }

  const tripsTxt = ['route_id,service_id,trip_id,trip_headsign', ...tripsRows].join('\n');
  const stopTimesTxt = [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence,timepoint',
    ...stopTimesRows,
  ].join('\n');
  const frequenciesTxt = [
    'trip_id,start_time,end_time,headway_secs,exact_times',
    ...freqRows,
  ].join('\n');
  const feedInfoTxt = [
    'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version',
    `Travel Buddy,https://travelbuddy.app,en,20260101,20271231,${new Date().toISOString().slice(0, 10)}`,
  ].join('\n');

  return {
    files: {
      'agency.txt': agencyTxt,
      'stops.txt': stopsTxt,
      'routes.txt': routesTxt,
      'calendar.txt': calendarTxt,
      'trips.txt': tripsTxt,
      'stop_times.txt': stopTimesTxt,
      'frequencies.txt': frequenciesTxt,
      'feed_info.txt': feedInfoTxt,
    },
    verifiedLegCount: verifiedLegs.length,
    excludedLegCount,
    stopCount: usedStopIds.size,
    routeCount: usedRouteIds.size,
    issues,
  };
}

// CRC-32 table for valid uncompressed ZIP archive generation
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZipBlob(files: Record<string, string>): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const dataBytes = encoder.encode(content);
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // stored (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob(
    [...localParts, ...centralParts, endRecord] as unknown as BlobPart[],
    { type: 'application/zip' }
  );
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
