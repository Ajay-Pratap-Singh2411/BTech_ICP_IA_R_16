import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { api, ApiError } from '../../lib/api';
import type { PaginatedResult, User } from '../../types';

export default function UsersPage() {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'CANDIDATE' | 'PROCTOR'>('PROCTOR');
  const [errorMessage, setErrorMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.get<PaginatedResult<User>>('/users?limit=100'),
  });

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setErrorMessage('');
    setSaving(true);
    try {
      await api.post<User>('/users', { name, email, password, role });
      setName('');
      setEmail('');
      setPassword('');
      setShowForm(false);
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-users', 'assignments'] });
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'Unable to create user');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (user: User) => {
    setErrorMessage('');
    try {
      await api.patch(`/users/${user._id}`, { isActive: !user.isActive });
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-users', 'assignments'] });
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'Unable to update user');
    }
  };

  return (
    <Layout>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-[#E2E8F0]">Users</h1>
            <p className="text-xs text-[#94A3B8]">Manage accounts and approve pending Proctor/Admin requests.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowForm((open) => !open);
              setErrorMessage('');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3]"
          >
            <Plus className="w-3.5 h-3.5" />
            {showForm ? 'Cancel' : 'Add user'}
          </button>
        </div>

        {errorMessage && <p role="alert" className="text-xs text-[#EF4444]">{errorMessage}</p>}

        {showForm && (
          <form onSubmit={(event) => void handleCreate(event)} className="grid gap-3 sm:grid-cols-2 bg-[#161F33] border border-[#273249] rounded-lg p-4">
            <label className="text-[11px] text-[#94A3B8]">
              Full name
              <input required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]" />
            </label>
            <label className="text-[11px] text-[#94A3B8]">
              Email
              <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]" />
            </label>
            <label className="text-[11px] text-[#94A3B8]">
              Temporary password
              <input required minLength={6} maxLength={128} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]" />
            </label>
            <label className="text-[11px] text-[#94A3B8]">
              Role
              <select value={role} onChange={(event) => setRole(event.target.value as typeof role)} className="mt-1 w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]">
                <option value="PROCTOR">Proctor</option>
                <option value="CANDIDATE">Candidate</option>
              </select>
            </label>
            <button type="submit" disabled={saving} className="sm:col-span-2 py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium disabled:opacity-50">
              {saving ? 'Creating account...' : 'Create account'}
            </button>
          </form>
        )}

        {isLoading ? (
          <div className="h-40 rounded-lg bg-[#161F33] border border-[#273249] animate-pulse" />
        ) : isError ? (
          <div className="bg-[#161F33] border border-[#EF4444]/40 rounded-lg p-6 text-center space-y-3">
            <p role="alert" className="text-xs text-[#EF4444]">{(error as Error).message}</p>
            <button type="button" onClick={() => void refetch()} className="text-xs text-[#E2E8F0] underline">Retry</button>
          </div>
        ) : (
          <div className="bg-[#161F33] border border-[#273249] rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#273249] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Exams</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#273249]">
                {(data?.items || []).map((user) => (
                  <tr key={user._id} className="hover:bg-[#1E293B]/40">
                    <td className="px-4 py-3 font-medium text-[#E2E8F0]">{user.name}</td>
                    <td className="px-4 py-3 text-[#94A3B8]">{user.email}</td>
                    <td className="px-4 py-3 font-mono text-[#CBD5E1]">{user.role}</td>
                    <td className="px-4 py-3 font-mono text-[#E2E8F0]">{user.examsCount || 0}</td>
                    <td className="px-4 py-3 text-[#94A3B8]">{user.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}</td>
                    <td className="px-4 py-3 text-[#CBD5E1]">
                      {user.approvalStatus === 'PENDING' ? 'Pending approval' : user.isActive ? 'Active' : 'Inactive'}
                    </td>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => void toggleActive(user)} className="text-[#6366F1] hover:underline">
                        {user.isActive ? 'Deactivate' : user.approvalStatus === 'PENDING' ? 'Approve' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
                {data?.items.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-[#94A3B8]">No users yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>
  );
}
