import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  LocateFixed,
  Radio,
  Share2,
  Square,
  Users,
  X,
} from 'lucide-react';
import type { ActiveLiveShare, LivePosition, RouteProgressStats } from '../types';
import {
  buildLiveWhatsAppUrl,
  formatDistanceShort,
  formatRemainingDuration,
  getSavedTravelerName,
  liveStatusMeta,
  setSavedTravelerName,
} from '../lib/liveTracking';

interface LiveShareModalProps {
  open: boolean;
  onClose: () => void;
  destinationName: string;
  originName: string;
  gpsActive: boolean;
  gpsError: string | null;
  livePos: LivePosition | null;
  progress: RouteProgressStats | null;
  activeShare: ActiveLiveShare | null;
  creating: boolean;
  shareError: string | null;
  onEnableGps: () => void;
  onStartShare: (travelerName: string, durationMinutes: number) => void;
  onStopShare: () => void;
  onPreviewTracker: (shareId: string) => void;
  onCopiedLink?: () => void;
}

const DURATION_OPTIONS = [
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 0, label: 'Until stopped' },
];

export function LiveShareModal({
  open,
  onClose,
  destinationName,
  originName,
  gpsActive,
  gpsError,
  livePos,
  progress,
  activeShare,
  creating,
  shareError,
  onEnableGps,
  onStartShare,
  onStopShare,
  onPreviewTracker,
  onCopiedLink,
}: LiveShareModalProps) {
  const [name, setName] = useState(() => getSavedTravelerName());
  const [duration, setDuration] = useState(30);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!activeShare) return;
    try {
      await navigator.clipboard.writeText(activeShare.shareUrl);
      setCopied(true);
      onCopiedLink?.();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable inside some iframes
    }
  };

  const handleStart = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (cleaned) setSavedTravelerName(cleaned);
    onStartShare(cleaned || 'Travel Buddy user', duration);
  };

  const statusInfo = activeShare ? liveStatusMeta(activeShare.session.status) : null;

  return (
    <div
      className="fixed inset-0 z-[1050] bg-[#111815]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Share live location"
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-[28px] sm:rounded-[28px] border border-[#DFE6E2] p-5 space-y-4 shadow-[0_20px_60px_rgba(17,24,21,0.22)] max-h-[90dvh] overflow-y-auto ln-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                activeShare ? 'bg-[#008751] text-white' : 'bg-[#E6F4EE] text-[#008751]'
              }`}
            >
              <Radio className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#111815] leading-snug">
                {activeShare ? 'Sharing live location' : 'Share live location'}
              </h2>
              <p className="text-xs text-[#6B7872] truncate">
                {originName} → {destinationName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close live share dialog"
            className="w-8 h-8 rounded-full border border-[#DFE6E2] flex items-center justify-center text-[#4A5550] hover:bg-[#F4F6F5] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* GPS Permission / Live Signal Status */}
        <div
          className={`p-3.5 rounded-2xl border text-xs space-y-2 ${
            gpsActive && livePos
              ? 'bg-[#F1F8F5] border-[#008751]/25 text-[#111815]'
              : gpsError
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-[#F4F6F5] border-[#DFE6E2] text-[#4A5550]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold">
              <LocateFixed
                className={`w-3.5 h-3.5 shrink-0 ${
                  gpsActive && livePos ? 'text-[#008751]' : gpsError ? 'text-red-700' : 'text-[#6B7872]'
                }`}
              />
              {gpsActive && livePos
                ? 'Live GPS active'
                : gpsActive
                ? 'Waiting for GPS signal...'
                : gpsError
                ? 'Location unavailable'
                : 'Location is turned off'}
            </span>
            {livePos?.accuracy !== undefined && (
              <span className="font-mono text-[11px] text-[#6B7872] tabular-nums">
                ±{Math.round(livePos.accuracy)}m
              </span>
            )}
          </div>

          {gpsError ? (
            <p className="leading-relaxed">{gpsError}</p>
          ) : !gpsActive ? (
            <p className="leading-relaxed">
              Turn on location so Travel Buddy can send a real-time feed of your movement and show if you&apos;re still on the way.
            </p>
          ) : progress ? (
            <p className="tabular-nums text-[#4A5550]">
              {formatDistanceShort(progress.distanceRemainingMeters)} left · ETA ~{progress.etaMinutes} min
              {progress.speedKmh > 2 ? ` · ${progress.speedKmh} km/h` : ''}
            </p>
          ) : null}

          {!gpsActive && (
            <button
              type="button"
              onClick={onEnableGps}
              className="h-8 px-3.5 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              Turn on live location
            </button>
          )}
        </div>

        {shareError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-3.5 py-2">
            {shareError}
          </p>
        )}

        {activeShare ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#F4F6F5] border border-[#DFE6E2] text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`font-semibold ${
                    statusInfo?.tone === 'green'
                      ? 'text-[#008751]'
                      : statusInfo?.tone === 'amber'
                      ? 'text-amber-700'
                      : 'text-[#4A5550]'
                  }`}
                >
                  {statusInfo?.label}
                </span>
                <span className="text-[#C5D0CA]">·</span>
                <span className="text-[#6B7872] truncate">
                  {formatRemainingDuration(activeShare.session.expiresAt)}
                </span>
              </div>
              <span className="flex items-center gap-1 font-mono tabular-nums text-[#111815] shrink-0">
                <Users className="w-3.5 h-3.5 text-[#008751]" />
                {activeShare.session.viewerCount}
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-white border border-[#DFE6E2] space-y-2">
              <p className="text-[11px] font-medium text-[#6B7872]">
                Private tracking link (only people with this link can view)
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={activeShare.shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[#F4F6F5] text-xs font-mono text-[#111815] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className="h-9 px-3.5 rounded-xl bg-[#008751] hover:bg-[#006B40] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <a
                href={buildLiveWhatsAppUrl(activeShare.session, activeShare.shareUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 rounded-full bg-[#008751] hover:bg-[#006B40] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Share2 className="w-4 h-4" />
                Send on WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPreviewTracker(activeShare.shareId);
                }}
                className="h-11 rounded-full border border-[#DFE6E2] bg-white hover:bg-[#F4F6F5] text-[#111815] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Eye className="w-4 h-4" />
                Viewer view
              </button>
            </div>

            <button
              type="button"
              onClick={onStopShare}
              className="w-full h-10 rounded-full border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Square className="w-3.5 h-3.5" />
              Stop sharing location
            </button>
          </div>
        ) : (
          <form onSubmit={handleStart} className="space-y-3.5">
            <div>
              <label className="text-xs font-medium text-[#4A5550] block mb-1.5">
                Your name (shown to the person tracking you)
              </label>
              <input
                type="text"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Tobi"
                className="w-full h-10 px-3.5 rounded-2xl border border-[#DFE6E2] bg-[#F4F6F5] text-sm text-[#111815] focus:outline-none focus:border-[#008751] focus:bg-white"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-[#4A5550] mb-1.5">Share duration</p>
              <div className="grid grid-cols-4 gap-1.5">
                {DURATION_OPTIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => setDuration(opt.minutes)}
                    className={`h-9 rounded-full text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      duration === opt.minutes
                        ? 'bg-[#008751] text-white'
                        : 'bg-[#F4F6F5] text-[#4A5550] hover:bg-[#E6F4EE] hover:text-[#008751]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full h-11 rounded-full bg-[#008751] hover:bg-[#006B40] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Radio className="w-4 h-4" />
              {creating ? 'Creating live link...' : 'Start sharing live location'}
            </button>

            <p className="text-[11px] text-[#6B7872] text-center leading-relaxed">
              Your link automatically stops when it expires or when you tap Stop sharing.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
