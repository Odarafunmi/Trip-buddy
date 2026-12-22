import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Footprints,
  LocateFixed,
  Radio,
  RefreshCw,
  X,
} from 'lucide-react';
import type { LivePosition, RouteProgressStats, TripResult } from '../types';
import { formatFareRange, vehicleLabel } from '../lib/geo';
import { formatDistanceShort, liveStatusMeta } from '../lib/liveTracking';
import { VehicleIllustration } from './VehicleIllustration';

interface ActiveNavigationViewProps {
  trip: TripResult;
  stepIndex: number;
  completed: boolean;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
  gpsActive?: boolean;
  gpsError?: string | null;
  livePos?: LivePosition | null;
  progress?: RouteProgressStats | null;
  isLiveSharing?: boolean;
  onEnableGps?: () => void;
  onRecalculateFromGps?: () => void;
  onShareLive?: () => void;
}

export function ActiveNavigationView({
  trip,
  stepIndex,
  completed,
  onPrev,
  onNext,
  onExit,
  gpsActive,
  gpsError,
  livePos,
  progress,
  isLiveSharing,
  onEnableGps,
  onRecalculateFromGps,
  onShareLive,
}: ActiveNavigationViewProps) {
  if (completed) {
    return (
      <div className="bg-white rounded-[28px] border border-[#DFE6E2] overflow-hidden">
        <div className="p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#E6F4EE] text-[#008751] mx-auto flex items-center justify-center">
            <Check className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-[#111815]">Trip complete</h2>
            <p className="text-sm text-[#4A5550] mt-1">
              You arrived at {trip.destination.name}
            </p>
          </div>
          <div className="flex items-center justify-center gap-6 py-3 border-y border-[#EAEEEC] text-xs font-mono tabular-nums">
            <div>
              <p className="text-[#6B7872] font-sans">Duration</p>
              <p className="text-sm font-bold text-[#111815] mt-0.5">{trip.totalMinutes} min</p>
            </div>
            <div>
              <p className="text-[#6B7872] font-sans">Fare range</p>
              <p className="text-sm font-bold text-[#111815] mt-0.5">
                {formatFareRange(trip.fareMin, trip.fareMax)}
              </p>
            </div>
            <div>
              <p className="text-[#6B7872] font-sans">Distance</p>
              <p className="text-sm font-bold text-[#111815] mt-0.5">{trip.totalDistanceKm} km</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="w-full h-11 rounded-full bg-[#008751] text-white text-sm font-semibold hover:bg-[#006B40] transition-colors cursor-pointer"
          >
            Plan another trip
          </button>
        </div>
      </div>
    );
  }

  const step = trip.steps[stepIndex];
  const isLast = stepIndex >= trip.steps.length - 1;
  const pct = Math.round(((stepIndex + 1) / trip.steps.length) * 100);

  return (
    <div className="bg-white rounded-[28px] border border-[#008751] overflow-hidden shadow-[0_12px_36px_rgba(0,135,81,0.1)]">
      <div className="px-5 pt-4 pb-3 border-b border-[#EAEEEC] flex items-center justify-between">
        <div>
          <p className="text-[11px] font-medium text-[#008751] tabular-nums">
            Step {stepIndex + 1} of {trip.steps.length} · Guiding trip
          </p>
          <p className="text-xs font-semibold text-[#111815] truncate max-w-[230px]">
            {trip.origin.name} → {trip.destination.name}
          </p>
        </div>
        <button
          type="button"
          onClick={onExit}
          aria-label="Exit navigation"
          className="w-8 h-8 rounded-full border border-[#DFE6E2] flex items-center justify-center text-[#4A5550] hover:bg-[#F4F6F5] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Slim Nigerian green progress track */}
      <div className="h-1.5 bg-[#E6F4EE]">
        <div
          className="h-full bg-[#008751] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Google Maps-style Live GPS Feed Strip */}
      <div className="px-4 pt-3">
        {gpsActive && progress ? (
          <div
            className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
              progress.isOffRoute
                ? 'bg-[#FFFBEB] border-amber-200 text-amber-900'
                : 'bg-[#F1F8F5] border-[#008751]/25 text-[#111815]'
            }`}
          >
            <div className="min-w-0">
              <p className="font-semibold flex items-center gap-1.5">
                <LocateFixed
                  className={`w-3.5 h-3.5 shrink-0 ${
                    progress.isOffRoute ? 'text-amber-700' : 'text-[#008751]'
                  }`}
                />
                {liveStatusMeta(progress.status).label}
                {progress.speedKmh > 2 ? ` · ${progress.speedKmh} km/h` : ''}
              </p>
              <p className="text-[11px] opacity-80 tabular-nums mt-0.5">
                {formatDistanceShort(progress.distanceRemainingMeters)} left · ETA ~{progress.etaMinutes} min
              </p>
            </div>
            {progress.isOffRoute && onRecalculateFromGps && (
              <button
                type="button"
                onClick={onRecalculateFromGps}
                className="h-8 px-3 rounded-full bg-amber-600 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                Reroute
              </button>
            )}
          </div>
        ) : (
          <div className="p-3 rounded-2xl bg-[#F4F6F5] border border-[#DFE6E2] flex items-center justify-between gap-2 text-xs">
            <span className="text-[#4A5550] leading-snug min-w-0">
              {gpsError
                ? gpsError
                : gpsActive && !livePos
                ? 'Finding your live GPS signal...'
                : 'Turn on live location for real-time movement & off-route alerts.'}
            </span>
            {!gpsActive && onEnableGps && (
              <button
                type="button"
                onClick={onEnableGps}
                className="h-8 px-3 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-[11px] font-semibold cursor-pointer shrink-0 whitespace-nowrap"
              >
                Enable GPS
              </button>
            )}
          </div>
        )}
      </div>

      <div className="p-5 space-y-4">
        {step.kind === 'walk' ? (
          <>
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-full bg-[#E6F4EE] text-[#008751] flex items-center justify-center shrink-0">
                <Footprints className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-lg font-bold text-[#111815]">Walk to {step.toName}</h2>
                <p className="text-xs text-[#6B7872] tabular-nums">
                  {step.distanceMeters} m · about {step.minutes} min
                </p>
              </div>
            </div>
            <VehicleIllustration vehicle="walk" className="w-full h-24" />
            <p className="text-sm text-[#4A5550] leading-relaxed">
              Head straight from <strong>{step.fromName}</strong> to reach the{' '}
              <strong>{step.toName}</strong> boarding point.
            </p>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-[#6B7872]">Board {vehicleLabel(step.leg.vehicle)}</p>
                <h2 className="text-lg font-bold text-[#111815] leading-snug">
                  {step.fromPoint.name} → {step.toPoint.name}
                </h2>
              </div>
              <span className="text-sm font-bold font-mono tabular-nums text-[#008751] shrink-0">
                {formatFareRange(step.leg.fareMin, step.leg.fareMax)}
              </span>
            </div>

            <VehicleIllustration vehicle={step.leg.vehicle} className="w-full h-28" />

            <div className="p-4 rounded-2xl bg-[#FFFBEB] border border-amber-200">
              <p className="text-[11px] font-medium text-amber-900">Conductor calls</p>
              <p className="text-base font-bold text-[#111815] mt-0.5">
                “{step.leg.conductorCall}”
              </p>
            </div>

            <div className="space-y-2 text-sm text-[#4A5550]">
              <p>
                <span className="font-semibold text-[#111815]">Where to wait:</span>{' '}
                {step.fromPoint.landmark}
              </p>
              <p>
                <span className="font-semibold text-[#111815]">Where to get down:</span>{' '}
                {step.toPoint.name} ({step.toPoint.landmark})
              </p>
              {step.leg.notes && <p className="text-xs text-[#6B7872]">{step.leg.notes}</p>}
              {step.fromPoint.photoUrl && (
                <img
                  src={step.fromPoint.photoUrl}
                  alt={`${step.fromPoint.name} boarding point`}
                  className="mt-2 w-full h-32 object-cover rounded-2xl border border-[#DFE6E2]"
                />
              )}
            </div>

            {step.confidence === 'partial' && (
              <div className="flex items-start gap-2 p-3 rounded-2xl bg-[#F4F6F5] border border-amber-200 text-amber-900 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{step.confidenceReason}</span>
              </div>
            )}
          </>
        )}

        <div className="flex items-center gap-2 pt-2">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={onPrev}
            className="h-11 px-4 rounded-full border border-[#DFE6E2] text-sm font-medium text-[#111815] disabled:opacity-40 flex items-center gap-1.5 hover:bg-[#F4F6F5] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
          <button
            type="button"
            onClick={onNext}
            className="flex-1 h-11 rounded-full bg-[#008751] text-white text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-[#006B40] transition-colors cursor-pointer"
          >
            {isLast ? 'Finish trip' : 'Next step'}
            {isLast ? <Check className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
          </button>
        </div>

        {onShareLive && (
          <button
            type="button"
            onClick={onShareLive}
            className={`w-full h-9 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors border ${
              isLiveSharing
                ? 'bg-[#008751] text-white border-[#008751] hover:bg-[#006B40]'
                : 'bg-white text-[#008751] border-[#008751]/30 hover:bg-[#E6F4EE]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {isLiveSharing ? 'Sharing live location · Manage' : 'Share live location with someone'}
          </button>
        )}

        <p className="text-[11px] text-[#6B7872] text-center truncate">
          {isLast
            ? `Final step · Arrive at ${trip.destination.name}`
            : (() => {
                const next = trip.steps[stepIndex + 1];
                return next.kind === 'walk'
                  ? `Next: Walk to ${next.toName} (${next.minutes} min)`
                  : `Next: ${vehicleLabel(next.leg.vehicle)} to ${next.toPoint.name}`;
              })()}
        </p>
      </div>
    </div>
  );
}
