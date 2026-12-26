import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api, setAuthToken } from '../lib/api';
import type { AuthResponse, User } from '../lib/types';

interface AuthState {
  token: string | null;
  user: User | null;
  hydrated: boolean;
  loadingUser: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    targetExamYear?: number;
    targetDepartment?: string;
  }) => Promise<User>;
  logout: () => void;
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

      login: async (email, password) => {
        const data = await api.post<AuthResponse>('/auth/login', { email, password }, { auth: false });
        setAuthToken(data.token);
        set({ token: data.token, user: data.user });
        return data.user;
      },

      register: async (payload) => {
        const data = await api.post<AuthResponse>('/auth/register', payload, { auth: false });
        setAuthToken(data.token);
        set({ token: data.token, user: data.user });
        return data.user;
      },

      logout: () => {
        setAuthToken(null);
        set({ token: null, user: null });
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
