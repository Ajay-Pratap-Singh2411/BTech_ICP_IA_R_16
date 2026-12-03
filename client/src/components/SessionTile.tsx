import React from 'react';
import { Link } from 'react-router-dom';
import { ConnectionText, OfflineBadge, SeverityBadge } from './StatusBadge';
import type { SessionRecord, User } from '../types';

interface SessionTileProps {
  session: SessionRecord;
  pulsing?: boolean;
}

export const SessionTile = React.memo(function SessionTile({ session, pulsing }: SessionTileProps) {
  const candidate = typeof session.candidateId === 'object' ? (session.candidateId as User) : null;
  const name = candidate?.name || 'Candidate';

  const borderClass =
    session.maxSeverity === 'HIGH'
      ? 'border-[#EF4444]/70'
      : session.maxSeverity === 'MED'
        ? 'border-[#F59E0B]/70'
        : 'border-[#273249]';

  return (
    <Link
      to={`/proctor/session/${session._id}`}
      className={`block bg-[#161F33] border ${borderClass} rounded-lg p-3 hover:border-[#6366F1] transition-colors ${
        pulsing ? 'ring-2 ring-[#EF4444]/70' : ''
      }`}
    >
      <div className="text-xs font-semibold text-[#E2E8F0] truncate">{name}</div>

      <div className="mt-2">
        {session.status === 'OFFLINE' ? <OfflineBadge /> : <SeverityBadge severity={session.maxSeverity} />}
      </div>

      <div className="mt-2.5 text-[11px] font-mono text-[#94A3B8]">
        {session.flagCount} {session.flagCount === 1 ? 'flag' : 'flags'} ·{' '}
        <ConnectionText status={session.status} focused={session.focused} />
      </div>
    </Link>
  );
});
