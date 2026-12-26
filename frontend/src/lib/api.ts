// Thin fetch wrapper around the Express API.
import { signRequest } from './deviceKey';

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

let authToken: string | null = null;
let unauthorizedHandler: ((info: { code?: string; message: string }) => void) | null = null;
/** serverClock - deviceClock. Requests are signed with the SERVER's time, so a wrong device date cannot lock anyone out. */
let serverOffsetMs = 0;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function setUnauthorizedHandler(handler: (info: { code?: string; message: string }) => void) {
  unauthorizedHandler = handler;
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof ApiError && error.data && typeof error.data === 'object' ? (error.data as { code?: string }).code : undefined;
}

export const isPremiumRequired = (error: unknown): boolean => errorCode(error) === 'PREMIUM_REQUIRED';

/** One-time challenge the browser signs with its device key. */
export async function fetchDeviceChallenge(): Promise<string> {
  const data = await request<{ challenge: string }>('/auth/device/challenge', { auth: false });
  return data.challenge;
}

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function buildQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null && item !== '') search.append(key, String(item));
      }
    } else if (typeof value === 'boolean') {
      if (value) search.append(key, 'true');
    } else {
      search.append(key, String(value));
    }
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  auth?: boolean;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, auth = true } = options;
  const token = authToken;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && token) {
    headers.Authorization = `Bearer ${token}`;
    const proof = await signRequest(token, method, serverOffsetMs);
    if (proof) headers['X-Device-Proof'] = proof;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal
    });
  } catch (error: any) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError('Unable to reach the server. Check your connection and try again.', 0);
  }

  const serverTime = Number(response.headers.get('X-Server-Time'));
  if (Number.isFinite(serverTime) && serverTime > 0) serverOffsetMs = serverTime - Date.now();

  const text = await response.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const message =
      (data && typeof data === 'object' && (data.error || data.message)) ||
      (response.status === 429
        ? 'Too many requests. Please wait a moment and try again.'
        : `Request failed (${response.status})`);
    if (response.status === 401 && auth) {
      // Only react if this request used the CURRENT token (a late reply from an old session must not log out a new one).
      if (token && token === authToken) {
        authToken = null;
        unauthorizedHandler?.({ code: data?.code, message: typeof message === 'string' ? message : 'Please sign in again.' });
      }
    }
    throw new ApiError(typeof message === 'string' ? message : 'Request failed', response.status, data);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) => request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  del: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    request<T>(path, { ...options, method: 'DELETE' })
};

export function getErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
