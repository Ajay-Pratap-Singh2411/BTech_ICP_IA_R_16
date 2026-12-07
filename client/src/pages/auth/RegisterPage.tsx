import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Shield } from 'lucide-react';
import { z } from 'zod';
import { ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { User } from '../../types';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  role: z.enum(['CANDIDATE', 'PROCTOR', 'ADMIN']),
});

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<User['role']>('CANDIDATE');
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string; role?: string }>({});
  const [serverError, setServerError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setServerError('');
    setSuccessMessage('');

    const parsed = registerSchema.safeParse({ name, email, password, role });
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      setFieldErrors({
        name: flat.name?.[0],
        email: flat.email?.[0],
        password: flat.password?.[0],
        role: flat.role?.[0],
      });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const result = await register(parsed.data.name, parsed.data.email, parsed.data.password, parsed.data.role);
      if (result.approvalRequired) {
        setPassword('');
        setSuccessMessage('Your Proctor/Admin account request is pending approval by an administrator. You can log in after it is approved.');
        return;
      }
      navigate('/candidate/exams', { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Unable to register');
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
          <p className="text-xs text-[#94A3B8]">Create an account</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5" noValidate>
          <div>
            <label htmlFor="name" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Full name
            </label>
            <input
              id="name"
              type="text"
              placeholder="Aarav Sharma"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#64748B]"
            />
            {fieldErrors.name && <p className="mt-1 text-[11px] text-[#EF4444]">{fieldErrors.name}</p>}
          </div>

          <div>
            <label htmlFor="email" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="aarav@demo.com"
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
              autoComplete="new-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0] placeholder:text-[#64748B]"
            />
            {fieldErrors.password && <p className="mt-1 text-[11px] text-[#EF4444]">{fieldErrors.password}</p>}
          </div>

          <div>
            <label htmlFor="role" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Account role
            </label>
            <select
              id="role"
              value={role}
              onChange={(event) => setRole(event.target.value as User['role'])}
              className="w-full bg-[#0B1120] border border-[#273249] rounded-md px-3 py-2 text-xs text-[#E2E8F0]"
            >
              <option value="CANDIDATE">Candidate</option>
              <option value="PROCTOR">Proctor</option>
              <option value="ADMIN">Admin</option>
            </select>
            {fieldErrors.role && <p className="mt-1 text-[11px] text-[#EF4444]">{fieldErrors.role}</p>}
            {role !== 'CANDIDATE' && (
              <p className="mt-1 text-[10px] text-[#FBBF24]">
                Proctor/Admin access stays disabled until an administrator approves the request.
              </p>
            )}
          </div>

          {serverError && (
            <div role="alert" className="flex items-center gap-1.5 text-[11px] text-[#EF4444]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{serverError}</span>
            </div>
          )}

          {successMessage && (
            <div role="status" className="text-[11px] text-[#34D399]">
              {successMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2 rounded-md bg-[#6366F1] text-white text-xs font-medium hover:bg-[#5558E3] disabled:opacity-50"
          >
            {submitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="text-[11px] text-[#6366F1]">
          <Link to="/login" className="hover:underline">
            Already registered? Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
