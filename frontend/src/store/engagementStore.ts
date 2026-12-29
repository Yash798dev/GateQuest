import { create } from 'zustand';
import { api } from '../lib/api';
import type { PushConfig } from '../lib/push';

export interface EngagementState {
  hasAttempted: boolean;
  totalAttempts: number;
  firstQuestionId: string | null;
  unread: number;
  notificationCentre: boolean;
  inactiveDashboard: { headline: string } | null;
  exitPopup: { title: string; body: string; cta: string; cooldownHours: number; maxShows: number; idleSeconds: number } | null;
  push: { available: boolean; askPermission: boolean; promptedAt: string | null; config: PushConfig | null };
  challenge: { id: string; completed: boolean; stats: ChallengeStats } | null;
}

export interface ChallengeStats {
  currentStreak: number;
  longestStreak: number;
  completed: number;
  correct: number;
  accuracy: number;
}

interface Store {
  data: EngagementState | null;
  loaded: boolean;
  refresh: () => Promise<void>;
  setUnread: (unread: number) => void;
  reset: () => void;
}

export const useEngagementStore = create<Store>((set) => ({
  data: null,
  loaded: false,
  refresh: async () => {
    try {
      const data = await api.get<EngagementState>('/engagement/state');
      set({ data, loaded: true });
    } catch {
      // engagement extras must never get in the way of studying
      set({ loaded: true });
    }
  },
  setUnread: (unread) => set((s) => (s.data ? { data: { ...s.data, unread } } : s)),
  reset: () => set({ data: null, loaded: false })
}));
