import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Target } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { useEngagementStore } from '../../store/engagementStore';
import { useTourStore } from '../../store/tourStore';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

const key = (userId: string) => `gq-exit-${userId}`;
const SESSION_KEY = 'gq-exit-session';

function history(userId: string): { count: number; lastAt: number } {
  try { return JSON.parse(localStorage.getItem(key(userId)) || '') as { count: number; lastAt: number }; } catch { return { count: 0, lastAt: 0 }; }
}

/** Pages where a learner is reading or answering: the popup never appears there. */
export const isStudying = (pathname: string, search: string) =>
  /\/(practice|mock-tests|challenge|tutor)/.test(pathname) || search.includes('questionId=');

export function ExitIntent({ suppressed }: { suppressed: boolean }) {
  const userId = useAuthStore((s) => s.user?.id);
  const popup = useEngagementStore((s) => s.data?.exitPopup ?? null);
  const questionId = useEngagementStore((s) => s.data?.firstQuestionId ?? null);
  const tourOpen = useTourStore((s) => s.open);
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const blocked = suppressed || tourOpen || isStudying(pathname, search);

  useEffect(() => {
    if (!userId || !popup || blocked) return;
    const show = () => {
      const past = history(userId);
      try {
        if (sessionStorage.getItem(SESSION_KEY)) return;
        if (past.count >= popup.maxShows || Date.now() - past.lastAt < popup.cooldownHours * 3600_000) return;
        sessionStorage.setItem(SESSION_KEY, '1');
        localStorage.setItem(key(userId), JSON.stringify({ count: past.count + 1, lastAt: Date.now() }));
      } catch {
        return;
      }
      setOpen(true);
      void api.post('/engagement/popup', { event: 'shown' }).catch(() => undefined);
    };

    // Desktop: the pointer leaves through the top of the window. Touch screens: a long idle pause.
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const onLeave = (e: MouseEvent) => {
      if (!e.relatedTarget && e.clientY <= 0) show();
    };
    let idle: number | undefined;
    const rearm = () => {
      window.clearTimeout(idle);
      idle = window.setTimeout(show, popup.idleSeconds * 1000);
    };
    const events = ['touchstart', 'scroll', 'keydown', 'click'] as const;
    // give the page a few seconds before it can react at all
    const arm = window.setTimeout(() => {
      if (touch) {
        events.forEach((name) => window.addEventListener(name, rearm, { passive: true }));
        rearm();
      } else {
        document.addEventListener('mouseout', onLeave);
      }
    }, 5000);
    return () => {
      window.clearTimeout(arm);
      window.clearTimeout(idle);
      document.removeEventListener('mouseout', onLeave);
      events.forEach((name) => window.removeEventListener(name, rearm));
    };
  }, [userId, popup, blocked]);

  if (!popup) return null;
  const go = () => {
    setOpen(false);
    void api.post('/engagement/popup', { event: 'clicked' }).catch(() => undefined);
    navigate(questionId ? `/app/pyq?questionId=${questionId}` : '/app/practice');
  };

  return (
    <Modal open={open} onClose={() => setOpen(false)} size="sm">
      <div className="pb-1 text-center" data-testid="exit-popup">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/20 text-brand dark:text-primary">
          <Target className="h-7 w-7" />
        </span>
        <h2 className="mt-3 font-display text-lg font-extrabold text-foreground">{popup.title}</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{popup.body}</p>
        <Button className="mt-4 w-full" onClick={go} rightIcon={<ArrowRight className="h-4 w-4" />}>
          {popup.cta}
        </Button>
      </div>
    </Modal>
  );
}
