import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Layout } from '../../components/Layout';
import { SessionGrid } from '../../components/SessionGrid';
import { FlagFeed } from '../../components/FlagFeed';
import { api } from '../../lib/api';
import { DEV_BYPASS_AUTH } from '../../lib/auth';
import { PREVIEW_EXAMS, PREVIEW_FLAGS, PREVIEW_SESSIONS, PREVIEW_SUMMARY } from '../../lib/previewData';
import { connectSocket, disconnectSocket } from '../../realtime/socket';
import type { Exam, ExamSummary, FlagRecord, PaginatedResult, SessionRecord, User } from '../../types';

export default function ConsolePage() {
  const { examId } = useParams<{ examId?: string }>();
  const navigate = useNavigate();

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [liveFlags, setLiveFlags] = useState<FlagRecord[]>([]);
  const [summary, setSummary] = useState<ExamSummary | null>(null);
  const [pulsingIds, setPulsingIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'FLAGGED' | 'HIGH' | 'MED' | 'LOW'>('ALL');
  const [sortBy, setSortBy] = useState<'flags' | 'name'>('flags');

  const { data: examsData, isLoading: examsLoading } = useQuery({
    queryKey: ['proctor-exams'],
    queryFn: async () => {
      try {
        return await api.get<PaginatedResult<Exam>>('/exams?limit=50');
      } catch (err) {
        if (DEV_BYPASS_AUTH) {
          return { items: PREVIEW_EXAMS, page: 1, limit: 50, total: PREVIEW_EXAMS.length, totalPages: 1 };
        }
        throw err;
      }
    },
  });

  const activeExamId = examId || examsData?.items?.[0]?._id;
  const activeExam = examsData?.items?.find((e) => e._id === activeExamId);

  useEffect(() => {
    if (!examId && activeExamId) {
      navigate(`/proctor/console/${activeExamId}`, { replace: true });
    }
  }, [examId, activeExamId, navigate]);

  const { data: sessionsData, isLoading: sessionsLoading, isError, error } = useQuery({
    queryKey: ['exam-sessions', activeExamId],
    queryFn: async () => {
      try {
        return await api.get<PaginatedResult<SessionRecord>>(`/exams/${activeExamId}/sessions?limit=500`);
      } catch (err) {
        if (DEV_BYPASS_AUTH) {
          setLiveFlags(PREVIEW_FLAGS);
          setSummary(PREVIEW_SUMMARY);
          return { items: PREVIEW_SESSIONS, page: 1, limit: 500, total: PREVIEW_SESSIONS.length, totalPages: 1 };
        }
        throw err;
      }
    },
    enabled: Boolean(activeExamId),
  });

  useEffect(() => {
    if (sessionsData?.items) {
      setSessions(sessionsData.items);
    }
  }, [sessionsData]);

  useEffect(() => {
    if (!activeExamId || DEV_BYPASS_AUTH) return;

    const socket = connectSocket();
    socket.emit('proctor:join', { examId: activeExamId });

    const onFlagNew = (flag: FlagRecord) => {
      setLiveFlags((prev) => [flag, ...prev].slice(0, 50));
      setPulsingIds((prev) => new Set(prev).add(flag.sessionId));
      window.setTimeout(() => {
        setPulsingIds((prev) => {
          const next = new Set(prev);
          next.delete(flag.sessionId);
          return next;
        });
      }, 2500);
    };

    const onSessionStatus = (update: Partial<SessionRecord> & { sessionId: string }) => {
      setSessions((prev) => {
        const idx = prev.findIndex((s) => s._id === update.sessionId);
        if (idx === -1) return prev;
        const copy = [...prev];
        copy[idx] = { ...copy[idx], ...update };
        return copy;
      });
    };

    const onExamSummary = (nextSummary: ExamSummary) => {
      if (nextSummary.examId === activeExamId) {
        setSummary(nextSummary);
      }
    };

    socket.on('flag:new', onFlagNew);
    socket.on('session:status', onSessionStatus);
    socket.on('exam:summary', onExamSummary);

    return () => {
      socket.off('flag:new', onFlagNew);
      socket.off('session:status', onSessionStatus);
      socket.off('exam:summary', onExamSummary);
      disconnectSocket();
    };
  }, [activeExamId]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sessions.filter((s) => {
      const cand = typeof s.candidateId === 'object' ? (s.candidateId as User) : null;
      const matchesQuery = !q || (cand?.name || '').toLowerCase().includes(q) || (cand?.email || '').toLowerCase().includes(q);
      if (!matchesQuery) return false;
      if (severityFilter === 'FLAGGED') return s.flagCount > 0;
      if (severityFilter === 'HIGH' || severityFilter === 'MED' || severityFilter === 'LOW') {
        return s.maxSeverity === severityFilter;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'flags') return b.flagCount - a.flagCount;
      const nameA = typeof a.candidateId === 'object' ? (a.candidateId as User).name : '';
      const nameB = typeof b.candidateId === 'object' ? (b.candidateId as User).name : '';
      return nameA.localeCompare(nameB);
    });
  }, [sessions, search, severityFilter, sortBy]);

  const onlineCount = summary?.online ?? sessions.filter((s) => s.status === 'ONLINE').length;
  const totalAssigned = activeExam?.candidateIds?.length || sessions.length;
  const flaggedCount = summary?.flaggedCount ?? sessions.filter((s) => s.flagCount > 0).length;

  return (
    <Layout>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-[#E2E8F0]">{activeExam?.title || 'Live console'}</h1>
            <p className="text-xs text-[#94A3B8]">
              {activeExam
                ? `Live · ends ${new Date(activeExam.endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${activeExam.sensitivity} sensitivity`
                : 'Select an exam'}
            </p>
          </div>

          <select
            aria-label="Select exam"
            value={activeExamId || ''}
            onChange={(e) => navigate(`/proctor/console/${e.target.value}`)}
            className="bg-[#161F33] border border-[#273249] rounded-md px-3 py-1.5 text-xs text-[#E2E8F0]"
          >
            {(examsData?.items || []).map((ex) => (
              <option key={ex._id} value={ex._id}>
                {ex.title} ({ex.sensitivity})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-[#161F33] border border-[#273249] rounded-lg p-3.5">
            <div className="text-[11px] text-[#94A3B8]">Online</div>
            <div className="mt-1 text-lg font-mono font-semibold text-[#22C55E]">
              {onlineCount} / {totalAssigned}
            </div>
          </div>
          <div className="bg-[#161F33] border border-[#273249] rounded-lg p-3.5">
            <div className="text-[11px] text-[#94A3B8]">Flagged</div>
            <div className="mt-1 text-lg font-mono font-semibold text-[#EF4444]">{flaggedCount}</div>
          </div>
          <div className="bg-[#161F33] border border-[#273249] rounded-lg p-3.5">
            <div className="text-[11px] text-[#94A3B8]">High</div>
            <div className="mt-1 text-lg font-mono font-semibold text-[#EF4444]">
              {summary?.bySeverity?.HIGH ?? sessions.filter((s) => s.maxSeverity === 'HIGH').length}
            </div>
          </div>
          <div className="bg-[#161F33] border border-[#273249] rounded-lg p-3.5">
            <div className="text-[11px] text-[#94A3B8]">Medium</div>
            <div className="mt-1 text-lg font-mono font-semibold text-[#F59E0B]">
              {summary?.bySeverity?.MED ?? sessions.filter((s) => s.maxSeverity === 'MED').length}
            </div>
          </div>
          <div className="bg-[#161F33] border border-[#273249] rounded-lg p-3.5">
            <div className="text-[11px] text-[#94A3B8]">Low</div>
            <div className="mt-1 text-lg font-mono font-semibold text-[#3B82F6]">
              {summary?.bySeverity?.LOW ?? sessions.filter((s) => s.maxSeverity === 'LOW').length}
            </div>
          </div>
        </div>

        {(examsLoading || sessionsLoading) && (
          <div className="h-64 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />
        )}

        {isError && (
          <div className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-6 text-xs text-[#EF4444]">
            {(error as Error).message}
          </div>
        )}

        {!examsLoading && !sessionsLoading && !isError && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <div className="lg:col-span-2 space-y-3">
              <div className="bg-[#161F33] border border-[#273249] rounded-lg px-3 py-2 flex flex-wrap items-center gap-3 text-xs">
                <input
                  type="search"
                  placeholder="Search candidates..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="flex-1 min-w-[160px] bg-transparent text-[#E2E8F0] placeholder:text-[#64748B] focus:outline-none"
                />
                <select
                  aria-label="Filter by severity"
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value as typeof severityFilter)}
                  className="bg-[#0B1120] border border-[#273249] rounded px-2 py-1 text-xs text-[#94A3B8]"
                >
                  <option value="ALL">Filter: All</option>
                  <option value="FLAGGED">Filter: Flagged</option>
                  <option value="HIGH">Filter: High</option>
                  <option value="MED">Filter: Medium</option>
                  <option value="LOW">Filter: Low</option>
                </select>
                <select
                  aria-label="Sort sessions"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="bg-[#0B1120] border border-[#273249] rounded px-2 py-1 text-xs text-[#94A3B8]"
                >
                  <option value="flags">Sort: Most flags</option>
                  <option value="name">Sort: Name</option>
                </select>
              </div>

              <SessionGrid sessions={filteredSessions} pulsingSessionIds={pulsingIds} />
            </div>

            <div className="bg-[#161F33] border border-[#273249] rounded-lg p-4 space-y-3">
              <h2 className="text-xs font-semibold text-[#E2E8F0]">Live flag feed</h2>
              <FlagFeed flags={liveFlags} />
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
