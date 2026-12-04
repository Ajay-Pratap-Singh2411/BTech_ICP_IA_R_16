import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Shield } from 'lucide-react';
import { z } from 'zod';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { getHomePathForRole } from '../../components/ProtectedRoute';
import type { UserRole } from '../../types';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: z.enum(['CANDIDATE', 'PROCTOR', 'ADMIN']),
});

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('CANDIDATE');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setServerError('');

    const parsed = loginSchema.safeParse({ email, password, role });
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        email: flat.email?.[0],
        password: flat.password?.[0],
      });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const user = await login(parsed.data.email, parsed.data.password, parsed.data.role);
      navigate(getHomePathForRole(user.role), { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div data-proctor="1" className="min-h-screen bg-[#0B1120] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#161F33] border border-[#273249] rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#E2E8F0]" />
            <h1 className="text-base font-semibold text-[#E2E8F0]">Overlay Proctor</h1>
          </div>
          <p className="text-xs text-[#94A3B8]">Sign in to continue</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5" noValidate>
          <div>
            <label htmlFor="email" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#64748B]"
            />
            {fieldErrors.email && <p className="mt-1 text-[11px] text-[#EF4444]">{fieldErrors.email}</p>}
          </div>

          <div>
            <label htmlFor="password" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#64748B]"
            />
            {fieldErrors.password && <p className="mt-1 text-[11px] text-[#EF4444]">{fieldErrors.password}</p>}
          </div>

          <div>
            <label htmlFor="role" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Sign in as
            </label>
            <select
              id="role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
            >
              <option value="CANDIDATE">Candidate</option>
              <option value="PROCTOR">Proctor</option>
              <option value="ADMIN">Admin</option>
            </select>
            <p className="mt-1 text-[10px] text-[#64748B]">Your selected role must match the role assigned to your account.</p>
          </div>

          {serverError && (
            <div role="alert" className="flex items-center gap-1.5 text-[11px] text-[#EF4444]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3] disabled:opacity-50"
          >
            {submitting ? 'Logging in...' : 'Log in'}
          </button>
        </form>

        <p className="text-[11px] text-[#94A3B8]">
          <Link to="/register" className="hover:underline">
            New candidate? Register
          </Link>
          <span className="block mt-1 text-[10px]">Registration creates candidate accounts only; elevated roles require authorized setup.</span>
        </p>
      </div>
    </div>
  );
}
