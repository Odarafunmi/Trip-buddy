import {
  GTFS_ROUTES,
  SEED_BOARDING_POINTS,
  SEED_LEGS,
  SEED_REPORTS,
  SEED_REQUESTS,
  SEED_SAVED_ROUTES,
} from '../data/lagosData';
import type { LagosNavState } from '../types';

const STORAGE_KEY = 'lagos_navigator_state_v1';

export function getSeedState(): LagosNavState {
  return {
    boardingPoints: SEED_BOARDING_POINTS,
    legs: SEED_LEGS,
    gtfsRoutes: GTFS_ROUTES,
    reports: SEED_REPORTS,
    routeRequests: SEED_REQUESTS,
    savedRoutes: SEED_SAVED_ROUTES,
  };
}

export function loadAppState(): LagosNavState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getSeedState();
    const parsed = JSON.parse(raw) as Partial<LagosNavState>;
    if (!Array.isArray(parsed.boardingPoints) || !Array.isArray(parsed.legs)) {
      return getSeedState();
    }
    return {
      boardingPoints: parsed.boardingPoints,
      legs: parsed.legs,
      gtfsRoutes: Array.isArray(parsed.gtfsRoutes) && parsed.gtfsRoutes.length > 0
        ? parsed.gtfsRoutes
        : GTFS_ROUTES,
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      routeRequests: Array.isArray(parsed.routeRequests) ? parsed.routeRequests : [],
      savedRoutes: Array.isArray(parsed.savedRoutes) ? parsed.savedRoutes : [],
    };
  } catch {
    return getSeedState();
  }
}

export function saveAppState(state: LagosNavState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully on restricted mobile browsers
  }
}
