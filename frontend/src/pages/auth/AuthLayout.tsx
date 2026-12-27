import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Flame, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { useThemeStore } from '../../store/themeStore';
import { Moon, Sun } from 'lucide-react';

export function AuthLayout({
  title,
  subtitle,
  children,
  footer
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);

  return (
    <div className="flex min-h-screen bg-background">
      {/* Brand panel */}
      <div className="relative hidden w-[46%] flex-col justify-between overflow-hidden border-r border-white/10 bg-[#0a0a0a] p-9 text-neutral-100 lg:flex">
        <div className="hero-grid absolute inset-0 opacity-40" aria-hidden />
        <div className="glow-orb -left-10 top-1/4 h-64 w-64 bg-primary/25" aria-hidden />
        <div className="glow-orb bottom-0 right-0 h-72 w-72 bg-primary/10" aria-hidden />

        <Link to="/" className="relative z-10 flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_10px_30px_-10px_hsl(var(--primary)/0.9)]">
            <Zap className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <span className="leading-none">
            <span className="block font-display text-base font-extrabold tracking-tight text-white">GATE QUEST</span>
            <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-neutral-400">
              Learn · Practice · Level up
            </span>
          </span>
        </Link>

        <div className="relative z-10 max-w-md">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary">
            <Sparkles className="h-3.5 w-3.5" /> Verified GATE CS and ECE questions
          </div>
          <h2 className="mt-5 text-balance font-display text-3xl font-extrabold leading-[1.15] tracking-tight text-white">
            Practice like it’s the real paper. Track like it’s a sport.
          </h2>
          <p className="mt-3 text-[14px] leading-7 text-neutral-400">
            Official keys, server-side scoring, honest analytics and a level system that rewards the work you actually put in.
          </p>

          <div className="mt-7 grid grid-cols-2 gap-3">
            {[
              { icon: ShieldCheck, title: 'Official keys', body: 'Matched & labelled' },
              { icon: Flame, title: 'Streaks & quests', body: 'Daily momentum' },
              { icon: CheckCircle2, title: 'Instant grading', body: 'MCQ · MSQ · NAT' },
              { icon: Zap, title: 'Real XP', body: 'Only first solves' }
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-white/10 bg-white/[0.04] p-3 backdrop-blur">
                <item.icon className="h-4 w-4 text-primary" />
                <p className="mt-2 text-[12px] font-semibold text-white">{item.title}</p>
                <p className="text-[11px] text-neutral-400">{item.body}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-[11px] leading-5 text-neutral-500">
          Independent preparation tool. Question content belongs to the respective examination body.
        </p>
      </div>

      {/* Form panel */}
      <div className="relative flex flex-1 flex-col">
        <div className="flex h-16 items-center justify-between px-4 sm:px-8">
          <Link to="/" className="flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>
          <button
            onClick={toggleTheme}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
        </div>

        <div className="flex flex-1 items-center justify-center px-4 pb-12 pt-2 sm:px-8">
          <div className="w-full max-w-sm">
            <div className="mb-6 lg:hidden">
              <Link to="/" className="inline-flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                  <Zap className="h-5 w-5" strokeWidth={2.4} />
                </span>
                <span className="font-display text-sm font-extrabold tracking-tight">GATE QUEST</span>
              </Link>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">{title}</h1>
            <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{subtitle}</p>
            <div className="mt-6">{children}</div>
            {footer ? <div className="mt-5 text-center text-[13px] text-muted-foreground">{footer}</div> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PasswordStrength({ password }: { password: string }) {
  const checks = [
    { label: '8+ characters', ok: password.length >= 8 },
    { label: 'Upper & lowercase', ok: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: 'A number', ok: /\d/.test(password) }
  ];
  const score = checks.filter((c) => c.ok).length;
  return (
    <div className="space-y-1.5">
      <div className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-full ${
              i < score ? (score === 3 ? 'bg-success' : score === 2 ? 'bg-warning' : 'bg-destructive') : 'bg-secondary'
            }`}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
        {checks.map((check) => (
          <span key={check.label} className={check.ok ? 'text-success' : undefined}>
            {check.ok ? '✓' : '·'} {check.label}
          </span>
        ))}
      </div>
    </div>
  );
}
