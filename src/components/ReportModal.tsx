import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ReportItem } from '../types';

interface ReportModalProps {
  targetType: 'leg' | 'point';
  targetId: string;
  targetLabel: string;
  onClose: () => void;
  onSubmit: (report: Omit<ReportItem, 'id' | 'status' | 'createdAt'>) => void;
}

const REPORT_TYPES: { value: ReportItem['type']; label: string }[] = [
  { value: 'wrong_fare', label: 'Wrong fare' },
  { value: 'moved_stop', label: 'Moved stop' },
  { value: 'closed_route', label: 'Closed route' },
  { value: 'safety_note', label: 'Safety note' },
  { value: 'other', label: 'Other' },
];

export function ReportModal({
  targetType,
  targetId,
  targetLabel,
  onClose,
  onSubmit,
}: ReportModalProps) {
  const [type, setType] = useState<ReportItem['type']>('wrong_fare');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    onSubmit({
      targetType,
      targetId,
      targetLabel,
      type,
      message: message.trim(),
    });
    onClose();
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[900] bg-[#111815]/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-md bg-white rounded-t-[28px] sm:rounded-[28px] border border-[#DFE6E2] shadow-xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium text-[#6B7872]">Report a problem</p>
            <h3 className="text-base font-bold text-[#111815] mt-0.5">{targetLabel}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-full border border-[#DFE6E2] flex items-center justify-center text-[#4A5550] hover:bg-[#F4F6F5] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {REPORT_TYPES.map((rt) => (
            <button
              key={rt.value}
              type="button"
              onClick={() => setType(rt.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                type === rt.value
                  ? 'bg-[#008751] text-white border-[#008751]'
                  : 'bg-white text-[#4A5550] border-[#DFE6E2] hover:border-[#008751]'
              }`}
            >
              {rt.label}
            </button>
          ))}
        </div>

        <div>
          <label className="block text-xs font-medium text-[#4A5550] mb-1.5">
            What changed?
          </label>
          <textarea
            rows={3}
            required
            autoFocus
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Example: Morning fare changed to ₦900, or bus now stops past the bridge."
            className="w-full rounded-2xl border border-[#DFE6E2] bg-[#F4F6F5] px-3.5 py-2.5 text-sm text-[#111815] placeholder:text-[#6B7872] focus:outline-none focus:border-[#008751] focus:bg-white resize-none"
          />
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 rounded-full border border-[#DFE6E2] text-sm font-medium text-[#4A5550] hover:bg-[#F4F6F5] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={message.trim().length < 3}
            className="flex-1 h-11 rounded-full bg-[#008751] text-white text-sm font-semibold hover:bg-[#006B40] disabled:opacity-40 cursor-pointer transition-colors"
          >
            Submit report
          </button>
        </div>
      </form>
    </div>
  );
}
