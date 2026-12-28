import { create } from 'zustand';

/** Id of a newly registered account that has not yet finished or skipped the tour. */
const PENDING_KEY = 'gq-tour-pending';

export const tourPending = {
  set(userId: string) {
    try { localStorage.setItem(PENDING_KEY, userId); } catch { /* ignore */ }
  },
  isFor(userId: string) {
    try { return localStorage.getItem(PENDING_KEY) === userId; } catch { return false; }
  },
  clear() {
    try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
  }
};

export const useTourStore = create<{ open: boolean; start: () => void; close: () => void }>((set) => ({
  open: false,
  start: () => set({ open: true }),
  close: () => {
    tourPending.clear();
    set({ open: false });
  }
}));
