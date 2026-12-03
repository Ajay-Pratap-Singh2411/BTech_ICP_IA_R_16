import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { SessionTile } from './SessionTile';
import type { SessionRecord } from '../types';

interface SessionGridProps {
  sessions: SessionRecord[];
  pulsingSessionIds: Set<string>;
}

const COLUMNS = 4;

export function SessionGrid({ sessions, pulsingSessionIds }: SessionGridProps) {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const rowCount = Math.ceil(sessions.length / COLUMNS);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 104,
    overscan: 4,
  });

  if (sessions.length === 0) {
    return (
      <div className="bg-[#161F33] border border-[#273249] rounded-lg p-8 text-center text-xs text-[#94A3B8]">
        No matching candidate sessions found.
      </div>
    );
  }

  return (
    <div ref={parentRef} className="h-[460px] overflow-auto pr-1" aria-label="Live candidate session grid">
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const startIdx = virtualRow.index * COLUMNS;
          const rowItems = sessions.slice(startIdx, startIdx + COLUMNS);

          return (
            <div
              key={virtualRow.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
              }}
              className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pb-3"
            >
              {rowItems.map((session) => (
                <SessionTile
                  key={session._id}
                  session={session}
                  pulsing={pulsingSessionIds.has(session._id)}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
