import { useEffect, useRef, useState } from 'react';
import { Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';
import type { PlaceOption } from '../types';
import { searchFreeLagosPlaces } from '../lib/freeRouting';

interface PlaceSearchInputProps {
  label: string;
  placeholder: string;
  value: PlaceOption | null;
  places: PlaceOption[];
  onSelect: (place: PlaceOption | null) => void;
  onUseCurrentLocation?: () => void;
  error?: string | null;
}

export function PlaceSearchInput({
  label,
  placeholder,
  value,
  places,
  onSelect,
  onUseCurrentLocation,
  error,
}: PlaceSearchInputProps) {
  const [query, setQuery] = useState(value?.name ?? '');
  const [open, setOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState<PlaceOption[]>([]);
  const [searching, setSearching] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(value?.name ?? '');
  }, [value?.id, value?.name]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(value?.name ?? '');
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [value?.name]);

  // Free live OpenStreetMap Photon search (debounced 280ms, zero API key needed)
  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 3 || trimmed === value?.name) {
      setRemoteResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const results = await searchFreeLagosPlaces(trimmed, controller.signal);
      if (!controller.signal.aborted) {
        setRemoteResults(results);
        setSearching(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, value?.name]);

  const trimmed = query.trim().toLowerCase();
  const localMatches = places
    .filter((p) => {
      if (!trimmed) return true;
      return (
        p.name.toLowerCase().includes(trimmed) ||
        p.area.toLowerCase().includes(trimmed)
      );
    })
    .slice(0, 6);

  // Merge local verified boarding points first, then live OpenStreetMap results
  const combined: PlaceOption[] = [...localMatches];
  const seenNames = new Set(localMatches.map((m) => m.name.toLowerCase()));
  for (const r of remoteResults) {
    if (!seenNames.has(r.name.toLowerCase())) {
      seenNames.add(r.name.toLowerCase());
      combined.push(r);
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <label className="sr-only">{label}</label>
      <div
        className={`flex items-center gap-2.5 h-12 px-3.5 rounded-2xl bg-[#F4F6F5] border transition-colors ${
          error
            ? 'border-red-300 bg-red-50/40'
            : open
            ? 'border-[#008751] bg-white'
            : 'border-transparent hover:border-[#DFE6E2]'
        }`}
      >
        {searching ? (
          <Loader2 className="w-4 h-4 text-[#008751] animate-spin shrink-0" />
        ) : (
          <Search className="w-4 h-4 text-[#6B7872] shrink-0" />
        )}
        <input
          type="text"
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setQuery(value?.name ?? '');
            } else if (e.key === 'Enter' && open && combined.length > 0) {
              e.preventDefault();
              const top = combined[0];
              onSelect(top);
              setQuery(top.name);
              setOpen(false);
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className="w-full bg-transparent text-sm font-medium text-[#111815] placeholder:text-[#6B7872] focus:outline-none truncate"
        />
        {query && (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => {
              setQuery('');
              onSelect(null);
              setRemoteResults([]);
              setOpen(true);
            }}
            className="w-6 h-6 rounded-full hover:bg-[#DFE6E2] flex items-center justify-center text-[#6B7872] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        {onUseCurrentLocation && (
          <button
            type="button"
            onClick={onUseCurrentLocation}
            title="Use my current location"
            aria-label="Use my current location"
            className="w-7 h-7 rounded-full hover:bg-[#E6F4EE] flex items-center justify-center text-[#008751] cursor-pointer shrink-0 transition-colors"
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {error && (
        <p className="text-[11px] font-medium text-red-700 mt-1.5 px-1">{error}</p>
      )}

      {open && (
        <div className="absolute left-0 right-0 top-[54px] z-[600] bg-white rounded-2xl border border-[#DFE6E2] shadow-[0_14px_40px_rgba(17,24,21,0.1)] py-1.5 max-h-68 overflow-y-auto ln-scroll">
          {combined.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[#6B7872]">
              {searching
                ? 'Searching Lagos places...'
                : 'No match found. Try any Lagos street, mall, or bus stop (e.g. Unilag, Ikeja City Mall, Ketu, Lekki).'}
            </div>
          ) : (
            <>
              {combined.slice(0, 10).map((place) => (
                <button
                  key={place.id}
                  type="button"
                  onClick={() => {
                    onSelect(place);
                    setQuery(place.name);
                    setOpen(false);
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-[#F1F8F5] transition-colors cursor-pointer"
                >
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                      !place.insideLagos
                        ? 'bg-red-50 text-red-600'
                        : place.source === 'boarding_point'
                        ? 'bg-[#E6F4EE] text-[#008751]'
                        : 'bg-[#F4F6F5] text-[#4A5550]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#111815] truncate">{place.name}</p>
                    <p className="text-[11px] text-[#6B7872] truncate">{place.area}</p>
                  </div>
                  {!place.insideLagos ? (
                    <span className="text-[10px] font-medium text-red-700 shrink-0">
                      Outside Lagos
                    </span>
                  ) : place.source === 'boarding_point' ? (
                    <span className="text-[10px] font-medium text-[#008751] shrink-0">
                      Stop
                    </span>
                  ) : null}
                </button>
              ))}
              {searching && (
                <div className="px-4 py-2 text-[11px] text-[#6B7872] border-t border-[#EAEEEC] flex items-center gap-2">
                  <Loader2 className="w-3 h-3 animate-spin text-[#008751]" />
                  Searching more Lagos locations...
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
