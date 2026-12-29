import { useEffect, useState } from 'react';
import { Bell, BrainCircuit, CalendarCheck, Flame, Sparkles } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useEngagementStore } from '../../store/engagementStore';
import { tourPending, useTourStore } from '../../store/tourStore';
import { askForNotifications, permissionState, registerPushToken, reportPermission } from '../../lib/push';
import { toast, useToastStore } from '../../store/toastStore';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

/** Set once this browser profile has seen the introduction, whatever was chosen. */
const SEEN_KEY = 'gq-push-intro';
const seen = () => {
  try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; }
};
const markSeen = () => {
  try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
};

const BENEFITS = [
  { icon: BrainCircuit, text: 'Daily GATE Brain Challenges' },
  { icon: CalendarCheck, text: 'Important practice reminders' },
  { icon: Sparkles, text: 'Personalized preparation updates' },
  { icon: Flame, text: 'Stay consistent with your GATE preparation' }
];

export function PermissionPrompt({ onVisibleChange }: { onVisibleChange: (visible: boolean) => void }) {
  const userId = useAuthStore((s) => s.user?.id);
  const push = useEngagementStore((s) => s.data?.push);
  const tourOpen = useTourStore((s) => s.open);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // toasts sit over the bottom of the screen, where this box puts its only button on a phone
  const toasting = useToastStore((s) => s.toasts.length > 0);
  const available = push?.available ?? false;
  const ask = push?.askPermission ?? false;
  const config = push?.config ?? null;

  useEffect(() => {
    if (!userId || !available || !config) return;
    const state = permissionState();
    if (state === 'granted') {
      // already allowed: refresh the token quietly
      void reportPermission('granted');
      registerPushToken(config).catch(() => undefined);
      return;
    }
    if (state === 'denied' || state === 'unsupported') {
      void reportPermission(state);
      return;
    }
    // the guided tour for a new account goes first
    if (!ask || seen() || tourOpen || toasting || tourPending.isFor(userId)) return;
    const timer = window.setTimeout(() => setOpen(true), 1200);
    return () => window.clearTimeout(timer);
  }, [userId, available, ask, config?.appId, tourOpen, toasting]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => onVisibleChange(open), [open, onVisibleChange]);

  const enable = async () => {
    if (!config) return;
    setBusy(true);
    markSeen();
    try {
      const result = await askForNotifications(config);
      if (result === 'granted') toast.success('Notifications enabled', 'You will get your daily challenge here.');
      else if (result === 'denied') toast.info('Notifications are blocked', 'You can allow them later from your browser’s site settings.');
    } catch {
      toast.info('Could not finish setting up notifications', 'You can try again from Profile settings.');
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  // One action only, by design: nothing else closes it, and the browser's own box decides.
  return (
    <Modal open={open} onClose={() => undefined} hideClose size="sm">
      <div className="text-center" data-testid="push-intro">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-violet text-primary-foreground shadow-lg">
          <Bell className="h-8 w-8" />
        </span>
        <h2 className="mt-4 font-display text-xl font-extrabold text-foreground">Stay Ahead in Your GATE Preparation! 🎯</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Never miss your daily GATE challenges, important practice reminders and personalized learning updates.
        </p>
        <ul className="mt-4 space-y-2 text-left">
          {BENEFITS.map((b) => (
            <li key={b.text} className="flex items-center gap-3 rounded-xl border border-border bg-surface/60 px-3 py-2.5 text-sm font-medium text-foreground">
              <b.icon className="h-4 w-4 shrink-0 text-brand dark:text-primary" />
              {b.text}
            </li>
          ))}
        </ul>
        <Button size="lg" className="mt-5 w-full" loading={busy} onClick={enable} leftIcon={<Bell className="h-4 w-4" />}>
          Enable Notifications
        </Button>
      </div>
    </Modal>
  );
}
