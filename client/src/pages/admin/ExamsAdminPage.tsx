import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { api, ApiError } from '../../lib/api';
import type { Exam, PaginatedResult, Sensitivity, User, UserRole } from '../../types';

function parseLocalDateTime(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;

  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const date = new Date(year, month - 1, day, hour, minute);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute
  ) {
    return null;
  }

  return date;
}

export default function ExamsAdminPage() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [sensitivity, setSensitivity] = useState<Sensitivity>('MEDIUM');
  const [candSearch, setCandSearch] = useState('');
  const [proctorSearch, setProctorSearch] = useState('');
  const [selectedCandidates, setSelectedCandidates] = useState<Set<string>>(new Set());
  const [selectedProctors, setSelectedProctors] = useState<Set<string>>(new Set());
  const [questions, setQuestions] = useState<NonNullable<Exam['questions']>>([]);
  const [questionPrompt, setQuestionPrompt] = useState('');
  const [questionType, setQuestionType] = useState<'MCQ' | 'TEXT'>('MCQ');
  const [questionOptions, setQuestionOptions] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['admin-exams'],
    queryFn: () => api.get<PaginatedResult<Exam>>('/exams?limit=50'),
  });

  const { data: usersData } = useQuery({
    queryKey: ['admin-users', 'assignments'],
    queryFn: () => api.get<PaginatedResult<User>>('/users?limit=100'),
  });
  const filterUsers = (role: UserRole, search: string) =>
    (usersData?.items || []).filter(
      (user) =>
        user.role === role &&
        user.isActive &&
        (!search ||
          user.name.toLowerCase().includes(search.toLowerCase()) ||
          user.email.toLowerCase().includes(search.toLowerCase())),
    );
  const candidateUsers = filterUsers('CANDIDATE', candSearch);
  const proctorUsers = filterUsers('PROCTOR', proctorSearch);

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError('');

    if (!title.trim() || !startAt.trim() || !endAt.trim() || questions.length === 0) {
      setFormError('Title, start time, end time, and at least one question are required.');
      return;
    }

    const startsAtDate = parseLocalDateTime(startAt);
    const endsAtDate = parseLocalDateTime(endAt);
    if (!startsAtDate || !endsAtDate) {
      setFormError('Enter start and end as YYYY-MM-DD HH:mm (for example, 2026-12-05 09:30).');
      return;
    }
    if (endsAtDate <= startsAtDate) {
      setFormError('The end time must be after the start time.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/exams', {
        title: title.trim(),
        startAt: startsAtDate.toISOString(),
        endAt: endsAtDate.toISOString(),
        sensitivity,
        candidateIds: Array.from(selectedCandidates),
        proctorIds: Array.from(selectedProctors),
        questions,
      });
      setEditing(false);
      setTitle('');
      setQuestions([]);
      await queryClient.invalidateQueries({ queryKey: ['admin-exams'] });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Failed to save exam');
    } finally {
      setSubmitting(false);
    }
  };

  const addQuestion = () => {
    const prompt = questionPrompt.trim();
    const options = questionType === 'MCQ'
      ? questionOptions.split('\n').map((option) => option.trim()).filter(Boolean)
      : [];
    if (!prompt || (questionType === 'MCQ' && options.length < 2)) {
      setFormError('Enter a question and at least two options for multiple choice.');
      return;
    }
    setQuestions((previous) => [
      ...previous,
      { id: `question-${Date.now()}-${previous.length}`, type: questionType, prompt, options },
    ]);
    setQuestionPrompt('');
    setQuestionOptions('');
    setFormError('');
  };

  const getExamStatusChip = (exam: Exam) => {
    const now = Date.now();
    const s = new Date(exam.startAt).getTime();
    const e = new Date(exam.endAt).getTime();
    if (now >= s && now <= e) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-mono bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/40">
          <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
          LIVE
        </span>
      );
    }
    if (now < s) {
      return (
        <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-mono bg-[#3B82F6]/15 text-[#3B82F6] border border-[#3B82F6]/40">
          SCHEDULED
        </span>
      );
    }
    return (
      <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-mono bg-[#94A3B8]/10 text-[#94A3B8] border border-[#475569]">
        ENDED
      </span>
    );
  };

  return (
    <Layout>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-lg font-semibold text-[#E2E8F0]">{editing ? 'Create or edit exam' : 'Exams'}</h1>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3]"
          >
            {!editing && <Plus className="w-3.5 h-3.5" />}
            {editing ? 'Back to list' : 'Create exam'}
          </button>
        </div>

        {editing ? (
          <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <div className="bg-[#161F33] border border-[#273249] rounded-lg p-5 space-y-4">
              {formError && <p role="alert" className="text-xs text-[#EF4444]">{formError}</p>}

              <div>
                <label htmlFor="exam-title" className="block text-[11px] text-[#94A3B8] mb-1">
                  Title
                </label>
                <input
                  id="exam-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="DBMS Mid-Term"
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                />
              </div>

              <div>
                <label htmlFor="startAt" className="block text-[11px] text-[#94A3B8] mb-1">
                  Starts at
                </label>
                <input
                  id="startAt"
                  type="text"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  placeholder="YYYY-MM-DD HH:mm"
                  autoComplete="off"
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                />
              </div>

              <div>
                <label htmlFor="endAt" className="block text-[11px] text-[#94A3B8] mb-1">
                  Ends at
                </label>
                <input
                  id="endAt"
                  type="text"
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                  placeholder="YYYY-MM-DD HH:mm"
                  autoComplete="off"
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                />
                <p className="mt-1 text-[10px] text-[#64748B]">Use your local time in YYYY-MM-DD HH:mm format.</p>
              </div>

              <div>
                <span className="block text-[11px] text-[#94A3B8] mb-1">Sensitivity</span>
                <div className="flex items-center gap-2 bg-[#0B1120] border border-[#273249] rounded-md p-1.5 text-xs">
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setSensitivity(lvl)}
                      className={`flex-1 py-1 rounded text-xs font-medium ${
                        sensitivity === lvl ? 'bg-[#1E293B] text-[#E2E8F0]' : 'text-[#94A3B8]'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-[#273249] pt-4">
                <h2 className="text-xs font-semibold text-[#E2E8F0]">Exam questions</h2>
                <select
                  aria-label="Question type"
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as 'MCQ' | 'TEXT')}
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                >
                  <option value="MCQ">Multiple choice</option>
                  <option value="TEXT">Short answer</option>
                </select>
                <textarea
                  value={questionPrompt}
                  onChange={(e) => setQuestionPrompt(e.target.value)}
                  placeholder="Question prompt"
                  rows={2}
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                />
                {questionType === 'MCQ' && (
                  <textarea
                    value={questionOptions}
                    onChange={(e) => setQuestionOptions(e.target.value)}
                    placeholder={'One option per line\nOption A\nOption B'}
                    rows={3}
                    className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                  />
                )}
                <button type="button" onClick={addQuestion} className="px-3 py-1.5 rounded border border-[#334155] text-xs text-[#E2E8F0]">
                  Add question
                </button>
                <ol className="list-decimal pl-5 text-xs text-[#94A3B8] space-y-1">
                  {questions.map((question, index) => (
                    <li key={question.id} className="flex items-start justify-between gap-2">
                      <span>{question.prompt}</span>
                      <button
                        type="button"
                        aria-label={`Remove question ${index + 1}`}
                        onClick={() => setQuestions((previous) => previous.filter((item) => item.id !== question.id))}
                        className="text-[#EF4444]"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="bg-[#161F33] border border-[#273249] rounded-lg p-5 space-y-4">
              <div className="space-y-2">
                <label htmlFor="cand-search" className="block text-[11px] text-[#94A3B8]">
                  Search candidates
                </label>
                <input
                  id="cand-search"
                  type="search"
                  value={candSearch}
                  onChange={(e) => setCandSearch(e.target.value)}
                  placeholder="Search by name or email"
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                />
                <div className="space-y-1.5 pt-1">
                  {candidateUsers.map((u) => (
                    <label key={u._id} className="flex items-center gap-2 text-xs text-[#E2E8F0] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedCandidates.has(u._id)}
                        onChange={() => toggleSet(setSelectedCandidates, u._id)}
                        className="accent-[#6366F1]"
                      />
                      <span>{u.name}</span>
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-[#64748B]">{selectedCandidates.size} selected</p>
              </div>

              <div className="space-y-2">
                <label htmlFor="proctor-search" className="block text-[11px] text-[#94A3B8]">
                  Search proctors
                </label>
                <input
                  id="proctor-search"
                  type="search"
                  value={proctorSearch}
                  onChange={(e) => setProctorSearch(e.target.value)}
                  placeholder="Search by name or email"
                  className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
                />
                <div className="space-y-1.5 pt-1">
                  {proctorUsers.map((u) => (
                    <label key={u._id} className="flex items-center gap-2 text-xs text-[#E2E8F0] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedProctors.has(u._id)}
                        onChange={() => toggleSet(setSelectedProctors, u._id)}
                        className="accent-[#6366F1]"
                      />
                      <span>{u.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3] disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Save exam'}
              </button>
            </div>
          </form>
        ) : isLoading ? (
          <div className="h-44 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />
        ) : isError ? (
          <div role="alert" className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-5 text-xs text-[#EF4444]">
            {(error as Error).message}
          </div>
        ) : (
          <div className="bg-[#161F33] border border-[#273249] rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#273249] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Window</th>
                  <th className="px-4 py-3 font-medium">Sensitivity</th>
                  <th className="px-4 py-3 font-medium">Candidates</th>
                  <th className="px-4 py-3 font-medium">Proctors</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#273249]">
                {(data?.items || []).map((exam) => (
                  <tr key={exam._id} className="hover:bg-[#1E293B]/40">
                    <td className="px-4 py-3 font-medium text-[#E2E8F0]">
                      <Link to={`/proctor/console/${exam._id}`} className="hover:text-[#6366F1]">
                        {exam.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8]">
                      {new Date(exam.startAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}–
                      {new Date(exam.endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-4 py-3 text-[#CBD5E1]">{exam.sensitivity}</td>
                    <td className="px-4 py-3 font-mono text-[#E2E8F0]">{exam.candidateIds.length}</td>
                    <td className="px-4 py-3 font-mono text-[#E2E8F0]">{exam.proctorIds.length}</td>
                    <td className="px-4 py-3">{getExamStatusChip(exam)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  );
}
