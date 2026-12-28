import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, BookOpen, Bot, CalendarDays, Crown, Flame, GraduationCap, HelpCircle, Home, Layers,
  MessageSquareHeart, MonitorSmartphone, Sparkles, StickyNote, Target, Timer, Trophy
} from 'lucide-react';
import { Button } from './ui/Button';
import { useAuthStore } from '../store/authStore';
import { tourPending, useTourStore } from '../store/tourStore';

interface Step {
  icon: typeof Home;
  title: string;
  body: string;
  /** Where the feature lives, in the words of the menu. */
  where?: string;
  /** Page whose menu entry is highlighted. */
  to?: string;
  /** Top-bar control to highlight instead. */
  anchor?: string;
}

const STEPS: Step[] = [
  { icon: Sparkles, title: 'Welcome to GATE QUEST', body: 'A quick tour of where everything is. Use Next to move on, or Skip if you would rather explore on your own.' },
  { icon: Home, title: 'Your dashboard', where: 'Start here → Dashboard', to: '/app', body: 'Your home page: daily quests, your progress so far and what to do next.' },
  { icon: Layers, title: 'Learn by subject', where: 'Start here → Learn by subject', to: '/app/subjects', body: 'Study one subject or topic at a time, with real GATE questions grouped the way the syllabus is.' },
  { icon: Target, title: 'Practice sets', where: 'Practice → Practice sets', to: '/app/practice', body: 'Pick a mode: subject, topic, weak areas, revision, quick mixed, full paper or your own filters. Answers are checked against the official keys, and similar questions are suggested.' },
  { icon: BookOpen, title: 'Previous year questions', where: 'Practice → Previous year Qs', to: '/app/pyq', body: 'Browse past GATE papers year by year, with their figures. Try a question first, then see the answer and explanation.' },
  { icon: Timer, title: 'Mock exams', where: 'Practice → Mock exams', to: '/app/mock-tests', body: 'Feel the real exam: full papers or custom timed tests in full screen, with a question palette, a scientific calculator and GATE marking.' },
  { icon: BarChart3, title: 'Analytics', where: 'Track & review → Analytics', to: '/app/analytics', body: 'See your accuracy by subject and topic, your study activity and the weak spots to work on.' },
  { icon: StickyNote, title: 'Notes & mistakes', where: 'Track & review → Notes & mistakes', to: '/app/library', body: 'Questions you get wrong are collected here for revision, along with your bookmarks and your own notes.' },
  { icon: CalendarDays, title: 'Study planner', where: 'Track & review → Study planner', to: '/app/planner', body: 'Plan short study sessions, tick them off and watch your week fill up.' },
  { icon: Trophy, title: 'Achievements', where: 'Community → Achievements', to: '/app/achievements', body: 'Earn XP by solving, climb levels and unlock badges.' },
  { icon: GraduationCap, title: 'Leaderboard', where: 'Community → Leaderboard', to: '/app/leaderboard', body: 'See how your XP compares with other students. Every score comes from real attempts.' },
  { icon: Bot, title: 'AI Tutor', where: 'Community → AI Tutor', to: '/app/tutor', body: 'Stuck on a concept or a question? Ask here. Answers draw on real GATE questions and official keys.' },
  { icon: Flame, title: 'Streak and XP', where: 'Top bar', anchor: 'streak', body: 'Attempt at least one question a day to keep your streak going. Your XP sits beside it.' },
  { icon: Crown, title: 'Your plan', where: 'Account → Premium', to: '/app/premium', body: 'Previous-year practice stays free. Mock exams, explanations, the AI Tutor and advanced analytics are Premium once your free trial ends.' },
  { icon: MonitorSmartphone, title: 'Your devices', where: 'Account → My devices', to: '/app/devices', body: 'Your account works on up to two registered devices, one at a time. Manage them here.' },
  { icon: MessageSquareHeart, title: 'Feedback', where: 'Community → Feedback', to: '/app/feedback', body: 'Found a problem or have an idea? Send it from here and it goes straight to our team.' },
  { icon: HelpCircle, title: 'You are ready', where: 'Top bar → Guide', anchor: 'guide', body: 'Open the Guide any time for a summary, or to take this tour again.' }
];

interface Box { top: number; left: number; width: number; height: number }

const GAP = 12;

function visible(selector: string): HTMLElement | null {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find((el) => el.getClientRects().length > 0) ?? null;
}

/** The control for this step on the current screen size. Phones keep most pages behind "More". */
function findTarget(step: Step): { el: HTMLElement | null; behindMore: boolean } {
  if (step.anchor) return { el: visible(`[data-tour="${step.anchor}"]`), behindMore: false };
  if (!step.to) return { el: null, behindMore: false };
  const direct = visible(`[data-testid="sidebar"] a[href="${step.to}"]`) ?? visible(`[data-tour="mobile-nav"] a[href="${step.to}"]`);
  if (direct) return { el: direct, behindMore: false };
  const more = visible('[data-tour="mobile-more"]');
  return { el: more, behindMore: Boolean(more) };
}

/** Beside a menu entry, above the bottom bar, below the top bar; otherwise centred. Always on screen. */
function place(box: Box | null, card: { width: number; height: number }) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clamp = (value: number, size: number, max: number) => Math.max(GAP, Math.min(value, max - size - GAP));
  if (!box) return { top: clamp((vh - card.height) / 2, card.height, vh), left: clamp((vw - card.width) / 2, card.width, vw) };
  const right = box.left + box.width;
  if (box.left < 280 && right + GAP + card.width < vw && vw >= 768) {
    return { top: clamp(box.top + box.height / 2 - card.height / 2, card.height, vh), left: right + GAP + 6 };
  }
  const below = box.top + box.height + GAP;
  const top = below + card.height < vh ? below : box.top - card.height - GAP;
  return { top: clamp(top, card.height, vh), left: clamp(box.left + box.width / 2 - card.width / 2, card.width, vw) };
}

function TourDialog({ onClose }: { onClose: () => void }) {
  const name = useAuthStore((s) => s.user?.displayName);
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [behindMore, setBehindMore] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  const measure = useCallback(() => {
    const target = findTarget(STEPS[index]);
    target.el?.scrollIntoView({ block: 'nearest' });
    const rect = target.el?.getBoundingClientRect();
    setBox(rect ? { top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8 } : null);
    setBehindMore(target.behindMore);
  }, [index]);

  useLayoutEffect(() => {
    measure();
    // the plan and streak chips arrive a moment after the page does
    const timer = window.setTimeout(measure, 350);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  useLayoutEffect(() => {
    if (card.current) setPosition(place(box, { width: card.current.offsetWidth, height: card.current.offsetHeight }));
  }, [box, index, behindMore]);

  // Focus follows the step. It waits a frame: the card is hidden until it has been placed, and on a
  // replay the Guide that started the tour still holds the focus.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() =>
      card.current?.querySelector<HTMLElement>('[data-tour-next]')?.focus({ preventScroll: true })
    );
    return () => window.cancelAnimationFrame(frame);
  }, [position, index]);

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  // listens on the window, so the keys work even if focus has slipped off the card
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, STEPS.length - 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
      else if (e.key === 'Tab') {
        // keep the keyboard inside the card while the page behind is covered
        const buttons = Array.from(card.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        buttons[at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[90]"
      // a tap on the dimmed page must not take focus away from the card
      onMouseDown={(e) => {
        if (!card.current?.contains(e.target as Node)) e.preventDefault();
      }}
    >
      {box ? (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-primary transition-all duration-300 ease-out"
          style={{ ...box, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.68)' }}
          data-testid="tour-spotlight"
        />
      ) : (
        <div className="absolute inset-0 bg-black/70" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        data-testid="product-tour"
        className="absolute max-h-[calc(100vh-24px)] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-2xl sm:p-5"
        style={position ?? { top: 0, left: 0, visibility: 'hidden' }}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-brand dark:text-primary">
            <step.icon className="h-4 w-4" />
          </span>
          <span className="text-2xs font-semibold tabular-nums text-muted-foreground">
            {index + 1} of {STEPS.length}
          </span>
        </div>
        <h2 id="tour-title" className="mt-3 font-display text-base font-bold text-foreground">
          {index === 0 && name ? `Welcome to GATE QUEST, ${name}` : step.title}
        </h2>
        {step.where ? (
          <p className="mt-0.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            {behindMore ? `Tap More → ${step.where.split('→').pop()?.trim()}` : step.where}
          </p>
        ) : null}
        <p id="tour-body" className="mt-2 text-sm leading-6 text-muted-foreground">{step.body}</p>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-secondary" aria-hidden>
          <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          {last ? <span /> : (
            <Button variant="ghost" size="sm" onClick={onClose}>
              Skip tour
            </Button>
          )}
          <div className="flex gap-2">
            {index > 0 ? (
              <Button variant="outline" size="sm" onClick={() => setIndex(index - 1)}>
                Back
              </Button>
            ) : null}
            <Button size="sm" onClick={() => (last ? onClose() : setIndex(index + 1))} data-tour-next>
              {last ? 'Start studying' : 'Next'}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Opens by itself for a newly registered account, and again whenever the Guide asks for it. */
export function ProductTour() {
  const userId = useAuthStore((s) => s.user?.id);
  const open = useTourStore((s) => s.open);
  const start = useTourStore((s) => s.start);
  const close = useTourStore((s) => s.close);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (userId && pathname === '/app' && tourPending.isFor(userId)) start();
  }, [userId, pathname, start]);

  // a replay started on another page begins from the dashboard, where every control is present
  useEffect(() => {
    if (open && pathname !== '/app') navigate('/app');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return open && pathname === '/app' ? <TourDialog onClose={close} /> : null;
}
