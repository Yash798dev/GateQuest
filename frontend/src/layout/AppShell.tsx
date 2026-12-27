import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  BookOpen,
  Bot,
  CalendarDays,
  ChevronRight,
  Flame,
  GraduationCap,
  HelpCircle,
  Home,
  Crown,
  Layers,
  MonitorSmartphone,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  StickyNote,
  Sun,
  Target,
  Timer,
  Trophy,
  User as UserIcon,
  X,
  Zap
} from 'lucide-react';
import { departmentLabel } from '../lib/departments';
import { useAuthStore } from '../store/authStore';
import { useThemeStore } from '../store/themeStore';
import { getInitials, formatNumber } from '../lib/format';
import { cn } from '../utils/cn';
import { HelpGuide } from '../components/HelpGuide';
import { PlanChip, PlanStatusCard } from '../components/premium/PremiumUI';
import { useAccessStore } from '../store/accessStore';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Home;
  end?: boolean;
}

const SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Start here',
    items: [
      { to: '/app', label: 'Dashboard', icon: Home, end: true },
      { to: '/app/subjects', label: 'Learn by subject', icon: Layers }
    ]
  },
  {
    title: 'Practice',
    items: [
      { to: '/app/practice', label: 'Practice sets', icon: Target },
      { to: '/app/pyq', label: 'Previous year Qs', icon: BookOpen },
      { to: '/app/mock-tests', label: 'Mock exams', icon: Timer }
    ]
  },
  {
    title: 'Track & review',
    items: [
      { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
      { to: '/app/library', label: 'Notes & mistakes', icon: StickyNote },
      { to: '/app/planner', label: 'Study planner', icon: CalendarDays }
    ]
  },
  {
    title: 'Account',
    items: [
      { to: '/app/premium', label: 'Premium', icon: Crown },
      { to: '/app/devices', label: 'My devices', icon: MonitorSmartphone }
    ]
  },
  {
    title: 'Community',
    items: [
      { to: '/app/achievements', label: 'Achievements', icon: Trophy },
      { to: '/app/leaderboard', label: 'Leaderboard', icon: GraduationCap },
      { to: '/app/tutor', label: 'AI Tutor', icon: Bot }
    ]
  }
];

function BrandMark({ compact }: { compact?: boolean }) {
  const department = useAuthStore((s) => s.user?.targetDepartment);
  return (
    <Link to="/app" className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_8px_24px_-10px_hsl(var(--primary)/0.9)]">
        <Zap className="h-5 w-5" strokeWidth={2.4} />
      </span>
      {!compact ? (
        <span className="leading-none">
          <span className="block font-display text-[15px] font-extrabold tracking-tight text-foreground">GATE QUEST</span>
          <span className="mt-0.5 block text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
            {departmentLabel(department)} · Level up
          </span>
        </span>
      ) : null}
    </Link>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-4">
        <BrandMark />
      </div>

      <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        {SECTIONS.map((section) => (
          <div key={section.title}>
            <p className="mb-1 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground/70">
              {section.title}
            </p>
            <div className="space-y-0.5">
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  className={({ isActive }) => cn('nav-link', isActive && 'nav-link-active')}
                >
                  <item.icon className="h-[17px] w-[17px] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}

        {user?.isAdmin ? (
          <div>
            <p className="mb-1 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground/70">Admin</p>
            <NavLink
              to="/app/admin"
              onClick={onNavigate}
              className={({ isActive }) => cn('nav-link', isActive && 'nav-link-active')}
            >
              <ShieldCheck className="h-[17px] w-[17px] shrink-0" />
              <span className="truncate">Admin Console</span>
            </NavLink>
          </div>
        ) : null}
      </nav>

      <div className="border-t border-border p-3">
        <div className="flex items-center gap-2">
          <Link
            to="/app/profile"
            onClick={onNavigate}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-2 transition-colors hover:bg-secondary/70"
          >
            <Avatar user={user} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-foreground">{user?.displayName ?? 'Student'}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{user?.email}</span>
            </span>
          </Link>
          <button
            onClick={handleLogout}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            aria-label="Log out"
            title="Log out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Avatar({ user, size = 'md' }: { user: { displayName?: string; fullName?: string; avatarUrl?: string | null } | null; size?: 'sm' | 'md' }) {
  const dimension = size === 'sm' ? 'h-8 w-8 text-[11px]' : 'h-9 w-9 text-xs';
  if (user?.avatarUrl) {
    return <img src={user.avatarUrl} alt="" className={cn('shrink-0 rounded-full object-cover', dimension)} />;
  }
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-bold text-brand dark:text-primary',
        dimension
      )}
    >
      {getInitials(user?.displayName ?? user?.fullName)}
    </span>
  );
}

function Topbar({ onMenu, onHelp }: { onMenu: () => void; onHelp: () => void }) {
  const user = useAuthStore((s) => s.user);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const progress = user?.progress;
  const pageTitle = useMemo(() => {
    const seg = location.pathname.split('/').filter(Boolean)[1];
    return seg ? seg.replace(/-/g, ' ').replace(/(^| )[a-z]/g, (c) => c.toUpperCase()) : 'Dashboard';
  }, [location.pathname]);

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur-xl sm:gap-3 sm:px-5">
      <button
        onClick={onMenu}
        className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground lg:hidden"
        aria-label="Open navigation menu"
      >
        <Menu className="h-5 w-5" />
      </button>

      <div className="lg:hidden">
        <BrandMark compact />
      </div>
      <h2 className="hidden truncate font-display text-sm font-semibold text-muted-foreground lg:block">{pageTitle}</h2>

      <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2">
        <PlanChip />
        {progress ? (
          <Link
            to="/app/achievements"
            title={`Level ${progress.level.level} · ${progress.level.name}`}
            className="flex items-center gap-2.5 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40"
          >
            <span className="inline-flex items-center gap-1"><Flame className="h-3.5 w-3.5 text-warning" />{progress.currentStreak}</span>
            <span className="h-3 w-px bg-border" />
            <span className="inline-flex items-center gap-1 tabular-nums"><Zap className="h-3.5 w-3.5 text-brand dark:text-primary" />{formatNumber(progress.totalXP)}</span>
          </Link>
        ) : null}

        <button
          onClick={onHelp}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-2.5 py-1.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          aria-label="How to use GATE QUEST"
          title="How to use GATE QUEST"
          data-testid="open-help-guide"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Guide</span>
        </button>

        <button
          onClick={toggleTheme}
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </button>

        <div className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="flex items-center gap-2 rounded-full border border-border bg-surface/70 py-1 pl-1 pr-2 transition-colors hover:border-primary/40"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <Avatar user={user} size="sm" />
            <ChevronRight className={cn('hidden h-3.5 w-3.5 text-muted-foreground transition-transform sm:block', menuOpen && 'rotate-90')} />
          </button>
          <AnimatePresence>
            {menuOpen ? (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-xl border border-border bg-popover shadow-xl"
                  role="menu"
                >
                  <div className="border-b border-border px-3.5 py-3">
                    <p className="truncate text-sm font-semibold text-foreground">{user?.displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                  </div>
                  <div className="p-1">
                    <Link
                      to="/app/profile"
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-foreground hover:bg-secondary"
                      role="menuitem"
                    >
                      <UserIcon className="h-4 w-4 text-muted-foreground" /> Profile & settings
                    </Link>
                    <Link
                      to="/app/achievements"
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-foreground hover:bg-secondary"
                      role="menuitem"
                    >
                      <Trophy className="h-4 w-4 text-muted-foreground" /> Achievements
                    </Link>
                    {user?.isAdmin ? (
                      <Link
                        to="/app/admin"
                        className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-foreground hover:bg-secondary"
                        role="menuitem"
                      >
                        <ShieldCheck className="h-4 w-4 text-muted-foreground" /> Admin console
                      </Link>
                    ) : null}
                    <button
                      onClick={() => {
                        logout();
                        navigate('/login', { replace: true });
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] text-destructive hover:bg-destructive/10"
                      role="menuitem"
                    >
                      <LogOut className="h-4 w-4" /> Log out
                    </button>
                  </div>
                </motion.div>
              </>
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}

function MobileNav({ onMenu }: { onMenu: () => void }) {
  const items = [
    { to: '/app', label: 'Home', icon: Home, end: true },
    { to: '/app/practice', label: 'Practice', icon: Target },
    { to: '/app/mock-tests', label: 'Mocks', icon: Timer },
    { to: '/app/analytics', label: 'Stats', icon: BarChart3 }
  ];
  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur-xl lg:hidden">
      <div className="flex items-stretch">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium transition-colors',
                isActive ? 'text-brand dark:text-primary' : 'text-muted-foreground'
              )
            }
          >
            <item.icon className="h-5 w-5" />
            {item.label}
          </NavLink>
        ))}
        <button
          onClick={onMenu}
          className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-medium text-muted-foreground"
        >
          <Menu className="h-5 w-5" />
          More
        </button>
      </div>
    </nav>
  );
}

function WelcomeTour() {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem('gq-tour-done') !== '1'; } catch { return false; }
  });
  if (!open) return null;
  const dismiss = () => {
    try { localStorage.setItem('gq-tour-done', '1'); } catch { /* ignore */ }
    setOpen(false);
  };
  const steps = [
    { icon: Home, title: 'Start here', body: 'Your dashboard and subject-wise learning.' },
    { icon: Target, title: 'Practice', body: 'Practice sets, past papers and full mock exams.' },
    { icon: BarChart3, title: 'Track & review', body: 'Analytics, notes, mistakes and your study plan.' },
    { icon: Trophy, title: 'Community', body: 'Badges, leaderboard and the AI tutor.' }
  ];
  return (
    <div className="mb-4 rounded-2xl border border-primary/30 bg-card p-4 sm:p-5" role="region" aria-label="Welcome">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-foreground">Welcome to GATE QUEST</h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Everything lives in the menu, in four groups:</p>
        </div>
        <button onClick={dismiss} className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label="Dismiss welcome">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((st) => (
          <div key={st.title} className="flex items-start gap-2.5 rounded-xl border border-border bg-surface/40 p-3">
            <st.icon className="mt-0.5 h-4 w-4 shrink-0 text-brand dark:text-primary" />
            <div>
              <p className="text-[12.5px] font-semibold text-foreground">{st.title}</p>
              <p className="text-[11.5px] leading-5 text-muted-foreground">{st.body}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <button onClick={dismiss} className="rounded-lg bg-primary px-3.5 py-1.5 text-[12.5px] font-semibold text-primary-foreground">Got it</button>
      </div>
    </div>
  );
}

export function AppShell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const location = useLocation();
  const refreshAccess = useAccessStore((s) => s.refresh);

  // Load the plan/entitlement once, then every 4 minutes while the tab is visible. The same authenticated
  // call doubles as the session heartbeat, so an open tab is never mistaken for an abandoned device.
  useEffect(() => {
    void refreshAccess();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshAccess();
    }, 4 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshAccess();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshAccess]);

  useEffect(() => {
    setDrawerOpen(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  const title = useMemo(() => {
    const segments = location.pathname.split('/').filter(Boolean);
    if (segments.length <= 1) return 'Dashboard';
    return segments[1].replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }, [location.pathname]);

  useEffect(() => {
    document.title = `GATE QUEST · ${title}`;
  }, [title]);

  return (
    <div className="min-h-screen bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] border-r border-border bg-card/60 lg:block">
        <SidebarContent />
      </aside>

      <AnimatePresence>
        {drawerOpen ? (
          <div className="fixed inset-0 z-[60] lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/65 backdrop-blur-sm"
              onClick={() => setDrawerOpen(false)}
            />
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'tween', duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-y-0 left-0 w-[270px] border-r border-border bg-card"
            >
              <button
                onClick={() => setDrawerOpen(false)}
                className="absolute right-2 top-4 rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </button>
              <SidebarContent onNavigate={() => setDrawerOpen(false)} />
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>

      <div className="lg:pl-[248px]">
        <Topbar onMenu={() => setDrawerOpen(true)} onHelp={() => setHelpOpen(true)} />
        <main id="main" className="mx-auto w-full max-w-[1360px] px-3 pb-24 pt-5 sm:px-5 sm:pb-10 lg:px-7 lg:pt-6">
          {location.pathname === '/app' ? <><WelcomeTour /><PlanStatusCard /></> : null}
          <Outlet />
        </main>
      </div>

      <MobileNav onMenu={() => setDrawerOpen(true)} />
      <HelpGuide open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return <div className="space-y-5 sm:space-y-6">{children}</div>;
}
