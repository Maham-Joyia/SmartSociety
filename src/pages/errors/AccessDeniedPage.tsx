import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, LogIn, LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getDashboardPathForRole, type AccessDeniedLocationState } from '../../routes/ProtectedRoute';
import type { UserRole } from '../../services/api';

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Society Admin',
  resident: 'Resident',
  vendor: 'Service Provider',
};

export function AccessDeniedPage() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [switching, setSwitching] = useState(false);

  const attemptedRoute = (location.state as AccessDeniedLocationState | null)?.from;

  const handleSwitchAccount = async () => {
    setSwitching(true);
    try {
      await logout();
    } catch {
      // logout() clears the local session in its finally block even if the API call fails
    } finally {
      navigate('/login', { replace: true });
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3" role="status">
          <div className="w-8 h-8 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
          <p className="text-sm text-slate-600">Loading workspace...</p>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10 sm:px-6">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 shadow-sm text-center">
        <div className="flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Building2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <span className="text-xl font-bold tracking-tight text-slate-900 font-display">SmartSociety</span>
        </div>

        <div className="mx-auto mt-8 flex h-14 w-14 items-center justify-center rounded-full border border-red-200 bg-red-50 text-red-600">
          <ShieldAlert className="w-7 h-7" aria-hidden="true" />
        </div>

        <p className="mt-5 text-sm font-semibold tracking-[0.2em] text-red-600 tabular-nums">403</p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">Access denied</h1>

        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          {user
            ? 'You do not have permission to view this page with your current account.'
            : 'You do not have permission to view this page. Please sign in with an account that has access.'}
        </p>

        {(attemptedRoute || user) && (
          <dl className="mt-6 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 text-left text-sm">
            {attemptedRoute && (
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-xs font-medium text-slate-500">Requested page</dt>
                <dd className="font-mono text-xs text-slate-900 break-all">{attemptedRoute}</dd>
              </div>
            )}
            {user && (
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <dt className="text-xs font-medium text-slate-500">Signed in as</dt>
                <dd className="text-slate-900">
                  <span className="font-semibold">{ROLE_LABELS[user.role] ?? user.role}</span>
                  <span className="text-slate-500"> · {user.email}</span>
                </dd>
              </div>
            )}
          </dl>
        )}

        <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-center">
          {user ? (
            <>
              <button
                type="button"
                onClick={handleSwitchAccount}
                disabled={switching}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>{switching ? 'Signing out...' : 'Switch account'}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate(getDashboardPathForRole(user.role), { replace: true })}
                disabled={switching}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Return to Dashboard</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Go to Sign In</span>
            </button>
          )}
        </div>
      </div>
    </main>
  );
}