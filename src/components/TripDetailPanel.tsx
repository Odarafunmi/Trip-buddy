import { useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Bus,
  Car,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flag,
  Footprints,
  Info,
  Navigation,
  PlusCircle,
  Radio,
  Share2,
} from 'lucide-react';
import type {
  DrivingOption,
  RoutingPriority,
  SavedRoute,
  TransitSegment,
  TravelMode,
  TripResult,
} from '../types';
import {
  addMinutesToNow,
  buildTripShareText,
  buildWhatsAppShareUrl,
  formatFareRange,
  formatShortDate,
  googleMapsDirUrl,
  vehicleLabel,
} from '../lib/geo';
import { VehicleIllustration } from './VehicleIllustration';
import { MiniRouteThumbnail } from './MiniRouteThumbnail';

interface TripDetailPanelProps {
  mode: TravelMode;
  onModeChange: (m: TravelMode) => void;
  priority: RoutingPriority;
  onPriorityChange: (p: RoutingPriority) => void;
  tripResult: TripResult | null;
  drivingOptions: DrivingOption[];
  drivingLoading?: boolean;
  selectedDrivingId: string;
  onSelectDrivingId: (id: string) => void;
  onStartNavigation: () => void;
  onSaveRoute: () => void;
  isCurrentSaved: boolean;
  onRequestRoute: () => void;
  requestSent: boolean;
  onReportLeg: (seg: TransitSegment) => void;
  onHighlightStep: (idx: number | null) => void;
  activeHighlightStep: number | null;
  savedRoutes: SavedRoute[];
  onLoadSavedRoute: (route: SavedRoute) => void;
  onQuickPreset: (originName: string, destName: string) => void;
  onCopiedSummary?: () => void;
  isOffline?: boolean;
  onShareLive?: () => void;
  isLiveSharing?: boolean;
  liveViewerCount?: number;
}

export function TripDetailPanel({
  mode,
  onModeChange,
  priority,
  onPriorityChange,
  tripResult,
  drivingOptions,
  drivingLoading,
  selectedDrivingId,
  onSelectDrivingId,
  onStartNavigation,
  onSaveRoute,
  isCurrentSaved,
  onRequestRoute,
  requestSent,
  onReportLeg,
  onHighlightStep,
  activeHighlightStep,
  savedRoutes,
  onLoadSavedRoute,
  onQuickPreset,
  onCopiedSummary,
  isOffline,
  onShareLive,
  isLiveSharing,
  liveViewerCount,
}: TripDetailPanelProps) {
  const [copied, setCopied] = useState(false);

  const firstLeg = tripResult?.steps.find((s) => s.kind === 'leg') as TransitSegment | undefined;
  const heroVehicle =
    mode === 'drive'
      ? 'drive'
      : tripResult?.confidence === 'none'
      ? 'none'
      : firstLeg?.leg.vehicle ?? 'danfo';

  const activeDriving = drivingOptions.find((d) => d.id === selectedDrivingId) || drivingOptions[0];
  const activeDriveForShare = mode === 'drive' ? activeDriving : undefined;
  const durationMinutes =
    mode === 'drive' ? activeDriving?.durationMinutes ?? 0 : tripResult?.totalMinutes ?? 0;
  const distanceKm =
    mode === 'drive' ? activeDriving?.distanceKm ?? 0 : tripResult?.totalDistanceKm ?? 0;
  const times = addMinutesToNow(durationMinutes || 0);

  const handleCopySummary = async () => {
    if (!tripResult) return;
    const text = buildTripShareText(tripResult, activeDriveForShare);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onCopiedSummary?.();
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be blocked in some iframes
    }
  };

  return (
    <div className="space-y-4">
      {/* Mode switch: Public transport vs Drive */}
      <div className="flex items-center p-1 bg-[#F4F6F5] rounded-full">
        <button
          type="button"
          onClick={() => onModeChange('transit')}
          className={`flex-1 h-9 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
            mode === 'transit'
              ? 'bg-[#008751] text-white shadow-xs'
              : 'text-[#4A5550] hover:text-[#008751]'
          }`}
        >
          <Bus className="w-3.5 h-3.5" />
          Public transport
        </button>
        <button
          type="button"
          onClick={() => onModeChange('drive')}
          className={`flex-1 h-9 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
            mode === 'drive'
              ? 'bg-[#008751] text-white shadow-xs'
              : 'text-[#4A5550] hover:text-[#008751]'
          }`}
        >
          <Car className="w-3.5 h-3.5" />
          Drive
        </button>
      </div>

      {/* Hero Vehicle Spotlight Card with subtle notch (echoes Roam reference!) */}
      <div className="bg-white rounded-[28px] border border-[#DFE6E2] overflow-hidden">
        <div className="p-5 pb-3 ln-card-notch">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#6B7872] truncate">
                {mode === 'drive'
                  ? `Road route · ${activeDriving?.trafficLabel ?? 'Moderate'} traffic`
                  : tripResult?.confidence === 'verified'
                  ? `Verified${tripResult.lastConfirmedDate ? ` · Checked ${formatShortDate(tripResult.lastConfirmedDate)}` : ''}`
                  : tripResult?.confidence === 'partial'
                  ? 'Not fully verified · Confirm fare'
                  : 'No transit data'}
                {tripResult?.hasTestData && mode === 'transit' ? ' · Test data' : ''}
              </p>
              <h2 className="text-xl font-bold text-[#111815] tracking-tight leading-snug mt-0.5 truncate">
                {mode === 'drive'
                  ? activeDriving?.label ?? 'Driving directions'
                  : tripResult?.confidence === 'none'
                  ? 'Corridor not mapped yet'
                  : tripResult?.summaryText || 'Choose origin & destination'}
              </h2>
            </div>

            {mode === 'transit' && tripResult && tripResult.confidence !== 'none' && (
              <div className="text-right shrink-0">
                <p className="text-sm font-bold text-[#008751] font-mono tabular-nums">
                  {formatFareRange(tripResult.fareMin, tripResult.fareMax)}
                </p>
                <p className="text-[11px] text-[#6B7872] tabular-nums">
                  {tripResult.vehicleCount} vehicle{tripResult.vehicleCount === 1 ? '' : 's'} ·{' '}
                  {tripResult.transferCount} transfer{tripResult.transferCount === 1 ? '' : 's'}
                </p>
              </div>
            )}
          </div>

          <div className="mt-2 flex items-center justify-center">
            <VehicleIllustration vehicle={heroVehicle} className="w-full max-w-[280px] h-28" />
          </div>

          {!tripResult && (
            <div className="mt-3 pt-3 border-t border-[#EAEEEC] space-y-2">
              <p className="text-[11px] font-medium text-[#6B7872]">
                Quick-try mapped corridors
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onQuickPreset('Ketu Bus Stop', 'Ikorodu Garage')}
                  className="px-3 py-1.5 rounded-full bg-[#F4F6F5] hover:bg-[#E6F4EE] text-xs font-medium text-[#111815] hover:text-[#008751] transition-colors cursor-pointer"
                >
                  Ketu → Ikorodu Garage
                </button>
                <button
                  type="button"
                  onClick={() => onQuickPreset('Ketu Bus Stop', 'Agric Bus Stop')}
                  className="px-3 py-1.5 rounded-full bg-[#F4F6F5] hover:bg-[#E6F4EE] text-xs font-medium text-[#111815] hover:text-[#008751] transition-colors cursor-pointer"
                >
                  Ketu → Agric
                </button>
                <button
                  type="button"
                  onClick={() => onQuickPreset('Ikorodu Garage', 'Ketu Bus Stop')}
                  className="px-3 py-1.5 rounded-full bg-[#F4F6F5] hover:bg-[#E6F4EE] text-xs font-medium text-[#111815] hover:text-[#008751] transition-colors cursor-pointer"
                >
                  Ikorodu → Ketu
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Horizontal Journey Timeline Strip (exact Roam reference rhythm in green/white/gray!) */}
        {tripResult && (
          <div className="px-5 py-4 bg-[#F4F6F5]">
            <div className="flex items-center justify-between text-xs text-[#6B7872] font-mono tabular-nums mb-1.5">
              <span>{times.startLabel}</span>
              <span className="font-semibold text-[#111815]">{durationMinutes} min</span>
              <span>{times.endLabel}</span>
            </div>

            <div className="relative flex items-center">
              <span className="w-2.5 h-2.5 rounded-full bg-[#008751] shrink-0" />
              <div className="flex-1 h-[2px] bg-[#008751] mx-1" />
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 shadow-xs ${
                  mode === 'drive'
                    ? 'bg-[#008751] text-white'
                    : firstLeg?.leg.vehicle === 'brt'
                    ? 'bg-[#1D4ED8] text-white'
                    : 'bg-[#F59E0B] text-[#111815]'
                }`}
              >
                {mode === 'drive' ? <Car className="w-4 h-4" /> : <Bus className="w-4 h-4" />}
              </div>
              <div className="flex-1 h-[2px] bg-[#008751] mx-1" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#111815] shrink-0" />
            </div>

            <div className="flex items-center justify-between text-xs mt-2 gap-2">
              <span className="font-semibold text-[#111815] truncate max-w-[38%]">
                {tripResult.origin.name}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#4A5550] shrink-0">
                {distanceKm} km
              </span>
              <span className="font-semibold text-[#111815] truncate max-w-[38%] text-right">
                {tripResult.destination.name}
              </span>
            </div>

            {/* Primary Actions */}
            <div className="flex items-center gap-2 mt-4">
              {mode === 'transit' && tripResult.confidence !== 'none' && (
                <button
                  type="button"
                  onClick={onStartNavigation}
                  className="flex-1 h-11 rounded-full bg-[#008751] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#006B40] transition-colors cursor-pointer"
                >
                  <Navigation className="w-4 h-4" />
                  Start
                </button>
              )}

              {mode === 'drive' && tripResult && (
                <a
                  href={googleMapsDirUrl(
                    { lat: tripResult.origin.lat, lng: tripResult.origin.lng },
                    { lat: tripResult.destination.lat, lng: tripResult.destination.lng },
                    'driving'
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 h-11 rounded-full bg-[#008751] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-[#006B40] transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open in Google Maps
                </a>
              )}

              {mode === 'transit' && tripResult.confidence === 'none' && (
                <div className="flex-1 flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => onModeChange('drive')}
                    className="flex-1 h-11 rounded-full bg-[#008751] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-[#006B40] transition-colors cursor-pointer whitespace-nowrap px-3"
                  >
                    <Car className="w-4 h-4 shrink-0" />
                    Drive route
                  </button>
                  <button
                    type="button"
                    onClick={onRequestRoute}
                    disabled={requestSent}
                    title={requestSent ? 'Route request recorded' : 'Request this transit corridor'}
                    className={`h-11 px-3.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                      requestSent
                        ? 'bg-[#E6F4EE] text-[#008751] border-[#008751]/30'
                        : 'bg-white text-[#111815] border-[#DFE6E2] hover:bg-[#E6F4EE] hover:text-[#008751]'
                    }`}
                  >
                    {requestSent ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        Requested
                      </>
                    ) : (
                      <>
                        <PlusCircle className="w-4 h-4" />
                        Request
                      </>
                    )}
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onSaveRoute}
                title={isCurrentSaved ? 'Remove from saved' : 'Save route'}
                aria-label={isCurrentSaved ? 'Remove from saved' : 'Save route'}
                className="w-11 h-11 rounded-full border border-[#DFE6E2] bg-white text-[#111815] flex items-center justify-center hover:bg-[#E6F4EE] hover:border-[#008751]/40 transition-colors cursor-pointer shrink-0"
              >
                {isCurrentSaved ? (
                  <BookmarkCheck className="w-4 h-4 text-[#008751]" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
              </button>

              {tripResult && (
                <>
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    title={copied ? 'Copied trip summary' : 'Copy trip summary'}
                    aria-label={copied ? 'Copied trip summary' : 'Copy trip summary'}
                    className="w-11 h-11 rounded-full border border-[#DFE6E2] bg-white text-[#111815] flex items-center justify-center hover:bg-[#E6F4EE] hover:border-[#008751]/40 transition-colors cursor-pointer shrink-0"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-[#008751]" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                  <a
                    href={buildWhatsAppShareUrl(tripResult, activeDriveForShare)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Share on WhatsApp"
                    aria-label="Share on WhatsApp"
                    className="w-11 h-11 rounded-full border border-[#DFE6E2] bg-white text-[#008751] flex items-center justify-center hover:bg-[#E6F4EE] hover:border-[#008751]/40 transition-colors shrink-0"
                  >
                    <Share2 className="w-4 h-4" />
                  </a>
                </>
              )}
            </div>

            {onShareLive && tripResult && (
              <button
                type="button"
                onClick={onShareLive}
                className={`mt-2.5 w-full h-9 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border ${
                  isLiveSharing
                    ? 'bg-[#008751] text-white border-[#008751] hover:bg-[#006B40]'
                    : 'bg-white text-[#008751] border-[#008751]/30 hover:bg-[#E6F4EE]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                {isLiveSharing
                  ? `Live sharing active${liveViewerCount ? ` · ${liveViewerCount} watching` : ''} · Manage`
                  : 'Share live location with someone'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Routing Priority Selector (Public Transport only) */}
      {mode === 'transit' && tripResult && tripResult.confidence !== 'none' && (
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-xs font-medium text-[#6B7872]">Priority</span>
          <div className="flex items-center gap-1 p-0.5 bg-[#F4F6F5] rounded-full">
            <button
              type="button"
              onClick={() => onPriorityChange('fewest_transfers')}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                priority === 'fewest_transfers'
                  ? 'bg-white text-[#008751] shadow-xs'
                  : 'text-[#4A5550] hover:text-[#111815]'
              }`}
            >
              Fewest transfers
            </button>
            <button
              type="button"
              onClick={() => onPriorityChange('lowest_fare')}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                priority === 'lowest_fare'
                  ? 'bg-white text-[#008751] shadow-xs'
                  : 'text-[#4A5550] hover:text-[#111815]'
              }`}
            >
              Lowest fare
            </button>
          </div>
        </div>
      )}

      {/* Confidence Banner — No Transit Data */}
      {mode === 'transit' && tripResult?.confidence === 'none' && (
        <div className="bg-[#F4F6F5] rounded-3xl border border-[#DFE6E2] p-4 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[#008751] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-[#111815]">
                No transit data — road path only
              </h3>
              <p className="text-xs text-[#4A5550] mt-1 leading-relaxed">
                This dashed line is <strong>not accurate for public transport</strong>. Travel Buddy
                never invents boarding stops, vehicles, or fares that have not been verified in the database.
              </p>
            </div>
          </div>
          <div className="pt-2 border-t border-[#DFE6E2] flex flex-wrap gap-2">
            <span className="text-[11px] text-[#6B7872] w-full">Try a mapped test corridor:</span>
            <button
              type="button"
              onClick={() => onQuickPreset('Ketu Bus Stop', 'Ikorodu Garage')}
              className="text-xs font-medium text-[#008751] underline underline-offset-2 cursor-pointer"
            >
              Ketu → Ikorodu Garage
            </button>
            <span className="text-[#C5D0CA]">·</span>
            <button
              type="button"
              onClick={() => onQuickPreset('Ketu Bus Stop', 'Agric Bus Stop')}
              className="text-xs font-medium text-[#008751] underline underline-offset-2 cursor-pointer"
            >
              Ketu → Agric (3-leg option)
            </button>
          </div>
        </div>
      )}

      {/* Driving Route Options + Turn-by-Turn Steps */}
      {mode === 'drive' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold text-[#6B7872]">
              Suggested road options
            </h3>
            <span className="text-[11px] text-[#6B7872]">
              {isOffline
                ? 'Offline estimate'
                : drivingLoading
                ? 'Calculating street route...'
                : activeDriving?.source === 'osrm_live'
                ? 'Live road geometry · Free map'
                : 'Estimated corridor'}
            </span>
          </div>

          {drivingOptions.map((opt) => {
            const active = opt.id === selectedDrivingId;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectDrivingId(opt.id)}
                className={`w-full text-left p-4 rounded-3xl border transition-all cursor-pointer ${
                  active
                    ? 'bg-[#F1F8F5] border-[#008751] shadow-xs'
                    : 'bg-[#F4F6F5] border-[#DFE6E2] hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 pr-2">
                    <p className="text-sm font-semibold text-[#111815] truncate">{opt.label}</p>
                    <p className="text-xs text-[#6B7872] mt-0.5 truncate">
                      {opt.trafficLabel} traffic · {opt.isPrimary ? 'Suggested fastest' : 'Alternative'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`text-sm font-bold font-mono tabular-nums ${active ? 'text-[#008751]' : 'text-[#111815]'}`}>
                      {opt.durationMinutes} min
                    </p>
                    <p className="text-[11px] text-[#6B7872] font-mono tabular-nums">
                      {opt.distanceKm} km
                    </p>
                  </div>
                </div>
              </button>
            );
          })}

          {activeDriving?.steps && activeDriving.steps.length > 0 && (
            <div className="bg-white rounded-3xl border border-[#DFE6E2] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-[#111815]">
                  Turn-by-turn directions ({activeDriving.steps.length})
                </h4>
              </div>
              <ol className="space-y-2 max-h-60 overflow-y-auto ln-scroll pr-1">
                {activeDriving.steps.map((s, idx) => (
                  <li
                    key={`${idx}-${s.instruction}`}
                    className="flex items-start justify-between gap-3 py-2 border-b border-[#EAEEEC] last:border-b-0 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[#E6F4EE] text-[#008751] font-mono text-[10px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className="text-[#111815] leading-snug">{s.instruction}</span>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[#6B7872] shrink-0">
                      {s.distanceMeters >= 1000
                        ? `${(s.distanceMeters / 1000).toFixed(1)} km`
                        : `${s.distanceMeters} m`}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <p className="text-[11px] text-[#6B7872] px-1">
            Routes use live OpenStreetMap road geometry with Lagos time-of-day traffic estimates — no API key needed. Tap Open in Google Maps for voice turn-by-turn navigation.
          </p>
        </div>
      )}

      {/* Step-by-Step Public Transport Cards */}
      {mode === 'transit' && tripResult && tripResult.steps.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold text-[#6B7872]">
              Step-by-step guide ({tripResult.steps.length})
            </h3>
            {activeHighlightStep !== null && (
              <button
                type="button"
                onClick={() => onHighlightStep(null)}
                className="text-[11px] font-medium text-[#008751] underline cursor-pointer"
              >
                Show full route
              </button>
            )}
          </div>

          {tripResult.steps.map((step, idx) => {
            const isHighlighted = activeHighlightStep === idx;

            if (step.kind === 'walk') {
              return (
                <div
                  key={`walk-${idx}`}
                  onClick={() => onHighlightStep(isHighlighted ? null : idx)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 ${
                    isHighlighted
                      ? 'bg-[#F1F8F5] border-[#008751]'
                      : 'bg-[#F4F6F5] border-[#DFE6E2] hover:bg-white'
                  }`}
                >
                  <span className="w-8 h-8 rounded-full bg-[#E6F4EE] text-[#008751] flex items-center justify-center shrink-0">
                    <Footprints className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#111815] truncate">
                      Walk to {step.toName}
                    </p>
                    <p className="text-[11px] text-[#6B7872] tabular-nums">
                      {step.distanceMeters} m · {step.minutes} min walk
                    </p>
                  </div>
                </div>
              );
            }

            const isBrt = step.leg.vehicle === 'brt';
            return (
              <div
                key={step.leg.id}
                onClick={() => onHighlightStep(isHighlighted ? null : idx)}
                className={`p-4 rounded-3xl border transition-all cursor-pointer ${
                  isHighlighted
                    ? 'bg-[#F1F8F5] border-[#008751] shadow-xs'
                    : 'bg-white border-[#DFE6E2] hover:border-[#008751]/40'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        isBrt
                          ? 'bg-[#1D4ED8] text-white'
                          : 'bg-[#F59E0B] text-[#111815]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111815] truncate">
                        {vehicleLabel(step.leg.vehicle)} · {step.fromPoint.name} → {step.toPoint.name}
                      </p>
                      <p className="text-[11px] text-[#6B7872] tabular-nums">
                        {step.leg.minutes} min · {step.confidence === 'verified' ? 'Verified' : 'Not fully verified'}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold font-mono tabular-nums text-[#008751] shrink-0">
                    {formatFareRange(step.leg.fareMin, step.leg.fareMax)}
                  </span>
                </div>

                {/* Conductor call spotlight — key real-world Lagos insight! */}
                <div className="mt-3 p-3 rounded-2xl bg-[#F4F6F5] border border-[#EAEEEC]">
                  <p className="text-[11px] font-medium text-[#6B7872]">Listen for the conductor call</p>
                  <p className="text-sm font-semibold text-[#111815] mt-0.5">
                    “{step.leg.conductorCall}”
                  </p>
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-[#4A5550]">
                  <p>
                    <span className="font-semibold text-[#111815]">Board:</span> {step.fromPoint.landmark}
                  </p>
                  <p>
                    <span className="font-semibold text-[#111815]">Get down:</span> {step.toPoint.name} — {step.toPoint.landmark}
                  </p>
                  {step.leg.notes && (
                    <p className="text-[#6B7872]">{step.leg.notes}</p>
                  )}
                  {step.fromPoint.photoUrl && (
                    <img
                      src={step.fromPoint.photoUrl}
                      alt={`${step.fromPoint.name} landmark`}
                      className="mt-2 w-full h-28 object-cover rounded-2xl border border-[#DFE6E2]"
                    />
                  )}
                </div>

                {step.confidence === 'partial' && (
                  <div className="mt-3 flex items-start gap-2 p-2.5 rounded-2xl bg-[#FFFBEB] border border-amber-200 text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <p className="text-[11px] leading-snug">{step.confidenceReason}</p>
                  </div>
                )}

                <div className="mt-3 pt-2.5 border-t border-[#EAEEEC] flex items-center justify-between text-[11px] text-[#6B7872]">
                  <span className="flex items-center gap-1">
                    {step.confidence === 'verified' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#008751]" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
                    )}
                    {step.confidence === 'verified'
                      ? `Confirmed ${formatShortDate(step.leg.lastVerifiedDate)}`
                      : 'Needs fresh check'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onReportLeg(step);
                    }}
                    className="flex items-center gap-1 text-[#6B7872] hover:text-[#008751] font-medium cursor-pointer"
                  >
                    <Flag className="w-3 h-3" />
                    Report issue
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Saved & Recent Journeys — echoes Roam reference bottom stacked cards */}
      <div className="pt-2 space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-semibold text-[#111815]">
            Saved &amp; sample corridors{' '}
            <span className="text-[#6B7872] font-normal tabular-nums">{savedRoutes.length}</span>
          </h3>
        </div>

        <div className="space-y-2">
          {savedRoutes.map((route, i) => (
            <button
              key={route.id}
              type="button"
              onClick={() => onLoadSavedRoute(route)}
              className="w-full p-3 rounded-3xl bg-white border border-[#DFE6E2] hover:border-[#008751] transition-colors flex items-center gap-3 text-left cursor-pointer"
            >
              <MiniRouteThumbnail
                variant={i}
                accent={
                  route.mode === 'drive'
                    ? '#008751'
                    : route.vehicleLabel.includes('BRT')
                    ? '#1D4ED8'
                    : '#F59E0B'
                }
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B7872] tabular-nums">
                  <span>{route.vehicleLabel}</span>
                  <span className="font-mono">{route.minutes} min</span>
                </div>
                <p className="text-sm font-semibold text-[#111815] truncate mt-0.5">
                  {route.originName} → {route.destinationName}
                </p>
                {route.fareMin !== undefined && route.fareMax !== undefined && (
                  <p className="text-xs font-mono tabular-nums text-[#008751] mt-0.5">
                    {formatFareRange(route.fareMin, route.fareMax)}
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
