import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, FileQuestion, LogIn } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getDashboardPathForRole } from '../../routes/ProtectedRoute';

// Shown for any frontend URL that matches no route (App.tsx wildcard).
// Public: it does not require sign-in and reveals nothing beyond the URL the visitor typed.
export function NotFoundPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const requestedPath = `${location.pathname}${location.search}`;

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
      <title>Page not found | SmartSociety</title>
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 shadow-sm text-center">
        <div className="flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Building2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <span className="text-xl font-bold tracking-tight text-slate-900 font-display">SmartSociety</span>
        </div>

        <div className="mx-auto mt-8 flex h-14 w-14 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-600">
          <FileQuestion className="w-7 h-7" aria-hidden="true" />
        </div>

        <p className="mt-5 text-5xl sm:text-6xl font-bold tracking-tight text-slate-900 tabular-nums font-display" aria-hidden="true">
          404
        </p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          <span className="sr-only">404 – </span>Page not found
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          The page you are looking for does not exist or may have been moved. Check the address for typos, or
          {user ? ' return to your dashboard.' : ' sign in to continue.'}
        </p>

        <dl className="mt-6 rounded-xl border border-slate-200 bg-slate-50 text-left text-sm">
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <dt className="text-xs font-medium text-slate-500">Requested page</dt>
            <dd className="font-mono text-xs text-slate-900 break-all">{requestedPath}</dd>
          </div>
        </dl>

        <div className="mt-8 flex justify-center">
          {user ? (
            <button
              type="button"
              onClick={() => navigate(getDashboardPathForRole(user.role), { replace: true })}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Return to Dashboard</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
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