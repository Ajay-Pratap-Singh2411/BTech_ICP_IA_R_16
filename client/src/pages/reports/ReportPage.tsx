import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Layout } from '../../components/Layout';
import { SeverityBadge } from '../../components/StatusBadge';
import { api, getExportUrl } from '../../lib/api';
import { DEV_BYPASS_AUTH } from '../../lib/auth';
import type { FlagVerdict, Severity } from '../../types';

interface ExamReport {
  examTitle: string;
  flagsByType: Array<{ code: string; count: number }>;
  candidates: Array<{
    sessionId: string;
    name: string;
    highest: Severity;
    high: number;
    medium: number;
    low: number;
    verdict: FlagVerdict;
  }>;
}

const PREVIEW_REPORT: ExamReport = {
  examTitle: 'DBMS Mid-Term',
  flagsByType: [
    { code: 'Known fingerprint', count: 4 },
    { code: 'Fixed high z node', count: 3 },
    { code: 'Persistent overlay', count: 2 },
    { code: 'Window blur', count: 1 },
  ],
  candidates: [
    { sessionId: 's1', name: 'Aarav Sharma', highest: 'HIGH', high: 1, medium: 0, low: 1, verdict: 'PENDING' },
    { sessionId: 's9', name: 'Vivaan Joshi', highest: 'HIGH', high: 1, medium: 2, low: 0, verdict: 'SUSPICIOUS' },
    { sessionId: 's3', name: 'Kabir Singh', highest: 'MED', high: 0, medium: 1, low: 0, verdict: 'CLEARED' },
    { sessionId: 's6', name: 'Meera Iyer', highest: 'LOW', high: 0, medium: 0, low: 1, verdict: 'PENDING' },
  ],
};

export default function ReportPage() {
  const { examId } = useParams<{ examId: string }>();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['exam-report', examId],
    queryFn: async () => {
      try {
        return await api.get<ExamReport>(`/exams/${examId}/report`);
      } catch (err) {
        if (DEV_BYPASS_AUTH) {
          return PREVIEW_REPORT;
        }
        throw err;
      }
    },
    enabled: Boolean(examId),
  });

  const maxCount = Math.max(...(data?.flagsByType.map((f) => f.count) || [1]), 1);

  return (
    <Layout>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-lg font-semibold text-[#E2E8F0]">
            Integrity report {data?.examTitle ? `· ${data.examTitle}` : ''}
          </h1>

          {examId && (
            <div className="flex items-center gap-2">
              <a
                href={getExportUrl(examId, 'csv')}
                className="px-3 py-1.5 rounded-md border border-[#334155] text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B]"
              >
                Export CSV
              </a>
              <a
                href={getExportUrl(examId, 'pdf')}
                className="px-3 py-1.5 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3]"
              >
                Export PDF
              </a>
            </div>
          )}
        </div>

        {isLoading && <div className="h-48 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />}

        {isError && (
          <div className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-6 text-xs text-[#EF4444]">
            {(error as Error).message}
          </div>
        )}

        {data && (
          <>
            <div className="bg-[#161F33] border border-[#273249] rounded-lg p-5 space-y-3">
              <h2 className="text-xs font-semibold text-[#E2E8F0]">Flags by type</h2>
              <div className="space-y-2.5">
                {data.flagsByType.map((item) => (
                  <div key={item.code} className="grid grid-cols-12 items-center gap-3 text-xs">
                    <span className="col-span-4 sm:col-span-3 text-[#94A3B8] truncate">{item.code}</span>
                    <div className="col-span-7 sm:col-span-8">
                      <div
                        className="h-3 rounded bg-[#6366F1]"
                        style={{ width: `${Math.max((item.count / maxCount) * 100, 8)}%` }}
                      />
                    </div>
                    <span className="col-span-1 font-mono text-[#E2E8F0] text-right">{item.count}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#161F33] border border-[#273249] rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#273249] text-[#94A3B8]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Candidate</th>
                    <th className="px-4 py-3 font-medium">Highest</th>
                    <th className="px-4 py-3 font-medium">High</th>
                    <th className="px-4 py-3 font-medium">Medium</th>
                    <th className="px-4 py-3 font-medium">Low</th>
                    <th className="px-4 py-3 font-medium">Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#273249]">
                  {data.candidates.map((row) => (
                    <tr key={row.sessionId}>
                      <td className="px-4 py-3 font-medium text-[#E2E8F0]">{row.name}</td>
                      <td className="px-4 py-3">
                        <SeverityBadge severity={row.highest} />
                      </td>
                      <td className="px-4 py-3 font-mono text-[#E2E8F0]">{row.high}</td>
                      <td className="px-4 py-3 font-mono text-[#E2E8F0]">{row.medium}</td>
                      <td className="px-4 py-3 font-mono text-[#E2E8F0]">{row.low}</td>
                      <td className="px-4 py-3 text-[#CBD5E1]">
                        {row.verdict.charAt(0) + row.verdict.slice(1).toLowerCase()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
