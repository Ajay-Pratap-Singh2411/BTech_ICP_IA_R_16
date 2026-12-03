import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShieldAlert, ShieldCheck, Clock, CheckCircle2 } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { api, ApiError } from '../../lib/api';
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
    prompt: 'Why should raw DOM mutation signals be batched before emitting over WebSocket?',
    options: [
      'To reduce client CPU and server/network load at scale',
      'Because browsers block single WebSocket messages',
      'To store full HTML snapshots in MongoDB',
      'To disable MutationObserver',
    ],
  },
  {
    id: 'q3',
    type: 'text' as const,
    prompt: 'Briefly explain why a single window.blur event should not immediately raise a HIGH flag.',
  },
];

export default function ExamPage() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [startError, setStartError] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number>(3600);

  const detectorRef = useRef<DetectorHandle | null>(null);

  const { data: exam, isLoading, isError, error } = useQuery({
    queryKey: ['exam', examId],
    queryFn: () => api.get<Exam>(`/exams/${examId}`),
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
      const res = await api.post<{ sessionId: string; wsToken: string }>(`/exams/${examId}/sessions`, {
        userAgent: navigator.userAgent,
        screen: { width: window.screen.width, height: window.screen.height },
      });

      setSessionId(res.sessionId);

      const socket = connectSocket(res.wsToken);
      socket.emit('session:join', { sessionId: res.sessionId, token: res.wsToken });

      detectorRef.current = startDetector({
        sessionId: res.sessionId,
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
      await api.post(`/sessions/${sessionId}/end`);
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

  return (
    <Layout>
      {isLoading && (
        <div className="h-48 rounded-lg bg-[#1E293B] border border-[#334155] animate-pulse" />
      )}

      {isError && (
        <div className="bg-[#1E293B] border border-[#EF4444]/40 rounded-lg p-6 text-sm text-[#EF4444]">
          {(error as Error).message}
        </div>
      )}

      {submitted && (
        <div className="max-w-lg mx-auto bg-[#1E293B] border border-[#334155] rounded-lg p-6 text-center space-y-4">
          <CheckCircle2 className="w-10 h-10 text-[#22C55E] mx-auto" />
          <h1 className="text-lg font-semibold text-[#E2E8F0]">Exam Session Ended</h1>
          <p className="text-sm text-[#94A3B8]">Your responses and session completion have been recorded.</p>
          <button
            type="button"
            onClick={() => navigate('/candidate/exams')}
            className="px-4 py-2 rounded bg-[#6366F1] text-white text-sm font-medium"
          >
            Back to My Exams
          </button>
        </div>
      )}

      {!isLoading && !isError && exam && !submitted && !sessionId && (
        <div className="max-w-2xl mx-auto bg-[#1E293B] border border-[#334155] rounded-lg p-6 space-y-5">
          <h1 className="text-xl font-semibold text-[#E2E8F0]">{exam.title}</h1>

          <div className="bg-[#0F172A] border border-[#3B82F6]/40 rounded-lg p-4 flex gap-3">
            <ShieldAlert className="w-5 h-5 text-[#3B82F6] shrink-0 mt-0.5" />
            <div className="space-y-1 text-sm">
              <p className="font-medium text-[#E2E8F0]">Integrity monitoring is active</p>
              <p className="text-xs text-[#94A3B8]">
                This exam monitors in-page overlay extensions and focus metadata only. No keystrokes,
                form text, screenshots, or webcam feeds are captured.
              </p>
            </div>
          </div>

          {startError && (
            <p role="alert" className="text-xs text-[#EF4444]">
              {startError}
            </p>
          )}

          <button
            type="button"
            disabled={starting}
            onClick={() => void handleStartExam()}
            className="w-full py-2.5 rounded bg-[#6366F1] text-white text-sm font-medium hover:bg-[#5558E3] disabled:opacity-50"
          >
            {starting ? 'Starting monitored session...' : 'Acknowledge & Start Exam'}
          </button>
        </div>
      )}

      {!isLoading && !isError && exam && !submitted && sessionId && (
        <div className="space-y-5">
          <div className="bg-[#1E293B] border border-[#334155] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-semibold text-[#E2E8F0]">{exam.title}</h1>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#22C55E]">
                <ShieldCheck className="w-3.5 h-3.5" />
                Integrity monitoring active (metadata only)
              </span>
            </div>

            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-mono text-sm text-[#E2E8F0]">
                <Clock className="w-4 h-4 text-[#94A3B8]" />
                {formatTimer(remainingSec)}
              </span>
              <button
                type="button"
                disabled={ending}
                onClick={() => void handleEndExam()}
                className="px-4 py-1.5 rounded bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3] disabled:opacity-50"
              >
                {ending ? 'Submitting...' : 'Submit & End'}
              </button>
            </div>
          </div>

          {startError && (
            <p role="alert" className="text-xs text-[#EF4444]">
              {startError}
            </p>
          )}

          <div className="space-y-4">
            {SAMPLE_QUESTIONS.map((q, idx) => (
              <div key={q.id} className="bg-[#1E293B] border border-[#334155] rounded-lg p-5 space-y-3">
                <p className="text-sm font-medium text-[#E2E8F0]">
                  {idx + 1}. {q.prompt}
                </p>

                {q.type === 'mcq' && q.options ? (
                  <div className="space-y-2">
                    {q.options.map((opt) => (
                      <label key={opt} className="flex items-center gap-2.5 text-sm text-[#E2E8F0] cursor-pointer">
                        <input
                          type="radio"
                          name={q.id}
                          checked={answers[q.id] === opt}
                          onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                          className="accent-[#6366F1]"
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <textarea
                    rows={3}
                    value={answers[q.id] || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Type your answer..."
                    className="w-full bg-[#0F172A] border border-[#334155] rounded p-3 text-sm text-[#E2E8F0]"
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </Layout>
  );
}
