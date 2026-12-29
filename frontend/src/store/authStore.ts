import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api, fetchDeviceChallenge, setAuthToken } from '../lib/api';
import { buildDeviceProof } from '../lib/deviceKey';
import { useAccessStore } from './accessStore';
import { useEngagementStore } from './engagementStore';
import { forgetPushToken, storedPushToken } from '../lib/push';
import type { AuthResponse, User } from '../lib/types';
import { tourPending } from './tourStore';

interface AuthState {
  token: string | null;
  user: User | null;
  hydrated: boolean;
  loadingUser: boolean;
  /** Why the user was signed out (shown on the login page). Not persisted. */
  notice: string | null;
  clearNotice: () => void;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    targetExamYear?: number;
    targetDepartment?: string;
  }) => Promise<User>;
  logout: (options?: { server?: boolean; notice?: string }) => void;
  fetchMe: () => Promise<User | null>;
  setUser: (user: User) => void;
  syncOnLoad: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      hydrated: false,
      loadingUser: false,
      notice: null,
      clearNotice: () => set({ notice: null }),

      login: async (email, password) => {
        const device = await buildDeviceProof(email, 'login', fetchDeviceChallenge);
        const data = await api.post<AuthResponse>('/auth/login', { email, password, device }, { auth: false });
        setAuthToken(data.token);
        set({ token: data.token, user: data.user, notice: null });
        return data.user;
      },

      register: async (payload) => {
        const device = await buildDeviceProof(payload.email, 'register', fetchDeviceChallenge);
        const data = await api.post<AuthResponse>('/auth/register', { ...payload, device }, { auth: false });
        setAuthToken(data.token);
        tourPending.set(data.user.id); // a brand-new account gets the guided tour
        set({ token: data.token, user: data.user, notice: null });
        return data.user;
      },

      logout: (options) => {
        // Ask the server to revoke the session first (best effort); the device slot stays registered.
        if (options?.server !== false && get().token) {
          // the server also retires this browser's push token, so a shared computer stays private
          void api.post('/auth/logout', { pushToken: storedPushToken() ?? undefined }).catch(() => undefined);
          forgetPushToken();
        }
        setAuthToken(null);
        useAccessStore.getState().reset();
        useEngagementStore.getState().reset();
        set({ token: null, user: null, notice: options?.notice ?? null });
      },

      fetchMe: async () => {
        const token = get().token;
        if (!token) return null;
        setAuthToken(token);
        set({ loadingUser: true });
        try {
          const user = await api.get<User>('/auth/me');
          set({ user, loadingUser: false });
          return user;
        } catch {
          set({ loadingUser: false });
          return null;
        }
      },

      setUser: (user) => set({ user }),

      syncOnLoad: () => {
        const token = get().token;
        setAuthToken(token);
        set({ hydrated: true });
        if (token) {
          void get().fetchMe();
        }
      }
    }),
    {
      name: 'gq-auth',
      partialize: (state) => ({ token: state.token, user: state.user }) as unknown as AuthState,
      onRehydrateStorage: () => (state) => {
        if (state) {
          setAuthToken(state.token);
          state.hydrated = true;
        }
      }
    }
  )
);
