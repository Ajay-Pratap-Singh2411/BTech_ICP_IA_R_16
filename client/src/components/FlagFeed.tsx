import { Link } from 'react-router-dom';
import { SeverityBadge } from './StatusBadge';
import type { FlagRecord } from '../types';

export function FlagFeed({ flags }: { flags: FlagRecord[] }) {
  if (flags.length === 0) {
    return (
      <div className="bg-[#0B1120]/50 border border-[#273249] rounded-lg p-6 text-center text-xs text-[#94A3B8]">
        No flags yet. Sessions are clean.
      </div>
    );
  }

  return (
    <div className="space-y-2.5 max-h-[460px] overflow-auto pr-1" aria-label="Live flag feed">
      {flags.map((flag) => (
        <Link
          key={flag._id}
          to={`/proctor/session/${flag.sessionId}`}
          className="block bg-[#0B1120]/60 border border-[#273249] rounded-lg p-3 hover:border-[#6366F1] transition-colors"
        >
          <SeverityBadge severity={flag.severity} />
          <div className="mt-2 text-xs font-semibold text-[#E2E8F0] truncate">
            {flag.candidate?.name || 'Candidate Session'}
          </div>
          <div className="mt-0.5 text-[11px] text-[#94A3B8] truncate">
            {flag.evidence?.summary || flag.code} · {new Date(flag.raisedAt).toLocaleTimeString()}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">Flagged for review</div>
        </Link>
      ))}
    </div>
  );
}
