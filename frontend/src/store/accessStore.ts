import { create } from 'zustand';
import { api } from '../lib/api';
import type { BillingStatus } from '../lib/types';

interface AccessState {
  status: BillingStatus | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<BillingStatus | null>;
  /** UI hint only. The server enforces every one of these decisions. */
  can: (featureKey: string) => boolean;
  reset: () => void;
}

export const useAccessStore = create<AccessState>((set, get) => ({
  status: null,
  loading: false,
  error: null,
  refresh: async () => {
    set({ loading: true });
    try {
      const status = await api.get<BillingStatus>('/billing/status');
      set({ status, loading: false, error: null });
      return status;
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : 'Could not load subscription status' });
      return null;
    }
  },
  can: (featureKey) => {
    const f = get().status?.features.find((x) => x.key === featureKey);
    return f ? f.allowed : true; // unknown/not loaded yet: do not flash a lock; the server decides
  },
  reset: () => set({ status: null, loading: false, error: null })
}));
