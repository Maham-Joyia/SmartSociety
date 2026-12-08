import { Building2, Clock, RefreshCw, ServerCrash, WifiOff } from 'lucide-react';
import { CONNECTION_ERROR_MESSAGES, type ConnectionErrorKind } from '../../services/api';

const ICONS = {
  network: WifiOff,
  timeout: Clock,
  unavailable: ServerCrash,
  server: ServerCrash,
} as const;

interface ConnectionErrorProps {
  kind: ConnectionErrorKind;
  onRetry: () => void;
  retrying: boolean;
  /** 'page' = full-screen card (route guards); 'inline' = compact banner (login/register forms). */
  variant?: 'page' | 'inline';
}

/** Shown when the session could not be verified because the server could not be reached. */
export function ConnectionError({ kind, onRetry, retrying, variant = 'page' }: ConnectionErrorProps) {
  const Icon = ICONS[kind];
  const message = CONNECTION_ERROR_MESSAGES[kind];

  const retryButton = (
    <button
      type="button"
      onClick={onRetry}
      disabled={retrying}
      aria-busy={retrying || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
        variant === 'page'
          ? 'w-full sm:w-auto bg-slate-900 px-4 py-2.5 text-sm text-white hover:bg-slate-800'
          : 'border border-amber-300 bg-white px-3 py-1.5 text-xs text-amber-900 hover:bg-amber-100'
      }`}
    >
      <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
      <span>{retrying ? 'Retrying...' : 'Try again'}</span>
    </button>
  );

  if (variant === 'inline') {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-start"
      >
        <Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold">Connection problem</p>
          <p className="mt-0.5 text-amber-800">{message}</p>
        </div>
        <div className="shrink-0">{retryButton}</div>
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

        <div className="mx-auto mt-8 flex h-14 w-14 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700">
          <Icon className="w-7 h-7" aria-hidden="true" />
        </div>

        <h1 className="mt-5 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">Connection problem</h1>
        <p role="alert" className="mt-3 text-sm leading-relaxed text-slate-600">
          {message}
        </p>
        <p className="mt-2 text-xs text-slate-500">Nothing has been changed. Your session will be checked again when you try again.</p>

        <div className="mt-8 flex justify-center">{retryButton}</div>
      </div>
    </main>
  );
}