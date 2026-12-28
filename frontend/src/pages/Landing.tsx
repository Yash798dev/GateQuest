import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, animate, motion, useInView, useScroll, useSpring } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Flame,
  Lock,
  Menu,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Timer,
  Trophy,
  X,
  Zap
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { Catalog } from '../lib/types';
import { formatNumber } from '../lib/format';
import { useThemeStore } from '../store/themeStore';
import { useAuthStore } from '../store/authStore';
import { Button } from '../components/ui/Button';
import { Skeleton, ErrorState } from '../components/ui/Feedback';
import { cn } from '../utils/cn';
import { WarmUp } from './landing/WarmUp';

const FEATURES = [
  {
    icon: BookOpen,
    title: 'PYQ Explorer that respects the paper',
    body: 'Browse every GATE question by year, paper, session and section. Filters, search, palette navigation and self-testing — with the original wording intact.'
  },
  {
    icon: Timer,
    title: 'Timed mocks with real scoring',
    body: 'Full-paper or custom mocks with the official marking scheme, negative marking, autosave and auto-submit. Results break down every subject — no invented ranks.'
  },
  {
    icon: BarChart3,
    title: 'Analytics that tell the truth',
    body: 'Accuracy, coverage, difficulty splits, weak topics and a 91-day activity map built entirely from your own attempts.'
  },
  {
    icon: Trophy,
    title: 'Gamification with real stakes',
    body: 'XP for first solves, daily quests, streaks, levels and badges that unlock from actual study events — never from fake activity.'
  },
  {
    icon: Bot,
    title: 'AI Tutor grounded in the bank',
    body: 'Ask about a question or a topic. Answers cite verified source questions, and the tutor clearly separates source-backed content from generated explanations.'
  },
  {
    icon: CalendarDays,
    title: 'A planner that adapts',
    body: 'Set a daily target and preferred subjects. The planner suggests revision based on your weak topics and overdue mistakes.'
  }
];

const QUEST = [
  { icon: BookOpen, level: 'Level 1', title: 'Pick your battle', body: 'A full previous-year paper, one subject, your weak areas, or the questions you missed last time.' },
  { icon: CheckCircle2, level: 'Level 2', title: 'Solve, and know instantly', body: 'MCQ, MSQ and NAT are graded on the server with the official key, including alternates and ranges.' },
  { icon: BarChart3, level: 'Level 3', title: 'See your weak spots', body: 'Accuracy by subject and topic comes from your own attempts, so you know what to revise next.' },
  { icon: Trophy, level: 'Boss level', title: 'Beat the mock exam', body: 'Full-length timed papers with negative marking, a question palette and an on-screen calculator.' }
];

const ROTATING = ['unfair advantage.', 'daily quest.', 'next rank.', 'secret weapon.'];

function RotatingWords() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % ROTATING.length), 2600);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="relative block h-[1.25em] overflow-hidden whitespace-nowrap text-[length:min(1em,9vw)] lg:text-[length:min(1em,4.7vw)]" aria-live="off">
      <AnimatePresence initial={false}>
        <motion.span
          key={ROTATING[index]}
          initial={{ y: '100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '-100%', opacity: 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="text-shimmer absolute inset-0"
        >
          {ROTATING[index]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Counts up from zero the first time it scrolls into view. */
function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const controls = animate(0, value, { duration: 1.4, ease: 'easeOut', onUpdate: (v) => setShown(Math.round(v)) });
    return () => controls.stop();
  }, [seen, value]);
  return <span ref={ref}>{formatNumber(shown)}</span>;
}

function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 32 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.6, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** A vertical path that draws itself as the visitor scrolls through the four levels. */
function QuestPath() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 75%', 'end 55%'] });
  const scaleY = useSpring(scrollYProgress, { stiffness: 90, damping: 22 });
  return (
    <div ref={ref} className="relative mt-12">
      <div className="absolute bottom-0 left-6 top-0 w-[3px] rounded-full bg-border md:left-1/2 md:-translate-x-1/2" aria-hidden />
      <motion.div style={{ scaleY }} className="absolute bottom-0 left-6 top-0 w-[3px] origin-top rounded-full bg-gradient-to-b from-primary via-orange-400 to-fuchsia-500 md:left-1/2 md:-ml-[1.5px]" aria-hidden />
      <ol className="space-y-8">
        {QUEST.map((step, i) => (
          <li key={step.title} className={cn('relative pl-16 md:w-1/2 md:pl-0', i % 2 === 0 ? 'md:pr-14' : 'md:ml-auto md:pl-14')}>
            <span
              className={cn(
                'absolute left-0 top-3 flex h-[52px] w-[52px] items-center justify-center rounded-2xl border-2 border-primary bg-background text-brand shadow-glow dark:text-primary',
                i % 2 === 0 ? 'md:left-auto md:-right-[26px]' : 'md:-left-[26px]'
              )}
              aria-hidden
            >
              <step.icon className="h-6 w-6" />
            </span>
            <Reveal>
              <div className="card card-hover p-5">
                <p className="text-2xs font-bold uppercase tracking-caps text-brand dark:text-primary">{step.level}</p>
                <h3 className="mt-1 font-display font-bold text-card">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{step.body}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Small moving picture for a feature tile. Decorative only. */
function TileArt({ kind }: { kind: number }) {
  if (kind === 1) {
    const colours = ['bg-green-600', 'bg-green-600', 'bg-red-600', 'bg-yellow-400', 'bg-green-600', 'bg-secondary', 'bg-yellow-400', 'bg-green-600', 'bg-secondary', 'bg-secondary', 'bg-red-600', 'bg-green-600'];
    return (
      <div className="grid grid-cols-6 gap-1.5" aria-hidden>
        {colours.map((c, i) => (
          <motion.i key={i} initial={{ scale: 0 }} whileInView={{ scale: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.07, type: 'spring' }} className={cn('h-7 rounded-md', c)} />
        ))}
      </div>
    );
  }
  if (kind === 2) {
    return (
      <div className="flex h-16 items-end gap-2" aria-hidden>
        {[35, 55, 42, 68, 60, 82, 96].map((h, i) => (
          <motion.i key={i} initial={{ height: 4 }} whileInView={{ height: `${h}%` }} viewport={{ once: true }} transition={{ delay: i * 0.08, duration: 0.6 }} className="flex-1 rounded-t-md bg-gradient-to-t from-primary/30 to-primary" />
        ))}
      </div>
    );
  }
  return null;
}

export default function Landing() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const token = useAuthStore((s) => s.token);

  const load = () => {
    setLoading(true);
    setError(null);
    api
      .get<Catalog>('/catalog', { auth: false })
      .then((data) => setCatalog(data))
      .catch((err) => setError(getErrorMessage(err, 'Could not load the question bank.')))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  // Both departments together. Everything else in this section describes the one the catalog was loaded for.
  const departments = (catalog?.departmentTotals ?? []).filter((d) => d.questionCount > 0);
  const totalQuestions = departments.reduce((sum, d) => sum + d.questionCount, 0);
  const shortName = (code?: string) => (code === 'EC' ? 'ECE' : 'CS');
  const catalogName = shortName(catalog?.exams[0]?.departmentCode);
  const split = departments.map((d) => `${d.questionCount.toLocaleString()} ${shortName(d.departmentCode)}`).join(' · ');

  const sessions = useMemo(
    () => catalog?.exams.reduce((sum, exam) => sum + exam.papers.reduce((pSum, paper) => pSum + paper.sessions.length, 0), 0) ?? 0,
    [catalog]
  );

  const yearBars = useMemo(() => {
    if (!catalog) return [];
    return catalog.exams
      .map((exam) => ({
        year: exam.year,
        count: exam.papers.reduce((sum, paper) => sum + paper.sessions.reduce((s, session) => s + session.questionCount, 0), 0)
      }))
      .sort((a, b) => a.year - b.year);
  }, [catalog]);

  const maxYear = Math.max(1, ...yearBars.map((y) => y.count));
  const yearRange = yearBars.length ? `${yearBars[0].year}–${yearBars[yearBars.length - 1].year}` : '';
  const subjectNames = catalog?.subjects.map((subject) => subject.subjectName) ?? [];

  // The hero spotlight follows the mouse through CSS variables, without re-rendering.
  const spotlight = (e: ReactPointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - box.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - box.top}px`);
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-background text-foreground">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[760px] overflow-hidden" aria-hidden>
        <div className="hero-grid absolute inset-0 opacity-60" />
        <div className="aurora -left-32 -top-40 bg-primary/30" />
        <div className="aurora -right-24 top-10 bg-fuchsia-500/20 [animation-delay:-6s]" />
        <div className="aurora left-1/3 top-72 bg-sky-500/20 [animation-delay:-12s]" />
      </div>

      <header className="relative z-20">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_8px_24px_-10px_hsl(var(--primary)/0.9)]">
              <Zap className="h-5 w-5" strokeWidth={2.4} />
            </span>
            <span className="leading-none">
              <span className="block whitespace-nowrap font-display leading-tight text-base font-extrabold tracking-tight">GATE QUEST</span>
              <span className="mt-0.5 hidden text-2xs font-medium uppercase tracking-caps text-muted-foreground sm:block">
                Learn · Practice · Level up
              </span>
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a href="#how" className="transition-colors hover:text-foreground">Your quest</a>
            <a href="#features" className="transition-colors hover:text-foreground">Features</a>
            <a href="#bank" className="transition-colors hover:text-foreground">Question bank</a>
            <a href="#trust" className="transition-colors hover:text-foreground">Answer integrity</a>
          </nav>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleTheme}
              className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
            {token ? (
              <Link to="/app">
                <Button size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>Open dashboard</Button>
              </Link>
            ) : (
              <>
                <Link to="/login" className="hidden sm:block">
                  <Button variant="ghost" size="sm">Sign in</Button>
                </Link>
                <Link to="/register">
                  <Button size="sm">Get started</Button>
                </Link>
              </>
            )}
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground md:hidden"
              aria-label="Toggle menu"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen ? (
          <div className="border-t border-border bg-card/95 px-4 py-3 backdrop-blur md:hidden">
            <div className="flex flex-col gap-1 text-sm">
              <a href="#features" onClick={() => setMenuOpen(false)} className="rounded-lg px-2 py-2 hover:bg-secondary">Features</a>
              <a href="#bank" onClick={() => setMenuOpen(false)} className="rounded-lg px-2 py-2 hover:bg-secondary">Question bank</a>
              <a href="#how" onClick={() => setMenuOpen(false)} className="rounded-lg px-2 py-2 hover:bg-secondary">How it works</a>
              <a href="#trust" onClick={() => setMenuOpen(false)} className="rounded-lg px-2 py-2 hover:bg-secondary">Answer integrity</a>
              <Link to="/login" onClick={() => setMenuOpen(false)} className="rounded-lg px-2 py-2 hover:bg-secondary">Sign in</Link>
            </div>
          </div>
        ) : null}
      </header>

      <main className="relative z-10">
        {/* Hero */}
        <section onPointerMove={spotlight} className="spotlight relative">
          <div className="relative mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-12 px-4 pb-16 pt-10 sm:px-6 sm:pt-16 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
            <div className="min-w-0">
              <Reveal>
                <p className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-brand dark:text-primary">
                  <Sparkles className="h-3.5 w-3.5" /> GATE CS &amp; ECE previous-year questions
                </p>
              </Reveal>
              <Reveal delay={0.08}>
                <h1 className="mt-5 font-display font-extrabold text-hero">
                  Turn past papers into your <RotatingWords />
                </h1>
              </Reveal>
              <Reveal delay={0.16}>
                <p className="mt-5 max-w-xl text-pretty text-base leading-8 text-muted-foreground sm:text-lg">
                  Preparing for GATE, but make it a game. Solve real questions, earn XP, keep your streak and watch your weak topics shrink.
                </p>
              </Reveal>
              <Reveal delay={0.24} className="mt-7 flex flex-col gap-3 sm:flex-row">
                <Link to={token ? '/app/practice' : '/register'}>
                  <Button size="lg" className="w-full !rounded-full !px-8 sm:w-auto" rightIcon={<ArrowRight className="h-4 w-4" />}>
                    Start your quest, free
                  </Button>
                </Link>
                <a href="#how">
                  <Button size="lg" variant="outline" className="w-full !rounded-full sm:w-auto">See how it works</Button>
                </a>
              </Reveal>
              <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-success" /> No credit card</span>
                <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-success" /> Official answer keys</span>
                <span className="inline-flex items-center gap-1.5"><Lock className="h-4 w-4 text-success" /> Your data stays yours</span>
              </div>
            </div>

            <Reveal delay={0.2} className="relative min-w-0">
              <span className="float-chip -left-3 -top-5 text-warning sm:-left-8"><Flame className="h-4 w-4" /> Streaks</span>
              <span className="float-chip -right-2 -top-6 text-success [animation-delay:-2s]"><Zap className="h-4 w-4" /> Earn XP</span>
              <WarmUp signedIn={Boolean(token)} />
            </Reveal>
          </div>
        </section>

        {/* Subject ticker */}
        {subjectNames.length > 0 ? (
          <div className="marquee border-y border-border bg-surface/50 py-4" aria-label="Subjects covered">
            <ul className="marquee-track">
              {[...subjectNames, ...subjectNames].map((name, i) => (
                <li key={i} aria-hidden={i >= subjectNames.length} className="flex shrink-0 items-center gap-6 pr-6 font-display text-xl font-semibold text-muted-foreground">
                  {name} <Sparkles className="h-4 w-4 text-brand dark:text-primary" />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Quest path */}
        <section id="how" className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 sm:py-24">
          <Reveal className="text-center">
            <p className="text-xs font-bold uppercase tracking-caps text-brand dark:text-primary">Your quest</p>
            <h2 className="mt-2 font-display font-bold text-page">
              Four levels from <em className="text-brand dark:text-primary">nervous</em> to ready.
            </h2>
          </Reveal>
          <QuestPath />
        </section>

        {/* Features */}
        <section id="features" className="border-y border-border bg-surface/40">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
            <Reveal className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-caps text-brand dark:text-primary">Built for focus</p>
              <h2 className="mt-2 font-display font-bold text-page">Everything in one place.</h2>
            </Reveal>
            <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature, i) => (
                <Reveal key={feature.title} delay={(i % 3) * 0.08}>
                  <motion.div whileHover={{ y: -6 }} className="card flex h-full flex-col p-6">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/30 to-fuchsia-500/20 text-brand dark:text-primary">
                      <feature.icon className="h-6 w-6" />
                    </span>
                    <h3 className="mt-4 font-display font-bold text-card">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">{feature.body}</p>
                    <div className="mt-auto pt-5 empty:hidden"><TileArt kind={i} /></div>
                  </motion.div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Bank */}
        <section id="bank" className="mx-auto w-full max-w-6xl px-4 pt-16 sm:px-6 sm:pt-24">
          <Reveal className="text-center">
            <p className="text-xs font-bold uppercase tracking-caps text-brand dark:text-primary">The question bank</p>
            <h2 className="mt-2 font-display font-bold text-page">Every paper, mapped properly.</h2>
          </Reveal>

          {error ? (
            <div className="card mt-8"><ErrorState message={error} onRetry={load} /></div>
          ) : loading ? (
            <Skeleton className="mt-8 h-72 w-full" />
          ) : (
            <>
              <dl className="mt-10 grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[
                  { label: 'Questions', value: totalQuestions, note: split },
                  { label: `${catalogName} exam sessions`, value: sessions },
                  { label: `${catalogName} subjects`, value: catalog?.subjects.length ?? 0 },
                  { label: `${catalogName} topics`, value: catalog?.topics.length ?? 0 }
                ].map((stat) => (
                  <div key={stat.label} className="card p-5 text-center">
                    <dd className="font-display text-4xl font-extrabold text-foreground sm:text-5xl"><CountUp value={stat.value} /></dd>
                    <dt className="mt-1 text-sm text-muted-foreground">{stat.label}</dt>
                    {stat.note ? <dd className="mt-0.5 text-2xs tabular-nums text-muted-foreground">{stat.note}</dd> : null}
                  </div>
                ))}
              </dl>

              <div className="card mt-4 p-5 sm:p-7">
                <p className="text-sm font-semibold text-muted-foreground">{catalogName} questions by year {yearRange ? `· ${yearRange}` : ''}</p>
                <div className="mt-4 flex h-44 items-end gap-1 sm:gap-3">
                  {yearBars.map((bar, i) => (
                    <div key={bar.year} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                      <span className="text-2xs font-semibold tabular-nums text-muted-foreground sm:text-2xs">{bar.count}</span>
                      <motion.div
                        initial={{ height: 0 }}
                        whileInView={{ height: `${Math.max(8, (bar.count / maxYear) * 75)}%` }}
                        viewport={{ once: true }}
                        transition={{ delay: i * 0.05, duration: 0.7, ease: 'easeOut' }}
                        className="w-full rounded-t-lg bg-gradient-to-t from-primary/30 to-primary"
                        title={`${bar.year}: ${bar.count} questions`}
                      />
                      <span className="text-2xs text-muted-foreground sm:text-2xs">’{String(bar.year).slice(2)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-6 text-center">
                  <Link to={token ? '/app/pyq' : '/register'}>
                    <Button variant="outline" className="!rounded-full" rightIcon={<ChevronRight className="h-4 w-4" />}>Browse previous-year questions</Button>
                  </Link>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Trust */}
        <section id="trust" className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="card overflow-hidden">
            <div className="grid grid-cols-1 gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-2xs font-semibold text-success">
                  <ShieldCheck className="h-3.5 w-3.5" /> Answer integrity first
                </div>
                <h2 className="mt-3 font-display font-bold text-section">No invented answers. No fake ranks.</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  Every answer is matched to the official GATE key. Alternate keys, marks-to-all questions and the rare
                  published-key conflict are labelled instead of hidden. Mock results show your score and breakdown — never a
                  simulated All India Rank or percentile.
                </p>
                <ul className="mt-4 space-y-2 text-sm">
                  {[
                    'Server-side evaluation with the official marking scheme',
                    'MTA, alternate and conflict flags surfaced on the question',
                    'Source explanations only — nothing auto-generated is passed off as official',
                    'Diagrams shown as source descriptions when no image exists'
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2 text-muted-foreground">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-border bg-surface/60 p-4">
                <p className="text-2xs font-bold uppercase tracking-caps text-muted-foreground">Verification statuses you may see</p>
                <div className="mt-3 space-y-2">
                  {[
                    { tone: 'success', label: 'Official key matched', detail: 'The answer matches the published key.' },
                    { tone: 'info', label: 'Alternate accepted', detail: 'The official key lists an additional accepted answer.' },
                    { tone: 'warning', label: 'Marks to all', detail: 'GATE awarded full marks to every candidate.' },
                    { tone: 'danger', label: 'Key conflict flagged', detail: 'Independent calculation disagrees with the published key.' }
                  ].map((row) => (
                    <div key={row.label} className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5">
                      <span
                        className={cn(
                          'mt-1 h-2 w-2 shrink-0 rounded-full',
                          row.tone === 'success' && 'bg-success',
                          row.tone === 'info' && 'bg-info',
                          row.tone === 'warning' && 'bg-warning',
                          row.tone === 'danger' && 'bg-destructive'
                        )}
                      />
                      <div>
                        <p className="text-xs font-semibold">{row.label}</p>
                        <p className="text-2xs leading-5 text-muted-foreground">{row.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
          <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/15 via-card to-card p-7 text-center sm:p-10">
            <div className="glow-orb left-1/3 top-0 h-40 w-40 bg-primary/30" aria-hidden />
            <h2 className="relative font-display font-bold text-page">
              Your next rank starts with the next question.
            </h2>
            <p className="relative mx-auto mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
              Join GATE QUEST, solve your first verified PYQ, and watch your dashboard come alive.
            </p>
            <div className="relative mt-5 flex flex-col justify-center gap-2.5 sm:flex-row">
              <Link to={token ? '/app/practice' : '/register'}>
                <Button size="lg" rightIcon={<ArrowRight className="h-4 w-4" />}>Start free</Button>
              </Link>
              <Link to="/login">
                <Button size="lg" variant="outline">I already have an account</Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-border">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-7 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Zap className="h-4 w-4" strokeWidth={2.4} />
            </span>
            <div>
              <p className="text-sm font-bold">GATE QUEST</p>
              <p className="text-2xs text-muted-foreground">Learn. Practice. Level up.</p>
            </div>
          </div>
          <p className="max-w-xl text-2xs leading-5 text-muted-foreground">
            GATE QUEST is an independent preparation tool. Question content belongs to the respective examination body.
            Always cross-check against the official GATE paper and answer key.
          </p>
        </div>
      </footer>
    </div>
  );
}
