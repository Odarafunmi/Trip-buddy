import type {
  BoardingPoint,
  DrivingOption,
  LatLng,
  Leg,
  PlaceOption,
  RoutingPriority,
  TransitSegment,
  TripResult,
  TripStep,
  WalkSegment,
} from '../types';
import {
  estimateWalkMinutes,
  getLegConfidence,
  haversineMeters,
  polylineDistanceKm,
  vehicleLabel,
} from './geo';

const MAX_WALK_METERS = 1600; // Boarding points considered within walking reach

interface DijkstraNode {
  pointId: string;
  cost: number;
  minutes: number;
  fareMid: number;
  legs: Leg[];
}

/**
 * Finds the best public transport chain using Dijkstra's algorithm over the
 * directed transit graph. Never invents stops, vehicles, or fares.
 */
export function computeTransitTrip(
  origin: PlaceOption,
  destination: PlaceOption,
  boardingPoints: BoardingPoint[],
  legs: Leg[],
  priority: RoutingPriority
): TripResult {
  const activePoints = boardingPoints.filter((p) => !p.archived);
  const activeLegs = legs.filter((l) => !l.archived);
  const pointById: Record<string, BoardingPoint> = {};
  for (const p of activePoints) {
    pointById[p.id] = p;
  }

  // Adjacency map for directed legs only (return trip requires its own leg)
  const outgoing: Record<string, Leg[]> = {};
  for (const l of activeLegs) {
    if (!pointById[l.fromPointId] || !pointById[l.toPointId]) continue;
    if (!outgoing[l.fromPointId]) outgoing[l.fromPointId] = [];
    outgoing[l.fromPointId].push(l);
  }

  const originCandidates = activePoints
    .map((p) => ({
      point: p,
      dist: haversineMeters({ lat: origin.lat, lng: origin.lng }, { lat: p.lat, lng: p.lng }),
    }))
    .filter((x) => x.dist <= MAX_WALK_METERS)
    .sort((a, b) => a.dist - b.dist);

  const destCandidates = activePoints
    .map((p) => ({
      point: p,
      dist: haversineMeters(
        { lat: destination.lat, lng: destination.lng },
        { lat: p.lat, lng: p.lng }
      ),
    }))
    .filter((x) => x.dist <= MAX_WALK_METERS)
    .sort((a, b) => a.dist - b.dist);

  const destDistById: Record<string, number> = {};
  for (const c of destCandidates) {
    destDistById[c.point.id] = c.dist;
  }

  const buildNoDataResult = (): TripResult => {
    const straightKm = haversineMeters(
      { lat: origin.lat, lng: origin.lng },
      { lat: destination.lat, lng: destination.lng }
    ) / 1000;
    const roadKm = Math.max(0.5, straightKm * 1.28);
    const estMinutes = Math.max(8, Math.round(roadKm * 2.8));
    return {
      id: `trip-none-${origin.id}-${destination.id}`,
      origin,
      destination,
      priority,
      confidence: 'none',
      steps: [],
      vehicleCount: 0,
      transferCount: 0,
      fareMin: 0,
      fareMax: 0,
      totalMinutes: estMinutes,
      totalDistanceKm: Number(roadKm.toFixed(1)),
      summaryText: 'No verified transit legs connect these two places.',
      hasTestData: false,
    };
  };

  if (originCandidates.length === 0 || destCandidates.length === 0) {
    return buildNoDataResult();
  }

  // Dijkstra's algorithm with transfer & unverified leg penalties
  const bestCost: Record<string, number> = {};
  const queue: DijkstraNode[] = [];

  for (const oc of originCandidates) {
    const walkPenalty = oc.dist / 150;
    queue.push({
      pointId: oc.point.id,
      cost: walkPenalty,
      minutes: estimateWalkMinutes(oc.dist),
      fareMid: 0,
      legs: [],
    });
  }

  let bestSolution: {
    startPoint: BoardingPoint;
    endPoint: BoardingPoint;
    startWalkMeters: number;
    endWalkMeters: number;
    legs: Leg[];
    totalCost: number;
  } | null = null;

  const originDistById: Record<string, number> = {};
  for (const c of originCandidates) {
    originDistById[c.point.id] = c.dist;
  }

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;

    // Track if current node can walk to destination AND we boarded at least 1 leg
    if (current.legs.length > 0 && destDistById[current.pointId] !== undefined) {
      const endWalk = destDistById[current.pointId];
      const finalScore = current.cost + endWalk / 150;
      if (!bestSolution || finalScore < bestSolution.totalCost) {
        bestSolution = {
          startPoint: pointById[current.legs[0].fromPointId],
          endPoint: pointById[current.pointId],
          startWalkMeters: originDistById[current.legs[0].fromPointId] ?? 0,
          endWalkMeters: endWalk,
          legs: current.legs,
          totalCost: finalScore,
        };
      }
    }

    // Prune if worse than already best found solution
    if (bestSolution && current.cost > bestSolution.totalCost + 2) {
      continue;
    }

    // Use state key combining pointId and hop count cap so low-fare multi-leg paths can win
    const stateKey = `${current.pointId}::${current.legs.length}`;
    if (bestCost[stateKey] !== undefined && bestCost[stateKey] <= current.cost) {
      continue;
    }
    bestCost[stateKey] = current.cost;

    if (current.legs.length >= 6) continue;

    const nextLegs = outgoing[current.pointId] || [];
    for (const leg of nextLegs) {
      // Avoid cycles
      if (current.legs.some((prev) => prev.fromPointId === leg.toPointId)) {
        continue;
      }

      const conf = getLegConfidence(leg);
      const isTransfer = current.legs.length > 0;
      const fareMid = (leg.fareMin + leg.fareMax) / 2;

      let stepCost = 0;
      if (priority === 'fewest_transfers') {
        // Heavily penalize transfers so direct Ketu -> Ikorodu wins clearly
        const transferPenalty = isTransfer ? 140 : 0;
        const unverifiedPenalty = conf.level === 'partial' ? 65 : 0;
        stepCost = leg.minutes + transferPenalty + unverifiedPenalty + fareMid * 0.02;
      } else {
        // Lowest fare: minimize naira fare; slight transfer & unverified penalty
        const transferPenalty = isTransfer ? 40 : 0;
        const unverifiedPenalty = conf.level === 'partial' ? 50 : 0;
        stepCost = fareMid + leg.minutes * 1.5 + transferPenalty + unverifiedPenalty;
      }

      queue.push({
        pointId: leg.toPointId,
        cost: current.cost + stepCost,
        minutes: current.minutes + leg.minutes + (isTransfer ? 5 : 0),
        fareMid: current.fareMid + fareMid,
        legs: [...current.legs, leg],
      });
    }
  }

  if (!bestSolution) {
    return buildNoDataResult();
  }

  const steps: TripStep[] = [];
  let totalMinutes = 0;
  let totalDistanceKm = 0;
  let fareMin = 0;
  let fareMax = 0;
  let anyPartial = false;
  let oldestVerifiedDate: string | undefined;
  let hasTestData = false;

  // Opening walk segment (if meaningful)
  if (bestSolution.startWalkMeters >= 45) {
    const mins = estimateWalkMinutes(bestSolution.startWalkMeters);
    const walkStep: WalkSegment = {
      kind: 'walk',
      fromName: origin.name,
      toName: bestSolution.startPoint.name,
      fromCoords: { lat: origin.lat, lng: origin.lng },
      toCoords: { lat: bestSolution.startPoint.lat, lng: bestSolution.startPoint.lng },
      distanceMeters: Math.round(bestSolution.startWalkMeters),
      minutes: mins,
    };
    steps.push(walkStep);
    totalMinutes += mins;
    totalDistanceKm += bestSolution.startWalkMeters / 1000;
  }

  // Vehicle leg segments
  bestSolution.legs.forEach((leg, index) => {
    const fromPoint = pointById[leg.fromPointId];
    const toPoint = pointById[leg.toPointId];
    const conf = getLegConfidence(leg);
    if (conf.level === 'partial') anyPartial = true;
    if (leg.lastVerifiedDate) {
      if (!oldestVerifiedDate || leg.lastVerifiedDate < oldestVerifiedDate) {
        oldestVerifiedDate = leg.lastVerifiedDate;
      }
    }
    if (leg.isTestData || fromPoint.isTestData || toPoint.isTestData) {
      hasTestData = true;
    }
    const seg: TransitSegment = {
      kind: 'leg',
      leg,
      fromPoint,
      toPoint,
      confidence: conf.level,
      confidenceReason: conf.reason,
    };
    steps.push(seg);
    totalMinutes += leg.minutes + (index > 0 ? 4 : 0); // 4 min transfer buffer
    totalDistanceKm += polylineDistanceKm(leg.path);
    fareMin += leg.fareMin;
    fareMax += leg.fareMax;
  });

  // Closing walk segment (if meaningful)
  if (bestSolution.endWalkMeters >= 45) {
    const mins = estimateWalkMinutes(bestSolution.endWalkMeters);
    const walkStep: WalkSegment = {
      kind: 'walk',
      fromName: bestSolution.endPoint.name,
      toName: destination.name,
      fromCoords: { lat: bestSolution.endPoint.lat, lng: bestSolution.endPoint.lng },
      toCoords: { lat: destination.lat, lng: destination.lng },
      distanceMeters: Math.round(bestSolution.endWalkMeters),
      minutes: mins,
    };
    steps.push(walkStep);
    totalMinutes += mins;
    totalDistanceKm += bestSolution.endWalkMeters / 1000;
  }

  const vehicleNames = bestSolution.legs.map((l) => vehicleLabel(l.vehicle)).join(' → ');
  const transferCount = Math.max(0, bestSolution.legs.length - 1);

  return {
    id: `trip-${origin.id}-${destination.id}-${priority}-${bestSolution.legs.map((l) => l.id).join('_')}`,
    origin,
    destination,
    priority,
    confidence: anyPartial ? 'partial' : 'verified',
    steps,
    vehicleCount: bestSolution.legs.length,
    transferCount,
    fareMin,
    fareMax,
    totalMinutes,
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    lastConfirmedDate: oldestVerifiedDate,
    summaryText: vehicleNames,
    hasTestData,
  };
}

/**
 * Computes clean driving route estimates when offline or when the free OSRM
 * street routing service is temporarily unreachable.
 */
export function computeFallbackDrivingOptions(
  origin: PlaceOption,
  destination: PlaceOption
): DrivingOption[] {
  const straightMeters = haversineMeters(
    { lat: origin.lat, lng: origin.lng },
    { lat: destination.lat, lng: destination.lng }
  );
  const baseKm = Math.max(0.8, (straightMeters / 1000) * 1.28);

  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;

  const isIkoroduCorridor =
    origin.lat > 6.57 && destination.lat > 6.57 && origin.lng > 3.35 && destination.lng > 3.35;

  const primaryPath: LatLng[] = [
    { lat: origin.lat, lng: origin.lng },
    { lat: midLat + 0.004, lng: midLng - 0.002 },
    { lat: destination.lat, lng: destination.lng },
  ];

  const altPath: LatLng[] = [
    { lat: origin.lat, lng: origin.lng },
    { lat: midLat - 0.011, lng: midLng + 0.006 },
    { lat: destination.lat, lng: destination.lng },
  ];

  return [
    {
      id: 'drv-primary',
      label: isIkoroduCorridor ? 'Via Ikorodu Rd Express' : 'Suggested fastest road',
      isPrimary: true,
      distanceKm: Number(baseKm.toFixed(1)),
      durationMinutes: Math.max(6, Math.round(baseKm * 2.55)),
      trafficLabel: baseKm > 10 ? 'Moderate' : 'Light',
      via: isIkoroduCorridor ? 'Ikorodu Road / Mile 12' : 'Main arterial corridor',
      path: primaryPath,
      source: 'corridor_estimate',
    },
    {
      id: 'drv-alt',
      label: isIkoroduCorridor ? 'Via Owode service & inner bypass' : 'Alternative road route',
      isPrimary: false,
      distanceKm: Number((baseKm * 1.14).toFixed(1)),
      durationMinutes: Math.max(8, Math.round(baseKm * 3.05)),
      trafficLabel: 'Light',
      via: isIkoroduCorridor ? 'Service lane & Ogolonto bypass' : 'Secondary roads',
      path: altPath,
      source: 'corridor_estimate',
    },
  ];
}
