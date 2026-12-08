import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import {
  api,
  getAuthEpoch,
  getConnectionErrorKind,
  setInMemoryToken,
  setSessionExpiredHandler,
  startNewAuthEpoch,
  type AuthUser,
  type ConnectionErrorKind,
} from '../services/api';
import { SESSION_QUERY_KEY, clearPrivateCache, setQueryCacheScope } from '../config/queryClient';

interface ResidentProfile {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  block: string;
  unitNumber: string;
  unitId?: {
    _id: string;
    block: string;
    unitNumber: string;
    floor: number;
    unitType: string;
    address: string;
  };
}

type SocietyInfo = {
  _id: string;
  name: string;
  code: string;
  address: string;
  city: string;
  blocks: string[];
  emailNotificationsEnabled?: boolean;
};

/**
 * Cached result of the current-session query. TanStack Query is the single source of truth for
 * authenticated server state; this context only derives values from it.
 * GET /auth/session answers 200 with { authenticated: false } when nobody is signed in (never 401).
 */
type SessionData =
  | { authenticated: true; user: AuthUser; resident: ResidentProfile | null; society: SocietyInfo | null }
  | { authenticated: false };

const SIGNED_OUT: SessionData = { authenticated: false };

export type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'connection-error';

interface AuthContextValue {
  user: AuthUser | null;
  resident: ResidentProfile | null;
  society: SocietyInfo | null;
  /** True only while the very first session check has no answer yet. */
  loading: boolean;
  /** True after an active session was ended because the server rejected it (shown on the login page). */
  sessionExpired: boolean;
  sessionStatus: SessionStatus;
  /** Why the session could not be verified (only when no confirmed session is known). */
  connectionError: ConnectionErrorKind | null;
  /** Repeats the session check (ignored while a retry is already running). */
  retrySession: () => Promise<void>;
  retryingSession: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  phone: string;
  unitId: string;
}

interface AuthResponse {
  token?: string;
  user: AuthUser;
  resident?: ResidentProfile | null;
  society?: SocietyInfo | null;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const SESSION_REQUEST_TIMEOUT_MS = 10_000;
// Upper limit for the background cookie-cleanup request, so it can never block later sign-ins.
const COOKIE_CLEANUP_TIMEOUT_MS = 5000;

const LOGIN_MUTATION_KEY = ['auth', 'login'] as const;
const REGISTER_MUTATION_KEY = ['auth', 'register'] as const;
const LOGOUT_MUTATION_KEY = ['auth', 'logout'] as const;

export const SUPERSEDED_AUTH_MESSAGE = 'This sign-in was replaced by a newer sign-in or sign-out. Please try again.';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();

  // Local UI / coordination state only (no server data):
  const [sessionExpired, setSessionExpired] = useState(false);
  const [retryingSession, setRetryingSession] = useState(false);
  const retryInFlightRef = useRef(false);
  const lastConnectionErrorRef = useRef<ConnectionErrorKind | null>(null);
  // Login, registration, logout and cookie cleanup run strictly one after another, in the order
  // they were requested, so their Set-Cookie responses can never arrive out of order.
  const authQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  // Increases on every sign-in, sign-out and expiry request. A sign-in whose number is no longer
  // the latest when its answer arrives has been superseded and is discarded.
  const latestAuthOperationRef = useRef(0);

  const runSerially = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = authQueueRef.current.then(task, task);
    authQueueRef.current = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }, []);

  /** Removes finished auth mutations so passwords, tokens and user data are not kept in the cache. */
  const discardAuthMutations = useCallback(
    (mutationKey: QueryKey, resetObserver: () => void) => {
      resetObserver();
      const cache = queryClient.getMutationCache();
      for (const mutation of cache.findAll({ mutationKey })) {
        if (mutation.state.status !== 'pending') cache.remove(mutation);
      }
    },
    [queryClient]
  );

  const readSession = useCallback(
    () => queryClient.getQueryData<SessionData>(SESSION_QUERY_KEY),
    [queryClient]
  );

  /**
   * The only place that writes the session: cache entry, in-memory token and cache scope together.
   * Any session check still running (including pending retries) is cancelled first, so it can never
   * write its older answer afterwards. Cancelling reverts synchronously, before the new value is set.
   */
  const writeSession = useCallback(
    (next: SessionData, token?: string) => {
      void queryClient.cancelQueries({ queryKey: SESSION_QUERY_KEY, exact: true });
      if (!next.authenticated) {
        setInMemoryToken('');
      } else if (token) {
        setInMemoryToken(token);
      }
      setQueryCacheScope(next.authenticated ? next.user._id : null);
      queryClient.setQueryData<SessionData>(SESSION_QUERY_KEY, next);
    },
    [queryClient]
  );

  /** The signed-in session was rejected by the server: sign out locally and show the notice once. */
  const expireSession = useCallback(() => {
    if (readSession()?.authenticated !== true) return; // nobody signed in, or already handled
    latestAuthOperationRef.current += 1;
    startNewAuthEpoch(); // every response from the expired session is now outdated
    clearPrivateCache(queryClient);
    writeSession(SIGNED_OUT);
    setSessionExpired(true);
    // Best effort: ask the server to clear the stale cookie. A failure is ignored; nothing tells
    // the user that the server-side session was cleared.
    void runSerially(() =>
      api.post('/auth/logout', undefined, { skipSessionExpiry: true, timeout: COOKIE_CLEANUP_TIMEOUT_MS })
    ).catch(() => undefined);
  }, [queryClient, readSession, writeSession, runSerially]);

  const fetchSession = useCallback(
    async ({ signal }: { signal: AbortSignal }): Promise<SessionData> => {
      const epochAtStart = getAuthEpoch();
      // The abort signal lets TanStack Query cancel this request (and its retries) at auth boundaries.
      const res = await api.get('/auth/session', { timeout: SESSION_REQUEST_TIMEOUT_MS, signal });

      // A login, logout or expiry happened while this request was in flight: its answer is outdated.
      // Returning the current value leaves the newer session untouched.
      if (epochAtStart !== getAuthEpoch()) return readSession() ?? SIGNED_OUT;

      if (res.data?.authenticated && res.data.user) {
        const next: SessionData = {
          authenticated: true,
          user: res.data.user,
          resident: res.data.resident || null,
          society: res.data.society || null,
        };
        const previous = readSession();
        if (previous?.authenticated && previous.user._id !== next.user._id) {
          // A different account is now signed in (e.g. via another tab): drop the old account's data.
          startNewAuthEpoch();
          clearPrivateCache(queryClient);
        }
        if (res.data.token) setInMemoryToken(res.data.token);
        setQueryCacheScope(next.user._id);
        return next;
      }

      // The server confirms there is no valid session.
      if (readSession()?.authenticated) {
        expireSession(); // a signed-in session ended: same handling as a 401
        return readSession() ?? SIGNED_OUT;
      }
      setInMemoryToken('');
      setQueryCacheScope(null);
      return SIGNED_OUT;
    },
    [queryClient, readSession, expireSession]
  );

  const sessionQuery = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: fetchSession,
    // Session changes are written directly on login/logout/expiry, so re-checks are only needed
    // occasionally: when the window regains focus or the network reconnects, at most every 5 minutes.
    staleTime: 5 * 60_000,
    gcTime: Infinity,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    // Bounded retries for temporary connection problems only. A confirmed "signed out" answer is
    // a normal 200 response and a cancelled request is not a connection problem: neither is retried.
    retry: (failureCount, error) => getConnectionErrorKind(error) !== null && failureCount < 2,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
    // A failed check is only repeated by the user ("Try again"), never by components mounting.
    retryOnMount: false,
  });

  // Central 401 handling, called by the API client. A 401 only counts if its request was sent
  // in the current auth epoch; late responses from an earlier session are ignored.
  useEffect(() => {
    setSessionExpiredHandler((requestEpoch) => {
      if (requestEpoch !== getAuthEpoch()) return;
      expireSession();
    });
    return () => setSessionExpiredHandler(null);
  }, [expireSession]);

  /** Applies the answer of a successful login or registration (a new account boundary). */
  const applyAuthResponse = useCallback(
    (data: AuthResponse) => {
      startNewAuthEpoch(); // responses still in flight for the previous state are now outdated
      clearPrivateCache(queryClient);
      setSessionExpired(false);
      // Written directly: no extra GET /auth/session is needed right after login.
      writeSession(
        { authenticated: true, user: data.user, resident: data.resident || null, society: data.society || null },
        data.token
      );
    },
    [queryClient, writeSession]
  );

  const loginMutation = useMutation({
    mutationKey: LOGIN_MUTATION_KEY,
    gcTime: 0,
    mutationFn: async (credentials: { email: string; password: string }) =>
      (await api.post<AuthResponse>('/auth/login', credentials)).data,
  });

  const registerMutation = useMutation({
    mutationKey: REGISTER_MUTATION_KEY,
    gcTime: 0,
    mutationFn: async (payload: RegisterPayload) => (await api.post<AuthResponse>('/auth/register', payload)).data,
  });

  const logoutMutation = useMutation({
    mutationKey: LOGOUT_MUTATION_KEY,
    gcTime: 0,
    mutationFn: () => api.post('/auth/logout', undefined, { skipSessionExpiry: true }),
  });

  /** Shared flow of login and registration: queued, superseded answers discarded, mutation scrubbed. */
  const signIn = (send: () => Promise<AuthResponse>, mutationKey: QueryKey, resetObserver: () => void) => {
    const operation = ++latestAuthOperationRef.current;
    return runSerially(async () => {
      try {
        const data = await send();
        // A newer sign-in, sign-out or expiry was requested meanwhile: never let this older answer
        // overwrite it. (The newer operation runs after this one, so its cookie also wins.)
        if (operation !== latestAuthOperationRef.current) {
          throw new Error(SUPERSEDED_AUTH_MESSAGE);
        }
        applyAuthResponse(data);
        return data.user;
      } finally {
        discardAuthMutations(mutationKey, resetObserver);
      }
    });
  };

  const login = (email: string, password: string): Promise<AuthUser> =>
    signIn(() => loginMutation.mutateAsync({ email, password }), LOGIN_MUTATION_KEY, loginMutation.reset);

  const register = (payload: RegisterPayload): Promise<AuthUser> =>
    signIn(() => registerMutation.mutateAsync(payload), REGISTER_MUTATION_KEY, registerMutation.reset);

  const logout = async (): Promise<void> => {
    // A deliberate sign-out is not an expiry: no session-expired message. It takes effect locally
    // at once and supersedes any sign-in still in progress.
    latestAuthOperationRef.current += 1;
    setSessionExpired(false);
    startNewAuthEpoch();
    clearPrivateCache(queryClient);
    writeSession(SIGNED_OUT);
    await runSerially(async () => {
      try {
        await logoutMutation.mutateAsync(); // callers still see a failed logout request as an error
      } finally {
        discardAuthMutations(LOGOUT_MUTATION_KEY, logoutMutation.reset);
      }
    });
  };

  /** Re-reads user, resident profile and society information (e.g. after a profile update). */
  const refreshSession = useCallback(async (): Promise<void> => {
    await queryClient.refetchQueries({ queryKey: SESSION_QUERY_KEY, exact: true });
  }, [queryClient]);

  const retrySession = useCallback(async (): Promise<void> => {
    if (retryInFlightRef.current) return; // prevent duplicate retry requests
    retryInFlightRef.current = true;
    setRetryingSession(true);
    try {
      await queryClient.refetchQueries({ queryKey: SESSION_QUERY_KEY, exact: true });
    } finally {
      retryInFlightRef.current = false;
      setRetryingSession(false);
    }
  }, [queryClient]);

  // ---- Values derived from the session query (no second copy of server state) ----
  const session = sessionQuery.data;
  const authenticated = session?.authenticated === true ? session : null;

  // A connection error only matters while no confirmed session is known: a failed background
  // re-check keeps the last confirmed session (signed in or signed out).
  const currentConnectionError =
    session === undefined && sessionQuery.isError ? getConnectionErrorKind(sessionQuery.error) ?? 'server' : null;
  if (currentConnectionError) lastConnectionErrorRef.current = currentConnectionError;
  // While retrying, the query is "pending" again; keep showing the last error with retry feedback.
  const connectionError =
    currentConnectionError ?? (retryingSession && session === undefined ? lastConnectionErrorRef.current : null);

  const loading = session === undefined && connectionError === null;
  const sessionStatus: SessionStatus = authenticated
    ? 'authenticated'
    : session
      ? 'unauthenticated'
      : connectionError
        ? 'connection-error'
        : 'loading';

  return (
    <AuthContext.Provider
      value={{
        user: authenticated?.user ?? null,
        resident: authenticated?.resident ?? null,
        society: authenticated?.society ?? null,
        loading,
        sessionExpired,
        sessionStatus,
        connectionError,
        retrySession,
        retryingSession,
        login,
        register,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}