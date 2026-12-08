import { MutationCache, QueryClient, hashKey, type QueryKey } from '@tanstack/react-query';
import { getAuthEpoch } from '../services/api';

// The single QueryClient of the application (provided in App.tsx).
// It only imports the plain API module (which imports no application code), so there are no
// circular imports between the API client, AuthContext and this file.

/** TanStack Query key of the current-session query (GET /auth/session). */
export const SESSION_QUERY_KEY = ['auth', 'session'] as const;

// Query keys whose data is the same for every visitor and may survive sign-in/sign-out.
// 'auth' holds the session itself; 'public-units' is GET /units, which needs no login (register page).
const SHARED_QUERY_ROOTS = new Set<string>(['auth', 'public-units']);

/** True for queries holding data that belongs to the signed-in account. */
export function isAccountScopedQueryKey(queryKey: QueryKey): boolean {
  return !SHARED_QUERY_ROOTS.has(String(queryKey[0]));
}

// Account the cache currently belongs to ('anonymous' when nobody is signed in).
// Every account-scoped query key is hashed together with it, so the same key
// (e.g. ['bookings'] for a resident and for a vendor) maps to separate cache entries per account,
// and a late query response for a previous account can never fill the current account's entry.
let cacheScope = 'anonymous';

export function setQueryCacheScope(accountId: string | null): void {
  cacheScope = accountId ? `account:${accountId}` : 'anonymous';
}

function accountScopedQueryKeyHash(queryKey: QueryKey): string {
  return isAccountScopedQueryKey(queryKey) ? hashKey([cacheScope, ...queryKey]) : hashKey(queryKey);
}

function isAuthMutation(mutation: { options: { mutationKey?: QueryKey } }): boolean {
  return mutation.options.mutationKey?.[0] === 'auth';
}

/** Thrown instead of running the success callbacks of a mutation started by a previous account. */
export class StaleAccountMutationError extends Error {
  constructor() {
    super('This action belonged to a previous session and was discarded.');
    this.name = 'StaleAccountMutationError';
  }
}

// Auth epoch at the moment each business mutation started (see services/api.ts).
const mutationEpochs = new WeakMap<object, number>();

const mutationCache = new MutationCache({
  onMutate: (_variables, mutation) => {
    mutationEpochs.set(mutation, getAuthEpoch());
  },
  // Runs before a mutation's own onSuccess callbacks. If the signed-in account changed while the
  // mutation was running (logout, expiry, login), its success callbacks (which may call
  // setQueryData or invalidateQueries) must not touch the new account's cache: throwing here skips
  // them and turns the result into an error instead.
  onSuccess: (_data, _variables, _context, mutation) => {
    if (isAuthMutation(mutation)) return;
    const startedInEpoch = mutationEpochs.get(mutation);
    if (startedInEpoch !== undefined && startedInEpoch !== getAuthEpoch()) {
      throw new StaleAccountMutationError();
    }
  },
});

export const queryClient = new QueryClient({
  mutationCache,
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
      queryKeyHashFn: accountScopedQueryKeyHash,
    },
  },
});

/**
 * Removes everything that belongs to an account, at every authentication boundary
 * (login, registration, logout, session expiry): cancels in-flight private queries,
 * drops their cached data, and clears the state of business mutations (forms, results).
 * Shared public queries and the auth mutations themselves are kept.
 */
export function clearPrivateCache(client: QueryClient): void {
  const isPrivate = (query: { queryKey: QueryKey }) => isAccountScopedQueryKey(query.queryKey);
  void client.cancelQueries({ predicate: isPrivate });
  client.removeQueries({ predicate: isPrivate });

  const cache = client.getMutationCache();
  for (const mutation of cache.getAll()) {
    if (!isAuthMutation(mutation)) {
      cache.remove(mutation);
    }
  }
}