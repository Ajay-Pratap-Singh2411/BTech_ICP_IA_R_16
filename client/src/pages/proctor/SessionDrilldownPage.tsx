import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { SeverityBadge } from '../../components/StatusBadge';
import { api, ApiError } from '../../lib/api';
import type { FlagRecord, FlagVerdict, SessionRecord, User } from '../../types';

export default function SessionDrilldownPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const queryClient = useQueryClient();

  const [selectedFlagId, setSelectedFlagId] = useState<string>('');
  const [note, setNote] = useState('');
  const [verdict, setVerdict] = useState<Exclude<FlagVerdict, 'PENDING'>>('SUSPICIOUS');
  const [reviewed, setReviewed] = useState(true);
  const [saving, setSaving] = useState(false);
  const [localFlags, setLocalFlags] = useState<FlagRecord[]>([]);
  const [saveError, setSaveError] = useState('');

  const { data: session, isLoading: sessionLoading, isError: sessionError, error: sessionLoadError } = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => api.get<SessionRecord>(`/sessions/${sessionId}`),
    enabled: Boolean(sessionId),
  });

  const { data: flags, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['session-flags', sessionId],
    queryFn: () => api.get<FlagRecord[]>(`/sessions/${sessionId}/flags`),
    enabled: Boolean(sessionId),
  });

  useEffect(() => {
    if (flags) {
      setLocalFlags(flags);
      if (flags.length > 0 && !selectedFlagId) {
        setSelectedFlagId(flags[0]._id);
      }
    }
  }, [flags, selectedFlagId]);

  const selectedFlag = localFlags.find((flag) => flag._id === selectedFlagId);
  const candidateObj = session && typeof session.candidateId === 'object'
    ? session.candidateId as User
    : localFlags[0]?.candidate;

  useEffect(() => {
    if (!selectedFlag) return;
    setNote(selectedFlag.note || '');
    setVerdict(selectedFlag.verdict === 'PENDING' ? 'SUSPICIOUS' : selectedFlag.verdict);
    setReviewed(selectedFlag.reviewed);
  }, [selectedFlag]);

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFlagId || saving) return;
    setSaveError('');
    setSaving(true);
    try {
      await api.patch(`/flags/${selectedFlagId}`, { reviewed, note, verdict });
      await queryClient.invalidateQueries({ queryKey: ['session-flags', sessionId] });
    } catch (error) {
      setSaveError(error instanceof ApiError ? error.message : 'Unable to save review');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout>
      <div className="space-y-5">
        <div className="space-y-1">
          <Link to="/proctor/console" className="inline-flex items-center gap-1 text-xs text-[#6366F1] hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to console
          </Link>
          <h1 className="text-lg font-semibold text-[#E2E8F0]">
            {sessionLoading ? 'Loading session...' : candidateObj?.name || 'Candidate Session'}
          </h1>
          <p className="text-xs text-[#94A3B8]">
            {candidateObj?.email || sessionId} · {session?.status || 'Unknown'} ·{' '}
            {session?.focused ? 'Tab focused' : 'Tab not focused'}
            {session?.screen ? ` · ${session.screen.width}×${session.screen.height}` : ''}
          </p>
        </div>

        {sessionError && (
          <div role="alert" className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-5 text-xs text-[#EF4444]">
            {(sessionLoadError as Error).message}
          </div>
        )}

        {isLoading && <div className="h-48 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />}

        {isError && (
          <div className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-6 text-center space-y-3">
            <p className="text-xs text-[#EF4444]">{(error as Error).message}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1E293B] text-xs text-[#E2E8F0]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!isLoading && !isError && !sessionLoading && !sessionError && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <div className="lg:col-span-2 bg-[#161F33] border border-[#273249] rounded-lg p-4 space-y-3">
              <h2 className="text-xs font-semibold text-[#E2E8F0]">Flag timeline</h2>

              {localFlags.length === 0 ? (
                <p className="text-xs text-[#94A3B8] py-4">No flags yet. This session is clean.</p>
              ) : (
                <div className="space-y-2.5">
                  {localFlags.map((flag) => {
                    const selected = flag._id === selectedFlagId;
                    return (
                      <button
                        key={flag._id}
                        type="button"
                        onClick={() => setSelectedFlagId(flag._id)}
                        className={`w-full text-left bg-[#0B1120]/60 border rounded-lg p-3.5 space-y-1.5 transition-colors ${
                          selected ? 'border-[#6366F1]' : 'border-[#273249] hover:border-[#334155]'
                        }`}
                      >
                        <SeverityBadge severity={flag.severity} />
                        <div className="text-xs font-mono font-semibold text-[#E2E8F0]">
                          {new Date(flag.raisedAt).toLocaleTimeString()} · {flag.code} · score {flag.score}
                        </div>
                        <div className="text-[11px] text-[#94A3B8]">
                          Evidence: {flag.evidence?.summary || JSON.stringify(flag.evidence)}
                        </div>
                        <div className="text-[11px] font-mono text-[#F59E0B]">
                          Verdict: {flag.verdict.toLowerCase()}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => void handleSaveReview(e)}
              className="bg-[#161F33] border border-[#273249] rounded-lg p-4 space-y-3.5"
            >
              <h2 className="text-xs font-semibold text-[#E2E8F0]">Review flag</h2>
              {saveError && <p role="alert" className="text-xs text-[#EF4444]">{saveError}</p>}

              <div>
                <label htmlFor="review-note" className="block text-[11px] text-[#94A3B8] mb-1">
                  Note
                </label>
                <input
                  id="review-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Demo overlay detected 10:17"
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                />
              </div>

              <div>
                <label htmlFor="review-verdict" className="block text-[11px] text-[#94A3B8] mb-1">
                  Verdict
                </label>
                <select
                  id="review-verdict"
                  value={verdict}
                  onChange={(e) => setVerdict(e.target.value as Exclude<FlagVerdict, 'PENDING'>)}
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                >
                  <option value="SUSPICIOUS">Suspicious</option>
                  <option value="CLEARED">Cleared</option>
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#E2E8F0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                  className="accent-[#6366F1]"
                />
                <span>Mark as reviewed</span>
              </label>

              <button
                type="submit"
                disabled={saving || !selectedFlagId}
                className="w-full py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3] disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save review'}
              </button>
            </form>
          </div>
        )}
      </div>
    </Layout>
  );
}
