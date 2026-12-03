import { AlertTriangle, Check, Circle } from 'lucide-react';
import type { SessionStatus, Severity } from '../types';

export function SeverityBadge({ severity }: { severity: Severity }) {
  if (severity === 'HIGH') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[#EF4444]/15 text-[#EF4444] border border-[#EF4444]/50">
        <AlertTriangle className="w-3 h-3 fill-[#EF4444]/20" />
        HIGH
      </span>
    );
  }
  if (severity === 'MED') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/50">
        <span className="w-2 h-2 rotate-45 bg-[#F59E0B] inline-block" />
        MED
      </span>
    );
  }
  if (severity === 'LOW') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[#3B82F6]/15 text-[#3B82F6] border border-[#3B82F6]/50">
        <span className="w-2 h-2 rounded-full bg-[#3B82F6] inline-block" />
        LOW
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/50">
      <Check className="w-3 h-3 stroke-[2.5]" />
      CLEAN
    </span>
  );
}

export function OfflineBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[#94A3B8]/10 text-[#94A3B8] border border-[#475569]">
      <Circle className="w-3 h-3" />
      OFFLINE
    </span>
  );
}

export function ConnectionText({ status, focused }: { status: SessionStatus; focused: boolean }) {
  if (status === 'OFFLINE') return <span>offline</span>;
  if (status === 'ENDED') return <span>ended</span>;
  return <span>{focused ? 'online' : 'blurred'}</span>;
}
