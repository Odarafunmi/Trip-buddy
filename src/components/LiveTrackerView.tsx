import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  LocateFixed,
  Navigation,
  Radio,
  Users,
  WifiOff,
} from 'lucide-react';
import type { LiveTrackSession } from '../types';
import { addMinutesToNow } from '../lib/geo';
import {
  formatDistanceShort,
  formatRelativeTime,
  liveStatusMeta,
  subscribeLiveTrackSession,
} from '../lib/liveTracking';
import { InteractiveMap } from './InteractiveMap';

interface LiveTrackerViewProps {
  shareId: string;
  isSenderPreview?: boolean;
  onExit: () => void;
}

export function LiveTrackerView({
  shareId,
  isSenderPreview,
  onExit,
}: LiveTrackerViewProps) {
  const [session, setSession] = useState<LiveTrackSession | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [connected, setConnected] = useState(true);
  const [followLive, setFollowLive] = useState(true);
  const [, setTick] = useState(0);

  // Refresh "Updated Xs ago" label every 5 seconds
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setNotFound(false);
    const unsub = subscribeLiveTrackSession(shareId, {
      onUpdate: (next) => {
        setSession(next);
        setNotFound(false);
      },
      onEnded: (ended) => {
        setSession(ended);
      },
      onNotFound: () => {
        setNotFound(true);
      },
      onConnectionChange: (ok) => {
        setConnected(ok);
      },
    });
    return unsub;
  }, [shareId]);

  if (notFound) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#F4F6F5] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-[28px] border border-[#DFE6E2] p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-[#F4F6F5] text-[#6B7872] mx-auto flex items-center justify-center">
            <Radio className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#111815]">Live link ended or expired</h1>
            <p className="text-sm text-[#4A5550] mt-1 leading-relaxed">
              This Travel Buddy live tracking session is no longer active. Ask the sender for a fresh link.
            </p>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="w-full h-11 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            Open Travel Buddy
          </button>
        </div>
      </div>
    );
  }

  const statusInfo = session ? liveStatusMeta(session.status) : null;
  const lastSignalTime = session?.position?.timestamp ?? session?.updatedAt ?? Date.now();
  const signalStale =
    Boolean(session?.active && session?.position) && Date.now() - lastSignalTime > 45000;
  const speedKmh =
    session?.position?.speedMps && session.position.speedMps > 0.5
      ? Math.round(session.position.speedMps * 3.6)
      : 0;
  const arrivalClock =
    session?.etaMinutes !== null && session?.etaMinutes !== undefined && session.etaMinutes > 0
      ? addMinutesToNow(session.etaMinutes).endLabel
      : null;

  return (
    <div className="h-[100dvh] w-full bg-white text-[#111815] overflow-hidden flex flex-col lg:flex-row lg:p-3.5 lg:gap-4">
      {/* Live Full-Color Lagos Map */}
      <section className="relative flex-1 lg:w-[64%] lg:flex-none h-full lg:rounded-[28px] lg:border lg:border-[#DFE6E2] overflow-hidden">
        <InteractiveMap
          boardingPoints={[]}
          selectedPointId={null}
          onSelectPoint={() => {}}
          origin={null}
          destination={null}
          mode={session?.mode || 'transit'}
          tripResult={null}
          drivingOptions={[]}
          selectedDrivingId=""
          activeStepIndex={null}
          onLocateUser={() => setFollowLive(true)}
          remoteTracker={session}
          liveFollow={followLive}
          onDisableLiveFollow={() => setFollowLive(false)}
        />

        {/* Minimal Floating Header */}
        <header className="absolute top-3.5 left-3.5 right-3.5 z-[440] flex items-center justify-between gap-2 pointer-events-none">
          <button
            type="button"
            onClick={onExit}
            className="pointer-events-auto h-10 px-3.5 rounded-full bg-white/95 backdrop-blur-md border border-[#DFE6E2] shadow-xs flex items-center gap-1.5 text-xs font-semibold text-[#111815] hover:bg-[#F1F8F5] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#008751]" />
            {isSenderPreview ? 'Back to sharing' : 'Travel Buddy'}
          </button>

          <div className="pointer-events-auto h-10 px-3.5 rounded-full bg-white/95 backdrop-blur-md border border-[#DFE6E2] shadow-xs flex items-center gap-2 text-xs font-semibold">
            <Radio
              className={`w-3.5 h-3.5 ${
                session?.active ? 'text-[#008751]' : 'text-[#6B7872]'
              }`}
            />
            <span className={session?.active ? 'text-[#008751]' : 'text-[#4A5550]'}>
              {session ? (session.active ? 'Live feed' : statusInfo?.label) : 'Connecting...'}
            </span>
          </div>
        </header>
      </section>

      {/* Tracker Detail Card — Side Panel (desktop) / Bottom Card (mobile) */}
      <aside className="fixed lg:static left-0 right-0 bottom-0 z-[500] lg:flex-1 lg:min-w-[340px] lg:max-w-[440px] bg-white rounded-t-[28px] lg:rounded-[28px] border-t lg:border border-[#DFE6E2] shadow-[0_-10px_40px_rgba(17,24,21,0.1)] lg:shadow-none p-5 flex flex-col justify-between gap-4 max-h-[46dvh] lg:max-h-full overflow-y-auto ln-scroll">
        {!session ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-sm font-semibold text-[#111815]">Loading live tracker...</p>
            <p className="text-xs text-[#6B7872]">Connecting to the real-time location stream.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#6B7872]">
                  {isSenderPreview ? 'Preview · What your contact sees' : 'Travel Buddy Live Tracking'}
                </p>
                <h1 className="text-lg font-bold text-[#111815] leading-snug mt-0.5 truncate">
                  {session.travelerName}
                </h1>
                <p className="text-xs text-[#4A5550] truncate">
                  Heading to <strong>{session.destinationName}</strong>
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                  statusInfo?.tone === 'green'
                    ? 'bg-[#E6F4EE] text-[#008751]'
                    : statusInfo?.tone === 'amber'
                    ? 'bg-[#FFFBEB] text-amber-800 border border-amber-200'
                    : 'bg-[#F4F6F5] text-[#4A5550]'
                }`}
              >
                {statusInfo?.label}
              </span>
            </div>

            {!connected && session.active && (
              <div className="px-3 py-2 rounded-2xl bg-[#FFFBEB] border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>Reconnecting live feed — polling for updates...</span>
              </div>
            )}

            {signalStale && (
              <div className="px-3 py-2 rounded-2xl bg-[#FFFBEB] border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>No fresh GPS update in {formatRelativeTime(lastSignalTime)}.</span>
              </div>
            )}

            {session.status === 'arrived' && (
              <div className="px-3.5 py-2.5 rounded-2xl bg-[#F1F8F5] border border-[#008751]/25 text-[#008751] text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{session.travelerName} has arrived at {session.destinationName}.</span>
              </div>
            )}

            {/* Live Metrics Row */}
            <div className="grid grid-cols-3 gap-2 p-3.5 rounded-2xl bg-[#F4F6F5] border border-[#EAEEEC] text-center">
              <div>
                <p className="text-[10px] text-[#6B7872]">Distance</p>
                <p className="text-sm font-bold font-mono tabular-nums text-[#111815] mt-0.5">
                  {session.status === 'arrived'
                    ? '0 m'
                    : formatDistanceShort(session.distanceRemainingMeters)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-[#6B7872]">ETA</p>
                <p className="text-sm font-bold font-mono tabular-nums text-[#008751] mt-0.5">
                  {session.status === 'arrived'
                    ? 'Now'
                    : session.etaMinutes !== null
                    ? `${session.etaMinutes} min`
                    : '—'}
                </p>
                {arrivalClock && session.status !== 'arrived' && (
                  <p className="text-[10px] font-mono tabular-nums text-[#6B7872]">{arrivalClock}</p>
                )}
              </div>
              <div>
                <p className="text-[10px] text-[#6B7872]">Speed</p>
                <p className="text-sm font-bold font-mono tabular-nums text-[#111815] mt-0.5">
                  {speedKmh > 0 ? `${speedKmh} km/h` : '—'}
                </p>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-[#4A5550]">
              <p className="flex items-center justify-between gap-2">
                <span className="text-[#6B7872]">Route</span>
                <span className="font-medium text-[#111815] truncate max-w-[68%]">
                  {session.originName} → {session.destinationName}
                </span>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span className="text-[#6B7872]">Last update</span>
                <span className="font-mono tabular-nums text-[#111815]">
                  {session.position ? formatRelativeTime(session.position.timestamp) : 'Waiting for GPS'}
                </span>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span className="text-[#6B7872]">Watching live</span>
                <span className="font-mono tabular-nums text-[#111815] flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-[#008751]" />
                  {session.viewerCount}
                </span>
              </p>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-2 border-t border-[#EAEEEC]">
          <button
            type="button"
            onClick={() => setFollowLive((f) => !f)}
            className={`flex-1 h-10 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              followLive
                ? 'bg-[#008751] text-white hover:bg-[#006B40]'
                : 'bg-[#F4F6F5] text-[#111815] hover:bg-[#E6F4EE]'
            }`}
          >
            {followLive ? <Navigation className="w-3.5 h-3.5" /> : <LocateFixed className="w-3.5 h-3.5" />}
            {followLive ? 'Following live' : 'Recenter on tracker'}
          </button>
          <button
            type="button"
            onClick={onExit}
            className="h-10 px-4 rounded-full border border-[#DFE6E2] text-xs font-semibold text-[#111815] hover:bg-[#F4F6F5] cursor-pointer"
          >
            {isSenderPreview ? 'Done' : 'Plan trip'}
          </button>
        </div>
      </aside>
    </div>
  );
}
