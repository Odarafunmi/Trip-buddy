export type VehicleType = 'danfo' | 'korope' | 'brt' | 'keke' | 'train' | 'ferry';

export type PointType =
  | 'bus_stop'
  | 'garage'
  | 'brt_terminal'
  | 'keke_park'
  | 'train_station'
  | 'jetty'
  | 'junction';

export type ConfidenceLevel = 'verified' | 'partial' | 'none';

export type RoutingPriority = 'fewest_transfers' | 'lowest_fare';

export type TravelMode = 'transit' | 'drive';

export type VerificationStatus = 'verified' | 'single_check' | 'unverified';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface BoardingPoint {
  id: string;
  name: string;
  localNames: string[];
  lat: number;
  lng: number;
  type: PointType;
  landmark: string;
  photoUrl?: string;
  notes?: string;
  archived?: boolean;
  isTestData?: boolean;
  updatedAt: string;
}

export interface VerificationRecord {
  id: string;
  legId: string;
  date: string; // ISO date string YYYY-MM-DD
  verifier: string;
  method: 'ground_ride' | 'stop_inspection' | 'community_confirm' | 'photo_check';
  note?: string;
}

export interface GtfsRoute {
  id: string;
  shortName: string;
  longName: string;
  vehicle: VehicleType;
  headwaySeconds: number; // Estimated frequency since informal transit has no timetable
  agencyName: string;
  color: string;
}

export interface Leg {
  id: string;
  fromPointId: string;
  toPointId: string;
  vehicle: VehicleType;
  conductorCall: string;
  fareMin: number;
  fareMax: number;
  minutes: number;
  path: LatLng[];
  notes: string;
  gtfsRouteId: string;
  gtfsTripId: string;
  directionLabel: string;
  verificationCount: number;
  lastVerifiedDate?: string; // ISO date YYYY-MM-DD
  verifications: VerificationRecord[];
  archived?: boolean;
  isTestData?: boolean;
  updatedAt: string;
}

export interface ReportItem {
  id: string;
  targetType: 'leg' | 'point';
  targetId: string;
  targetLabel: string;
  type: 'wrong_fare' | 'moved_stop' | 'closed_route' | 'safety_note' | 'other';
  message: string;
  status: 'open' | 'reviewed' | 'resolved';
  createdAt: string;
}

export interface RouteRequestItem {
  id: string;
  origin: string;
  destination: string;
  originCoords?: LatLng;
  destCoords?: LatLng;
  count: number;
  lastRequestedAt: string;
}

export interface PlaceOption {
  id: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
  insideLagos: boolean;
  source: 'local' | 'boarding_point' | 'google' | 'gps';
  boardingPointId?: string;
}

export interface WalkSegment {
  kind: 'walk';
  fromName: string;
  toName: string;
  fromCoords: LatLng;
  toCoords: LatLng;
  distanceMeters: number;
  minutes: number;
  geometry?: LatLng[];
}

export interface TransitSegment {
  kind: 'leg';
  leg: Leg;
  fromPoint: BoardingPoint;
  toPoint: BoardingPoint;
  confidence: 'verified' | 'partial';
  confidenceReason: string;
}

export type TripStep = WalkSegment | TransitSegment;

export interface TripResult {
  id: string;
  origin: PlaceOption;
  destination: PlaceOption;
  priority: RoutingPriority;
  confidence: ConfidenceLevel;
  steps: TripStep[];
  vehicleCount: number;
  transferCount: number;
  fareMin: number;
  fareMax: number;
  totalMinutes: number;
  totalDistanceKm: number;
  lastConfirmedDate?: string;
  summaryText: string;
  hasTestData: boolean;
}

export interface DriveStep {
  instruction: string;
  roadName: string;
  distanceMeters: number;
  durationSeconds: number;
}

export interface DrivingOption {
  id: string;
  label: string;
  isPrimary: boolean;
  distanceKm: number;
  durationMinutes: number;
  trafficLabel: 'Light' | 'Moderate' | 'Heavy';
  via: string;
  path: LatLng[];
  steps?: DriveStep[];
  source: 'google_routes' | 'osrm_live' | 'corridor_estimate';
}

export interface SavedRoute {
  id: string;
  originName: string;
  destinationName: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  mode: TravelMode;
  fareMin?: number;
  fareMax?: number;
  minutes: number;
  vehicleLabel: string;
  savedAt: string;
}

export interface LagosNavState {
  boardingPoints: BoardingPoint[];
  legs: Leg[];
  gtfsRoutes: GtfsRoute[];
  reports: ReportItem[];
  routeRequests: RouteRequestItem[];
  savedRoutes: SavedRoute[];
}

export type LiveTrackStatus =
  | 'waiting_gps'
  | 'on_the_way'
  | 'stationary'
  | 'off_route'
  | 'arrived'
  | 'stopped'
  | 'expired';

export interface LivePosition {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number | null;
  speedMps?: number | null;
  timestamp: number;
}

export interface LiveTrackSession {
  shareId: string;
  travelerName: string;
  originName: string;
  destinationName: string;
  destinationCoords: LatLng;
  mode: TravelMode;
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

export interface ActiveLiveShare {
  shareId: string;
  ownerToken: string;
  shareUrl: string;
  session: LiveTrackSession;
}

export interface RouteProgressStats {
  distanceRemainingMeters: number;
  distanceToRouteMeters: number;
  etaMinutes: number;
  speedKmh: number;
  isOffRoute: boolean;
  isArrived: boolean;
  status: Exclude<LiveTrackStatus, 'waiting_gps' | 'stopped' | 'expired'>;
}

