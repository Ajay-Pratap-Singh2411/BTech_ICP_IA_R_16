import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCircle2, Circle } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { DEV_BYPASS_AUTH } from '../../lib/auth';
import { PREVIEW_EXAMS } from '../../lib/previewData';
import { startDetector, type DetectorHandle } from '../../detector';
import { connectSocket, disconnectSocket } from '../../realtime/socket';
import type { Exam } from '../../types';

const SAMPLE_QUESTIONS = [
  {
    id: 'q1',
    type: 'mcq' as const,
    prompt: 'Which HTTP status code indicates an authenticated user lacks permission for a resource?',
    options: ['401 Unauthorized', '403 Forbidden', '404 Not Found', '409 Conflict'],
  },
  {
    id: 'q2',
    type: 'mcq' as const,
    prompt: 'Which normal form removes transitive dependencies?',
    options: ['First normal form', 'Second normal form', 'Third normal form', 'Fourth normal form'],
  },
  {
    id: 'q3',
    type: 'mcq' as const,
    prompt: 'Why should raw DOM mutation signals be batched before emitting over WebSocket?',
    options: [
      'To reduce client CPU and server/network load at scale',
      'Because browsers block single WebSocket messages',
      'To store full HTML snapshots in MongoDB',
      'To disable MutationObserver',
    ],
  },
  {
    id: 'q4',
    type: 'mcq' as const,
    prompt: 'Where should live signal counters and sliding windows be stored for 500 concurrent users?',
    options: ['In-memory Redis', 'LocalStorage', 'Full DOM snapshots in MongoDB', 'URL query parameters'],
  },
  {
    id: 'q5',
    type: 'text' as const,
    prompt: 'Briefly explain why a single window.blur event should not immediately raise a HIGH flag.',
  },
];

export default function ExamPage() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [startError, setStartError] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number>(3600);

  const detectorRef = useRef<DetectorHandle | null>(null);

  const { data: exam, isLoading, isError, error } = useQuery({
    queryKey: ['exam', examId],
    queryFn: async () => {
      try {
        return await api.get<Exam>(`/exams/${examId}`);
      } catch (err) {
        if (DEV_BYPASS_AUTH) {
          return PREVIEW_EXAMS.find((e) => e._id === examId) || PREVIEW_EXAMS[0];
        }
        throw err;
      }
    },
    enabled: Boolean(examId),
  });

  useEffect(() => {
    if (!exam) return;
    const diff = Math.max(Math.floor((new Date(exam.endAt).getTime() - Date.now()) / 1000), 0);
    setRemainingSec(diff);
    const timer = window.setInterval(() => {
      setRemainingSec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [exam]);

  useEffect(() => {
    return () => {
      void detectorRef.current?.stop();
      disconnectSocket();
    };
  }, []);

  const handleStartExam = async () => {
    if (!examId || starting) return;
    setStartError('');
    setStarting(true);

    try {
      let activeSessionId = `preview-session-${examId}`;
      let wsToken = '';

      try {
        const res = await api.post<{ sessionId: string; wsToken: string }>(`/exams/${examId}/sessions`, {
          userAgent: navigator.userAgent,
          screen: { width: window.screen.width, height: window.screen.height },
        });
        activeSessionId = res.sessionId;
        wsToken = res.wsToken;
      } catch (err) {
        if (!DEV_BYPASS_AUTH) throw err;
      }

      setSessionId(activeSessionId);

      const socket = connectSocket(wsToken || undefined);
      socket.on('connect', () => setWsConnected(true));
      socket.on('disconnect', () => setWsConnected(false));
      if (wsToken) {
        socket.emit('session:join', { sessionId: activeSessionId, token: wsToken });
      }

      detectorRef.current = startDetector({
        sessionId: activeSessionId,
        socket,
        config: { flushIntervalMs: 2500, scanIntervalMs: 3000 },
      });
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : 'Could not start exam session');
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (!sessionId) return;
    const heartbeatTimer = window.setInterval(() => {
      const socket = connectSocket();
      if (socket.connected) {
        socket.emit('heartbeat', { sessionId, focused: document.hasFocus() });
      }
    }, 12_000);

    return () => window.clearInterval(heartbeatTimer);
  }, [sessionId]);

  const handleEndExam = async () => {
    if (!sessionId || ending) return;
    setEnding(true);
    try {
      await detectorRef.current?.stop();
      if (!DEV_BYPASS_AUTH) {
        await api.post(`/sessions/${sessionId}/end`);
      }
      disconnectSocket();
      setSubmitted(true);
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : 'Failed to end session');
    } finally {
      setEnding(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const currentQuestion = SAMPLE_QUESTIONS[currentIdx];

  if (isLoading) {
    return (
      <div data-proctor="1" className="min-h-screen bg-[#0B1120] p-6">
        <div className="max-w-4xl mx-auto h-48 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />
      </div>
    );
  }

  if (isError || !exam) {
    return (
      <div data-proctor="1" className="min-h-screen bg-[#0B1120] p-6 flex items-center justify-center">
        <div className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-6 text-sm text-[#EF4444]">
          {(error as Error)?.message || 'Exam not found'}
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div data-proctor="1" className="min-h-screen bg-[#0B1120] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#161F33] border border-[#273249] rounded-xl p-6 text-center space-y-4">
          <CheckCircle2 className="w-10 h-10 text-[#22C55E] mx-auto" />
          <h1 className="text-base font-semibold text-[#E2E8F0]">Exam submitted</h1>
          <p className="text-xs text-[#94A3B8]">Your responses and session completion have been recorded.</p>
          <button
            type="button"
            onClick={() => navigate('/candidate/exams')}
            className="px-4 py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium"
          >
            Back to My exams
          </button>
        </div>
      </div>
    );
  }

  if (!sessionId) {
    return (
      <div data-proctor="1" className="min-h-screen bg-[#0B1120] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#161F33] border border-[#273249] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#22C55E]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" />
            <span>Integrity monitoring is active</span>
          </div>

          <p className="text-xs text-[#94A3B8]">
            {exam.title} · {Math.max(Math.round((new Date(exam.endAt).getTime() - new Date(exam.startAt).getTime()) / 60000), 1)} minutes
          </p>

          <div className="space-y-2.5 text-xs text-[#CBD5E1] leading-relaxed">
            <p>
              We collect: injected page elements, extension fingerprints, window focus and tab visibility, and the length of large pastes.
            </p>
            <p>
              We never collect: keystrokes, pasted text, screenshots, webcam or screen recording.
            </p>
            <p className="text-[#94A3B8]">Flags are reviewed by a human proctor.</p>
          </div>

          {startError && (
            <p role="alert" className="text-xs text-[#EF4444]">
              {startError}
            </p>
          )}

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStartExam()}
              className="px-4 py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3] disabled:opacity-50"
            >
              {starting ? 'Starting...' : 'Start exam'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/candidate/exams')}
              className="px-4 py-2 rounded-md border border-[#334155] text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B]"
            >
              Go back
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-proctor="1" className="min-h-screen bg-[#0B1120] text-[#E2E8F0] flex flex-col">
      <header className="border-b border-[#1E293B] bg-[#161F33]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-sm font-semibold text-[#E2E8F0]">{exam.title}</h1>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#22C55E]/15 border border-[#22C55E]/40 text-[11px] font-medium text-[#22C55E]">
              <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
              Integrity monitoring active
            </span>
            <span className="text-xs font-medium text-[#22C55E]">
              {wsConnected || DEV_BYPASS_AUTH ? 'Connected' : 'Reconnecting'}
            </span>
            <span className="font-mono text-sm font-semibold text-[#E2E8F0]">{formatTimer(remainingSec)}</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
        {startError && (
          <p role="alert" className="mb-4 text-xs text-[#EF4444]">
            {startError}
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-5 items-start">
          <aside className="hidden md:block bg-[#161F33] border border-[#273249] rounded-lg p-4 space-y-2">
            <h2 className="text-xs font-medium text-[#94A3B8] mb-2">Questions</h2>
            {SAMPLE_QUESTIONS.map((q, idx) => {
              const answered = Boolean(answers[q.id]);
              const isCurrent = idx === currentIdx;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-left ${
                    isCurrent ? 'text-[#E2E8F0] font-medium bg-[#1E293B]' : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {answered ? (
                    <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                  ) : isCurrent ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E2E8F0] mx-1" />
                  ) : (
                    <Circle className="w-3 h-3 text-[#64748B]" />
                  )}
                  <span>Question {idx + 1}</span>
                </button>
              );
            })}
          </aside>

          <section className="md:col-span-3 bg-[#161F33] border border-[#273249] rounded-lg p-5 sm:p-6 space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs text-[#94A3B8]">
                Question {currentIdx + 1} of {SAMPLE_QUESTIONS.length} ·{' '}
                {currentQuestion.type === 'mcq' ? 'Multiple choice' : 'Short answer'}
              </p>
              <h2 className="text-sm sm:text-base font-semibold text-[#E2E8F0]">{currentQuestion.prompt}</h2>
            </div>

            {currentQuestion.type === 'mcq' && currentQuestion.options ? (
              <div className="space-y-2.5">
                {currentQuestion.options.map((opt) => {
                  const selected = answers[currentQuestion.id] === opt;
                  return (
                    <label
                      key={opt}
                      className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-xs sm:text-sm cursor-pointer transition-colors ${
                        selected
                          ? 'border-[#6366F1] bg-[#1E293B]/80 text-[#E2E8F0]'
                          : 'border-[#273249] bg-[#0B1120]/40 text-[#CBD5E1] hover:border-[#334155]'
                      }`}
                    >
                      <input
                        type="radio"
                        name={currentQuestion.id}
                        checked={selected}
                        onChange={() => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt }))}
                        className="accent-[#6366F1]"
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <textarea
                rows={4}
                value={answers[currentQuestion.id] || ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
                placeholder="Write your answer..."
                className="w-full bg-[#0B1120] border border-[#273249] rounded-lg p-3 text-sm text-[#E2E8F0]"
              />
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(i - 1, 0))}
                className="px-4 py-2 rounded-md border border-[#334155] text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B] disabled:opacity-40"
              >
                Previous
              </button>

              <div className="flex flex-col sm:flex-row gap-2.5">
                {currentIdx < SAMPLE_QUESTIONS.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(i + 1, SAMPLE_QUESTIONS.length - 1))}
                    className="px-4 py-2 rounded-md bg-[#6366F1] sm:bg-[#1E293B] sm:border sm:border-[#334155] text-xs font-medium text-[#E2E8F0]"
                  >
                    Next
                  </button>
                )}
                <button
                  type="button"
                  disabled={ending}
                  onClick={() => void handleEndExam()}
                  className="px-4 py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3] disabled:opacity-50"
                >
                  {ending ? 'Submitting...' : 'Submit exam'}
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
