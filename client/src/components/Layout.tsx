import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Shield } from 'lucide-react';
import { DEV_BYPASS_AUTH, useAuth } from '../lib/auth';

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();

  const isActive = (path: string) => location.pathname.startsWith(path);

  const navLinkClass = (path: string) =>
    `px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
      isActive(path) ? 'text-[#6366F1]' : 'text-[#94A3B8] hover:text-[#E2E8F0]'
    }`;

  const roleLabel =
    user?.role === 'ADMIN' ? 'Admin' : user?.role === 'PROCTOR' ? `${user.name} · Proctor` : `${user?.name} · Candidate`;

  return (
    <div data-proctor="1" className="min-h-screen bg-[#0B1120] text-[#E2E8F0] flex flex-col">
      <header className="border-b border-[#1E293B] bg-[#161F33]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-5 overflow-x-auto">
            <Link to="/" className="inline-flex items-center gap-2 font-semibold text-sm text-[#E2E8F0] shrink-0">
              <Shield className="w-4 h-4 text-[#E2E8F0]" />
              <span>Overlay Proctor</span>
            </Link>

            {user && (
              <nav className="flex items-center gap-2 shrink-0" aria-label="Main navigation">
                {(DEV_BYPASS_AUTH || user.role === 'CANDIDATE') && (
                  <Link to="/candidate/exams" className={navLinkClass('/candidate')}>
                    My exams
                  </Link>
                )}
                {(DEV_BYPASS_AUTH || user.role === 'ADMIN') && (
                  <>
                    <Link to="/admin/exams" className={navLinkClass('/admin/exams')}>
                      Exams
                    </Link>
                    <Link to="/admin/users" className={navLinkClass('/admin/users')}>
                      Users
                    </Link>
                    <Link to="/admin/fingerprints" className={navLinkClass('/admin/fingerprints')}>
                      Fingerprints
                    </Link>
                  </>
                )}
                {(DEV_BYPASS_AUTH || user.role === 'PROCTOR' || user.role === 'ADMIN') && (
                  <>
                    <Link to="/proctor/console" className={navLinkClass('/proctor')}>
                      Live console
                    </Link>
                    <Link to="/exams/demo-exam/report" className={navLinkClass('/exams')}>
                      Reports
                    </Link>
                  </>
                )}
              </nav>
            )}
          </div>

          {user && (
            <div className="flex items-center gap-3 shrink-0">
              <span className="hidden sm:inline text-xs text-[#94A3B8]">{roleLabel}</span>
              <button
                type="button"
                onClick={() => void logout()}
                className="px-3 py-1.5 rounded-md border border-[#334155] text-xs font-medium text-[#E2E8F0] hover:bg-[#1E293B]"
              >
                Log out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}
