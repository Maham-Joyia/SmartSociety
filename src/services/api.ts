import axios from 'axios';

export type UserRole = 'resident' | 'vendor' | 'admin';

export interface AuthUser {
  _id: string;
  societyId: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  avatarUrl?: string;
  emailNotificationsEnabled?: boolean;
  residentId?: string;
  vendorId?: string;
}

export interface UnitItem {
  _id: string;
  block: string;
  unitNumber: string;
  floor: number;
  unitType: string;
  address: string;
  occupancyStatus: 'occupied' | 'vacant';
}

export interface ServiceCategoryItem {
  _id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  isActive: boolean;
}

export interface VendorItem {
  _id: string;
  businessName: string;
  description: string;
  categoryId: { _id: string; name: string; slug?: string; icon?: string } | string;
  contactPhone: string;
  contactEmail: string;
  profilePicture?: string;
  basePrice: number;
  priceUnit: string;
  availability: {
    isAvailable: boolean;
    days: string[];
    startHour: string;
    endHour: string;
  };
  averageRating: number;
  totalReviews: number;
  completedJobs: number;
  isActive: boolean;
  emailNotificationsEnabled?: boolean;
  recommendationScore?: number;
  matchReason?: string;
}

export interface BookingItem {
  _id: string;
  residentId: { _id: string; fullName: string; block: string; unitNumber: string; phone: string; email?: string };
  vendorId: { _id: string; businessName: string; contactPhone: string; basePrice: number; priceUnit: string; averageRating: number };
  categoryId: { _id: string; name: string };
  problemDescription: string;
  aiDetectedCategory?: string;
  scheduledDate: string;
  timeSlot: string;
  estimatedPrice: number;
  status: 'Pending' | 'Accepted' | 'Rejected' | 'In Progress' | 'Completed' | 'Cancelled';
  vendorNotes?: string;
  cancellationReason?: string;
  hasReview: boolean;
  createdAt: string;
}

export interface ComplaintItem {
  _id: string;
  residentId: { _id: string; fullName: string; block: string; unitNumber: string; phone?: string };
  departmentId?: { _id: string; name: string; code: string; headName: string } | null;
  title: string;
  description: string;
  category: string;
  locationBlock: string;
  unitNumber: string;
  evidenceUrl?: string;
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  isEmergencyFlagged: boolean;
  aiTriage?: {
    suggestedCategory: string;
    suggestedPriority: string;
    suggestedDepartment: string;
    reason: string;
  };
  status: 'Submitted' | 'Under Review' | 'Assigned' | 'In Progress' | 'Resolved' | 'Closed';
  adminNotes?: string;
  resolvedAt?: string | null;
  createdAt: string;
}

// Keep JWT strictly in JS memory rather than localStorage/sessionStorage
let inMemoryToken = '';

export function setInMemoryToken(token: string): void {
  inMemoryToken = token;
}

export function getInMemoryToken(): string {
  return inMemoryToken;
}

const configuredApiOrigin = import.meta.env.VITE_API_URL
  ? String(import.meta.env.VITE_API_URL).trim().replace(/\/$/, '')
  : '';

export const api = axios.create({
  baseURL: configuredApiOrigin ? `${configuredApiOrigin}/api` : '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartSociety',
  },
});

// ---------------------------------------------------------------------------
// Session expiry support. AuthContext registers the handler; this module never imports React.
// ---------------------------------------------------------------------------
declare module 'axios' {
  interface AxiosRequestConfig {
    /** Set to true when a 401 from this request is an expected answer, not an expired session. */
    skipSessionExpiry?: boolean;
    /** Auth epoch at the moment the request was sent (set automatically). */
    authEpoch?: number;
  }
}

// The auth epoch changes whenever the signed-in session changes (login, register, logout,
// expiry). Every request is stamped with the epoch it was sent in, so a late response from an
// older session can be recognised and ignored instead of affecting the newer session.
let authEpoch = 0;

export function getAuthEpoch(): number {
  return authEpoch;
}

export function startNewAuthEpoch(): number {
  authEpoch += 1;
  return authEpoch;
}

api.interceptors.request.use((config) => {
  config.authEpoch = authEpoch;
  if (inMemoryToken) {
    config.headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  return config;
});

// Auth endpoints where a 401 never means "your session expired":
// login (wrong email/password), register, logout and the initial session check.
const SESSION_EXPIRY_EXCLUDED_PATHS = ['/auth/login', '/auth/register', '/auth/logout', '/auth/session'];

let sessionExpiredHandler: ((requestEpoch: number) => void) | null = null;

export function setSessionExpiredHandler(handler: ((requestEpoch: number) => void) | null): void {
  sessionExpiredHandler = handler;
}

function isSessionExpiryResponse(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  // Only HTTP 401. Network failures (no response), 403 and 5xx are ignored.
  if (error.response?.status !== 401) return false;
  const config = error.config;
  if (!config || config.skipSessionExpiry) return false;
  const url = String(config.url || '').split('?')[0];
  return !SESSION_EXPIRY_EXCLUDED_PATHS.some((path) => url.endsWith(path));
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (isSessionExpiryResponse(error)) {
      sessionExpiredHandler?.(error.config?.authEpoch ?? -1);
    }
    // Always re-throw so the calling page still receives its normal error.
    return Promise.reject(error);
  }
);

export function getApiErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string } | undefined;
    if (data?.message) return data.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/**
 * Kinds of failure that mean "we could not get an answer", not "you are signed out".
 * Returns null for normal HTTP answers (2xx-4xx), which are never connection problems.
 */
export type ConnectionErrorKind = 'network' | 'timeout' | 'unavailable' | 'server';

export function getConnectionErrorKind(error: unknown): ConnectionErrorKind | null {
  if (!axios.isAxiosError(error)) return null;
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'timeout';
  if (!error.response) return error.code === 'ERR_CANCELED' ? null : 'network';
  const status = error.response.status;
  if (status === 502 || status === 503 || status === 504) return 'unavailable';
  if (status >= 500) return 'server';
  return null;
}

export const CONNECTION_ERROR_MESSAGES: Record<ConnectionErrorKind, string> = {
  network: 'We could not reach the SmartSociety server. Please check your internet connection and try again.',
  timeout: 'The SmartSociety server is taking too long to respond. Please try again in a moment.',
  unavailable: 'The SmartSociety server is temporarily unavailable. It may be starting up or under maintenance.',
  server: 'The SmartSociety server ran into an unexpected problem. Please try again in a moment.',
};