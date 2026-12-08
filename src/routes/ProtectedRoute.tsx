import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ConnectionError } from '../components/common/ConnectionError';
import type { UserRole } from '../services/api';

export function getDashboardPathForRole(role: UserRole): string {
  if (role === 'admin') return '/admin/dashboard';
  if (role === 'vendor') return '/vendor/dashboard';
  return '/resident/dashboard';
}

/** Router state passed to /403 so the page can show which route was blocked. */
export interface AccessDeniedLocationState {
  from?: string;
}

export function ProtectedRoute({ allowedRoles }: { allowedRoles?: UserRole[] }) {
  const { user, loading, connectionError, retrySession, retryingSession } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
          <p className="text-sm text-slate-600">Loading workspace...</p>
        </div>
      </div>
    );
  }

  // The session could not be verified (server unreachable): never treat that as "signed out".
  if (!user && connectionError) {
    return <ConnectionError kind={connectionError} onRetry={() => void retrySession()} retrying={retryingSession} />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Wrong role: send to the dedicated 403 page. <Navigate> renders nothing, so no part of the
  // protected route (layout or page) is shown before the redirect. The backend still enforces
  // roles on every API request independently (authorize middleware).
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const state: AccessDeniedLocationState = {
      from: `${location.pathname}${location.search}`,
    };
    return <Navigate to="/403" replace state={state} />;
  }

  return <Outlet />;
}