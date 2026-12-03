import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Layout } from '../../components/Layout';
import { PREVIEW_USERS } from '../../lib/previewData';

export default function UsersPage() {
  const [users] = useState(PREVIEW_USERS);

  return (
    <Layout>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-lg font-semibold text-[#E2E8F0]">Users</h1>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add user
          </button>
        </div>

        <div className="bg-[#161F33] border border-[#273249] rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#273249] text-[#94A3B8]">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Exams</th>
                <th className="px-4 py-3 font-medium">Added</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#273249]">
              {users.map((u) => (
                <tr key={u._id} className="hover:bg-[#1E293B]/40">
                  <td className="px-4 py-3 font-medium text-[#E2E8F0]">{u.name}</td>
                  <td className="px-4 py-3 text-[#94A3B8]">{u.email}</td>
                  <td className="px-4 py-3 font-mono text-[#CBD5E1]">{u.role}</td>
                  <td className="px-4 py-3 font-mono text-[#E2E8F0]">{u.examsCount}</td>
                  <td className="px-4 py-3 text-[#94A3B8]">{u.added}</td>
                  <td className="px-4 py-3">
                    {u.isActive ? (
                      <span
                        className={`inline-flex px-2 py-0.5 rounded text-[11px] font-mono border ${
                          u.role === 'PROCTOR'
                            ? 'bg-[#22C55E]/15 text-[#22C55E] border-[#22C55E]/40'
                            : 'bg-[#3B82F6]/15 text-[#3B82F6] border-[#3B82F6]/40'
                        }`}
                      >
                        ACTIVE
                      </span>
                    ) : (
                      <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-mono bg-[#94A3B8]/10 text-[#94A3B8] border border-[#475569]">
                        INACTIVE
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
