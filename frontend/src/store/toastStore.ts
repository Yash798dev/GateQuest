import { create } from 'zustand';

export type ToastVariant = 'success' | 'error' | 'info' | 'xp' | 'achievement';

export interface Toast {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  duration: number;
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Omit<Toast, 'id' | 'duration'> & { duration?: number }) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

let counter = 0;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) => {
    const id = `toast_${Date.now()}_${counter++}`;
    const duration = toast.duration ?? (toast.variant === 'achievement' ? 6000 : 4200);
    set((state) => ({ toasts: [...state.toasts.slice(-4), { ...toast, id, duration }] }));
    if (duration > 0) {
      window.setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
      }, duration);
    }
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] })
}));

export const toast = {
  success: (title: string, description?: string) =>
    useToastStore.getState().push({ title, description, variant: 'success' }),
  error: (title: string, description?: string) =>
    useToastStore.getState().push({ title, description, variant: 'error', duration: 5200 }),
  info: (title: string, description?: string) =>
    useToastStore.getState().push({ title, description, variant: 'info' }),
  xp: (title: string, description?: string) =>
    useToastStore.getState().push({ title, description, variant: 'xp' }),
  achievement: (title: string, description?: string) =>
    useToastStore.getState().push({ title, description, variant: 'achievement', duration: 6000 })
};
