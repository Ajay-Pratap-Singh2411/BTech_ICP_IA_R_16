import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { api } from '../../lib/api';
import { DEV_BYPASS_AUTH } from '../../lib/auth';
import { PREVIEW_EXAMS } from '../../lib/previewData';
import type { Exam, PaginatedResult } from '../../types';

export default function ExamsListPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['candidate-exams'],
    queryFn: async () => {
      try {
        return await api.get<PaginatedResult<Exam>>('/exams?limit=20');
      } catch (err) {
        if (DEV_BYPASS_AUTH) {
          return { items: PREVIEW_EXAMS, page: 1, limit: 20, total: PREVIEW_EXAMS.length, totalPages: 1 };
        }
        throw err;
      }
    },
  });

  const exams = data?.items || [];
  const now = Date.now();

  return (
    <Layout>
      <div className="space-y-5">
        <div>
          <h1 className="text-lg font-semibold text-[#E2E8F0]">My exams</h1>
          <p className="text-xs text-[#94A3B8]">Exams assigned to you</p>
        </div>

        {isLoading && (
          <div className="space-y-3">
            {[1, 2].map((n) => (
              <div key={n} className="h-16 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />
            ))}
          </div>
        )}

        {isError && (
          <div className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-6 text-center space-y-3">
            <p className="text-xs text-[#EF4444]">{(error as Error).message}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1E293B] border border-[#334155] text-xs text-[#E2E8F0]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!isLoading && !isError && exams.length === 0 && (
          <div className="bg-[#161F33] border border-[#273249] rounded-lg p-8 text-center text-xs text-[#94A3B8]">
            No exams are currently assigned to your account.
          </div>
        )}

        {!isLoading && !isError && exams.length > 0 && (
          <div className="space-y-3">
            {exams.map((exam) => {
              const startMs = new Date(exam.startAt).getTime();
              const endMs = new Date(exam.endAt).getTime();
              const isLive = now >= startMs && now <= endMs;
              const isUpcoming = now < startMs;

              return (
                <div
                  key={exam._id}
                  className="bg-[#161F33] border border-[#273249] rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <h2 className="text-sm font-semibold text-[#E2E8F0]">{exam.title}</h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      {isLive
                        ? `Live · ${new Date(exam.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–${new Date(exam.endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · 5 questions`
                        : isUpcoming
                          ? `Starts ${new Date(exam.startAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`
                          : `Ended ${new Date(exam.endAt).toLocaleDateString()}`}
                    </p>
                  </div>

                  {isLive ? (
                    <Link
                      to={`/candidate/exam/${exam._id}`}
                      className="px-4 py-1.5 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3]"
                    >
                      Open exam
                    </Link>
                  ) : (
                    <span className="px-4 py-1.5 rounded-md bg-[#0B1120] border border-[#273249] text-xs font-medium text-[#64748B]">
                      {isUpcoming ? 'Not yet open' : 'Closed'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}
