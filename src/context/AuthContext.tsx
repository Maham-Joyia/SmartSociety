import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  api,
  getAuthEpoch,
  setInMemoryToken,
  setSessionExpiredHandler,
  startNewAuthEpoch,
  type AuthUser,
} from '../services/api';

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

interface AuthContextValue {
  user: AuthUser | null;
  resident: ResidentProfile | null;
  society: {
    _id: string;
    name: string;
    code: string;
    address: string;
    city: string;
    blocks: string[];
    emailNotificationsEnabled?: boolean;
  } | null;
  loading: boolean;
  /** True after an active session was ended because the server rejected it (shown on the login page). */
  sessionExpired: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    phone: string;
    unitId: string;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// Upper limit for the background cookie-cleanup request, so a hanging request can never block login.
const COOKIE_CLEANUP_TIMEOUT_MS = 5000;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [resident, setResident] = useState<ResidentProfile | null>(null);
  const [society, setSociety] = useState<AuthContextValue['society']>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  // Synchronous copy of "is someone signed in" (several 401s can arrive before React re-renders).
  const userRef = useRef<AuthUser | null>(null);
  // Pending POST /auth/logout. Login and register wait for it, so its cookie-clearing response
  // can never arrive after (and delete) the new session cookie.
  const cookieCleanupRef = useRef<Promise<void> | null>(null);

  const applySession = useCallback((data: { user: AuthUser; resident?: unknown; society?: unknown; token?: string }) => {
    if (data.token) setInMemoryToken(data.token);
    userRef.current = data.user;
    setUser(data.user);
    setResident((data.resident as ResidentProfile) || null);
    setSociety((data.society as AuthContextValue['society']) || null);
  }, []);

  /** Clears every piece of client-side session state. */
  const clearLocalSession = useCallback(() => {
    userRef.current = null;
    setInMemoryToken('');
    setUser(null);
    setResident(null);
    setSociety(null);
  }, []);

  /** Sends POST /auth/logout and remembers it until it settles. Never throws. */
  const startCookieCleanup = useCallback((): Promise<void> => {
    const request = api
      .post('/auth/logout', undefined, { skipSessionExpiry: true, timeout: COOKIE_CLEANUP_TIMEOUT_MS })
      .then(
        () => undefined,
        () => undefined
      );
    cookieCleanupRef.current = request;
    void request.then(() => {
      if (cookieCleanupRef.current === request) cookieCleanupRef.current = null;
    });
    return request;
  }, []);

  const waitForCookieCleanup = async (): Promise<void> => {
    if (cookieCleanupRef.current) await cookieCleanupRef.current;
  };

  /** The signed-in session was rejected by the server: sign out locally and show the notice once. */
  const expireSession = useCallback(() => {
    if (!userRef.current) return; // nobody signed in, or already handled
    startNewAuthEpoch(); // every response from the expired session is now outdated
    clearLocalSession();
    setSessionExpired(true);
    // Best effort: ask the server to clear the stale cookie. A failure is ignored; nothing tells
    // the user that the server-side session was cleared.
    void startCookieCleanup();
  }, [clearLocalSession, startCookieCleanup]);

  const refreshSession = useCallback(async () => {
    const epochAtStart = getAuthEpoch();
    try {
      const res = await api.get('/auth/session');
      // A login, logout or expiry happened while this request was in flight: its answer is outdated.
      if (epochAtStart !== getAuthEpoch()) return;

      if (res.data?.user) {
        applySession(res.data);
      } else if (userRef.current) {
        // Someone was signed in and the server says there is no valid session any more.
        expireSession();
      } else {
        clearLocalSession();
      }
    } catch {
      // Network failure or server error: this does not prove the session is invalid,
      // so the current state (signed in or not) is kept.
    } finally {
      setLoading(false);
    }
  }, [applySession, clearLocalSession, expireSession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Central 401 handling, called by the API client. A 401 only counts if its request was sent
  // in the current auth epoch; late responses from an earlier session are ignored.
  useEffect(() => {
    setSessionExpiredHandler((requestEpoch) => {
      if (requestEpoch !== getAuthEpoch()) return;
      expireSession();
    });
    return () => setSessionExpiredHandler(null);
  }, [expireSession]);

  const login = async (email: string, password: string): Promise<AuthUser> => {
    await waitForCookieCleanup();
    const res = await api.post('/auth/login', { email, password });
    startNewAuthEpoch();
    setSessionExpired(false);
    applySession(res.data);
    return res.data.user;
  };

  const register = async (payload: {
    fullName: string;
    email: string;
    password: string;
    phone: string;
    unitId: string;
  }): Promise<AuthUser> => {
    await waitForCookieCleanup();
    const res = await api.post('/auth/register', payload);
    startNewAuthEpoch();
    setSessionExpired(false);
    applySession(res.data);
    return res.data.user;
  };

  const logout = async (): Promise<void> => {
    // A deliberate sign-out is not an expiry: no session-expired message, and responses still
    // in flight from this session are outdated from now on.
    setSessionExpired(false);
    startNewAuthEpoch();
    clearLocalSession();
    const request = api.post('/auth/logout', undefined, { skipSessionExpiry: true });
    const settled = request.then(
      () => undefined,
      () => undefined
    );
    cookieCleanupRef.current = settled;
    void settled.then(() => {
      if (cookieCleanupRef.current === settled) cookieCleanupRef.current = null;
    });
    await request; // same as before: callers still see a failed logout request as an error
  };

  return (
    <AuthContext.Provider
      value={{ user, resident, society, loading, sessionExpired, login, register, logout, refreshSession }}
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