import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Flame,
  Layers,
  LineChart,
  Lock,
  Menu,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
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

const FEATURES = [
  {
    icon: BookOpen,
    title: 'PYQ Explorer that respects the paper',
    body: 'Browse every GATE CS question by year, paper, session and section. Filters, search, palette navigation and self-testing — with the original wording intact.'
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

const STEPS = [
  {
    title: 'Pick a paper or a topic',
    body: 'Start with a full previous-year paper, a single subject, your weak areas, or a revision queue of missed questions.'
  },
  {
    title: 'Solve and get graded instantly',
    body: 'MCQ, MSQ and NAT are evaluated server-side with the official key, including alternates, ranges and marks-to-all cases.'
  },
  {
    title: 'Watch the dashboard update',
    body: 'XP, streaks, quests, accuracy and recommendations all move from your real attempts — then plan the next session.'
  }
];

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

  const totalQuestions = useMemo(() => {
    if (!catalog) return 0;
    return catalog.exams.reduce(
      (sum, exam) => sum + exam.papers.reduce((pSum, paper) => pSum + paper.sessions.reduce((sSum, s) => sSum + s.questionCount, 0), 0),
      0
    );
  }, [catalog]);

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

  return (
    <div className="min-h-screen overflow-x-hidden bg-background text-foreground">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[620px] overflow-hidden">
        <div className="hero-grid absolute inset-0 opacity-60" />
        <div className="glow-orb -top-24 left-1/4 h-72 w-72 bg-primary/40" />
        <div className="glow-orb right-10 top-20 h-64 w-64 bg-info/30" />
        <div className="glow-orb left-0 top-64 h-56 w-56 bg-violet/25" />
      </div>

      <header className="relative z-20">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_8px_24px_-10px_hsl(var(--primary)/0.9)]">
              <Zap className="h-5 w-5" strokeWidth={2.4} />
            </span>
            <span className="leading-none">
              <span className="block font-display text-[15px] font-extrabold tracking-tight">GATE QUEST</span>
              <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                Learn · Practice · Level up
              </span>
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-[13px] font-medium text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">Features</a>
            <a href="#bank" className="transition-colors hover:text-foreground">Question bank</a>
            <a href="#how" className="transition-colors hover:text-foreground">How it works</a>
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
        <section className="mx-auto w-full max-w-6xl px-4 pb-14 pt-10 sm:px-6 sm:pt-16">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-12">
            <div>
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4 }}
                className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-semibold text-brand dark:text-primary"
              >
                <Sparkles className="h-3.5 w-3.5" />
                GATE CS · 2021–2026 previous-year bank
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.05 }}
                className="mt-4 text-balance font-display text-[34px] font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-[3.35rem]"
              >
                Turn past papers into your <span className="gradient-text">unfair advantage.</span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.1 }}
                className="mt-4 max-w-xl text-pretty text-[15px] leading-7 text-muted-foreground sm:text-base"
              >
                A gamified GATE Computer Science workspace built on real previous-year questions. Practice with
                official keys, take honest timed mocks, and see exactly where your preparation stands.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.15 }}
                className="mt-6 flex flex-col gap-2.5 sm:flex-row"
              >
                <Link to={token ? '/app/practice' : '/register'}>
                  <Button size="lg" className="w-full sm:w-auto" rightIcon={<ArrowRight className="h-4 w-4" />}>
                    Start practising free
                  </Button>
                </Link>
                <a href="#bank">
                  <Button size="lg" variant="outline" className="w-full sm:w-auto" leftIcon={<BookOpen className="h-4 w-4" />}>
                    Explore the question bank
                  </Button>
                </a>
              </motion.div>

              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-success" /> No credit card</span>
                <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-success" /> Official answer keys</span>
                <span className="inline-flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 text-success" /> Your data stays yours</span>
              </div>
            </div>

            {/* Dashboard preview */}
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.55, delay: 0.15 }}
              className="relative"
            >
              <div className="absolute -inset-4 rounded-[2rem] bg-primary/10 blur-2xl" aria-hidden />
              <div className="relative overflow-hidden rounded-2xl border border-border bg-card/90 p-4 shadow-2xl backdrop-blur sm:p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Today on GATE QUEST</p>
                    <p className="mt-0.5 font-display text-lg font-bold">Your preparation, quantified</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-warning/12 px-2 py-1 text-[10px] font-bold text-warning">
                    <Flame className="h-3 w-3" /> Streak
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  {[
                    { label: 'Questions', value: loading ? null : formatNumber(totalQuestions), icon: BookOpen },
                    { label: 'Sessions', value: loading ? null : String(sessions), icon: Timer },
                    { label: 'Subjects', value: loading ? null : String(catalog?.subjects.length ?? 0), icon: Layers }
                  ].map((stat) => (
                    <div key={stat.label} className="rounded-xl border border-border bg-surface/70 p-2.5">
                      <stat.icon className="h-3.5 w-3.5 text-brand dark:text-primary" />
                      <div className="mt-1.5 font-display text-lg font-bold leading-none">
                        {stat.value === null ? <Skeleton className="h-5 w-10" /> : stat.value}
                      </div>
                      <p className="mt-1 text-[10px] text-muted-foreground">{stat.label}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 rounded-xl border border-border bg-surface/70 p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                    <span>Questions by year</span>
                    <span className="text-brand dark:text-primary">Verified bank</span>
                  </div>
                  <div className="mt-2.5 flex h-24 items-end gap-2">
                    {loading
                      ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="flex-1" style={{ height: `${40 + i * 8}%` }} />)
                      : yearBars.map((bar) => (
                          <div key={bar.year} className="flex flex-1 flex-col items-center gap-1">
                            <span className="text-[9px] font-semibold tabular-nums text-muted-foreground">{bar.count}</span>
                            <div
                              className="w-full rounded-t-md bg-gradient-to-t from-primary/40 to-primary transition-all"
                              style={{ height: `${Math.max(12, (bar.count / maxYear) * 64)}px` }}
                              title={`${bar.year}: ${bar.count} questions`}
                            />
                            <span className="text-[9px] font-medium text-muted-foreground">{String(bar.year).slice(2)}</span>
                          </div>
                        ))}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-border bg-surface/70 p-3">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <Target className="h-3 w-3" /> Practice modes
                    </div>
                    <p className="mt-1.5 text-[12px] font-medium">Subject · Topic · Weak · Revision</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">Instant server-side grading</p>
                  </div>
                  <div className="rounded-xl border border-border bg-surface/70 p-3">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <LineChart className="h-3 w-3" /> Insight
                    </div>
                    <p className="mt-1.5 text-[12px] font-medium">Accuracy by subject</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">Built from your attempts</p>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Bank */}
        <section id="bank" className="border-y border-border bg-surface/40">
          <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand dark:text-primary">The question bank</p>
                <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">Every paper, mapped properly.</h2>
                <p className="mt-2 max-w-2xl text-[14px] leading-6 text-muted-foreground">
                  {loading
                    ? 'Loading the verified bank…'
                    : `${formatNumber(totalQuestions)} questions across ${sessions} GATE CS sessions, ${catalog?.subjects.length ?? 0} subjects and ${catalog?.topics.length ?? 0} topics. Original question text, options and marks are preserved.`}
                </p>
              </div>
              <Link to={token ? '/app/pyq' : '/register'}>
                <Button variant="outline" rightIcon={<ChevronRight className="h-4 w-4" />}>Browse PYQs</Button>
              </Link>
            </div>

            {error ? (
              <div className="card mt-6">
                <ErrorState message={error} onRetry={load} />
              </div>
            ) : (
              <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {loading
                  ? Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="card p-4">
                        <Skeleton className="h-4 w-16" />
                        <Skeleton className="mt-3 h-7 w-20" />
                        <Skeleton className="mt-3 h-3 w-full" />
                      </div>
                    ))
                  : yearBars.slice(-4).reverse().map((bar) => {
                      const exam = catalog?.exams.find((e) => e.year === bar.year);
                      const papers = exam?.papers.map((p) => p.paperCode).join(' · ');
                      return (
                        <div key={bar.year} className="card card-hover p-4">
                          <div className="flex items-center justify-between">
                            <span className="font-display text-lg font-bold">{bar.year}</span>
                            <span className="chip">{bar.count} Qs</span>
                          </div>
                          <p className="mt-1 text-[11px] font-medium text-muted-foreground">{papers}</p>
                          <div className="mt-3 space-y-1.5">
                            {exam?.papers.flatMap((paper) =>
                              paper.sessions.map((session) => (
                                <div key={session.id} className="flex items-center justify-between text-[11px]">
                                  <span className="text-muted-foreground">
                                    {paper.paperCode} · Session {session.sessionNumber}
                                  </span>
                                  <span className="font-semibold tabular-nums">{session.questionCount}</span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
              </div>
            )}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand dark:text-primary">Built for focus</p>
            <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Everything you need. Nothing that wastes your time.
            </h2>
            <p className="mt-2 text-[14px] leading-6 text-muted-foreground">
              Each module is wired to the same verified dataset, so your practice, mocks, notes and analytics stay in sync.
            </p>
          </div>

          <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="card card-hover p-5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/12 text-brand dark:text-primary">
                  <feature.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-3.5 text-[15px] font-semibold">{feature.title}</h3>
                <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{feature.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="border-y border-border bg-surface/40">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand dark:text-primary">How it works</p>
                <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">A study loop that compounds.</h2>
                <p className="mt-2 text-[14px] leading-6 text-muted-foreground">
                  GATE QUEST is designed around one habit: attempt, review, adjust. Every feature feeds the next step.
                </p>
                <Link to={token ? '/app' : '/register'} className="mt-5 inline-block">
                  <Button rightIcon={<ArrowRight className="h-4 w-4" />}>Create your account</Button>
                </Link>
              </div>
              <div className="space-y-3">
                {STEPS.map((step, index) => (
                  <div key={step.title} className="card flex gap-4 p-4">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold">{step.title}</h3>
                      <p className="mt-1 text-[13px] leading-6 text-muted-foreground">{step.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Trust */}
        <section id="trust" className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="card overflow-hidden">
            <div className="grid grid-cols-1 gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-[11px] font-semibold text-success">
                  <ShieldCheck className="h-3.5 w-3.5" /> Answer integrity first
                </div>
                <h2 className="mt-3 font-display text-2xl font-bold tracking-tight">No invented answers. No fake ranks.</h2>
                <p className="mt-2 text-[14px] leading-6 text-muted-foreground">
                  Every answer is matched to the official GATE key. Alternate keys, marks-to-all questions and the rare
                  published-key conflict are labelled instead of hidden. Mock results show your score and breakdown — never a
                  simulated All India Rank or percentile.
                </p>
                <ul className="mt-4 space-y-2 text-[13px]">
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
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Verification statuses you may see</p>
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
                        <p className="text-[12px] font-semibold">{row.label}</p>
                        <p className="text-[11px] leading-5 text-muted-foreground">{row.detail}</p>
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
            <h2 className="relative font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
              Your next rank starts with the next question.
            </h2>
            <p className="relative mx-auto mt-2 max-w-xl text-[14px] leading-6 text-muted-foreground">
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
              <p className="text-[13px] font-bold">GATE QUEST</p>
              <p className="text-[11px] text-muted-foreground">Learn. Practice. Level up.</p>
            </div>
          </div>
          <p className="max-w-xl text-[11px] leading-5 text-muted-foreground">
            GATE QUEST is an independent preparation tool. Question content belongs to the respective examination body.
            Always cross-check against the official GATE paper and answer key.
          </p>
        </div>
      </footer>
    </div>
  );
}
