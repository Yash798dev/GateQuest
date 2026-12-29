import { useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  BarChart3,
  BookOpen,
  Bot,
  BrainCircuit,
  CalendarDays,
  Crown,
  GraduationCap,
  Home,
  Layers,
  LogOut,
  MessageSquareHeart,
  MonitorSmartphone,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  StickyNote,
  Target,
  Timer,
  Trophy,
  Zap
} from 'lucide-react';
import { departmentLabel } from '../lib/departments';
import { getInitials } from '../lib/format';
import { useAuthStore } from '../store/authStore';
import { cn } from '../utils/cn';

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
      { to: '/app/challenge', label: 'Daily challenge', icon: BrainCircuit },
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
      { to: '/app/tutor', label: 'AI Tutor', icon: Bot },
      { to: '/app/feedback', label: 'Feedback', icon: MessageSquareHeart }
    ]
  }
];

/** Label that floats beside an icon-only control. Portalled so the scrolling rail cannot clip it. */
function RailTip({ label, enabled, children }: { label: string; enabled: boolean; children: ReactNode }) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const show = (_event: MouseEvent | FocusEvent) => {
    const rect = ref.current?.getBoundingClientRect();
    if (rect) setAt({ top: rect.top + rect.height / 2, left: rect.right + 10 });
  };
  const hide = () => setAt(null);
  return (
    <div ref={ref} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={hide}>
      {children}
      {enabled && at
        ? createPortal(
            <span
              role="tooltip"
              style={{ top: at.top, left: at.left }}
              className="pointer-events-none fixed z-[90] -translate-y-1/2 animate-fade-in whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-semibold text-background shadow-lg"
            >
              {label}
            </span>,
            document.body
          )
        : null}
    </div>
  );
}

export function BrandLogo() {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[hsl(36_100%_60%)] text-primary-foreground shadow-[0_8px_24px_-10px_hsl(var(--primary)/0.9)]">
      <Zap className="h-5 w-5" strokeWidth={2.4} />
    </span>
  );
}

export function BrandMark({ compact }: { compact?: boolean }) {
  const department = useAuthStore((s) => s.user?.targetDepartment);
  return (
    <Link to="/app" className="flex min-w-0 items-center gap-2.5" aria-label="GATE QUEST home">
      <BrandLogo />
      {!compact ? (
        <span className="min-w-0 leading-none">
          <span className="block truncate font-display text-base font-extrabold leading-tight tracking-tight text-foreground">GATE QUEST</span>
          <span className="block truncate text-2xs font-semibold uppercase leading-tight tracking-caps text-muted-foreground">
            {departmentLabel(department)} · Level up
          </span>
        </span>
      ) : null}
    </Link>
  );
}

export function Avatar({
  user,
  size = 'md'
}: {
  user: { displayName?: string; fullName?: string; avatarUrl?: string | null } | null;
  size?: 'sm' | 'md';
}) {
  const dimension = size === 'sm' ? 'h-8 w-8 text-2xs' : 'h-9 w-9 text-xs';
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

function NavRow({
  item,
  collapsed,
  indicatorId,
  onNavigate
}: {
  item: NavItem;
  collapsed: boolean;
  indicatorId?: string;
  onNavigate?: () => void;
}) {
  return (
    <RailTip label={item.label} enabled={collapsed}>
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        aria-label={collapsed ? item.label : undefined}
        className={({ isActive }) => cn('nav-link group', collapsed && 'justify-center px-0', isActive && 'text-foreground')}
      >
        {({ isActive }) => (
          <>
            {!isActive ? null : indicatorId ? (
              <motion.span
                layoutId={indicatorId}
                className="nav-indicator"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            ) : (
              <span className="nav-indicator" />
            )}
            <item.icon
              className={cn(
                'relative h-[18px] w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110',
                isActive && 'text-brand dark:text-primary'
              )}
            />
            {!collapsed ? <span className="relative truncate">{item.label}</span> : null}
          </>
        )}
      </NavLink>
    </RailTip>
  );
}

export function SidebarContent({
  collapsed = false,
  onToggle,
  onNavigate,
  indicatorId
}: {
  collapsed?: boolean;
  /** Omitted in the mobile drawer, which has its own close button. */
  onToggle?: () => void;
  onNavigate?: () => void;
  /**
   * Makes the active-page highlight slide between items. Leave it out inside anything that AnimatePresence
   * closes (the drawer): a highlight that mounts while its parent is exiting never reports that it is done,
   * so the parent is never removed.
   */
  indicatorId?: string;
}) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const sections = user?.isAdmin
    ? [...SECTIONS, { title: 'Admin', items: [{ to: '/app/admin', label: 'Admin Console', icon: ShieldCheck }] }]
    : SECTIONS;

  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-16 shrink-0 items-center', collapsed ? 'justify-center' : 'justify-between gap-2 px-4')}>
        {collapsed ? (
          <RailTip label="Open sidebar (Ctrl+B)" enabled>
            {/* The logo turns into the expand button on hover. */}
            <button type="button" onClick={onToggle} className="group relative flex h-10 w-10 items-center justify-center rounded-xl" aria-label="Open sidebar" aria-expanded={false} data-testid="sidebar-expand">
              <span className="transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0"><BrandLogo /></span>
              <PanelLeftOpen className="absolute h-5 w-5 text-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            </button>
          </RailTip>
        ) : (
          <>
            <BrandMark />
            {onToggle ? (
              <button type="button" onClick={onToggle} className="shrink-0 rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground" aria-label="Close sidebar" aria-expanded title="Close sidebar (Ctrl+B)" data-testid="sidebar-collapse">
                <PanelLeftClose className="h-[18px] w-[18px]" />
              </button>
            ) : null}
          </>
        )}
      </div>

      <nav
        className={cn('no-scrollbar min-h-0 flex-1 overflow-y-auto pb-4', collapsed ? 'cursor-e-resize px-2.5' : 'space-y-4 px-3')}
        aria-label="Main"
        onClick={collapsed ? (e) => { if (e.target === e.currentTarget) onToggle?.(); } : undefined}
      >
        {sections.map((section, i) => (
          <div key={section.title} className="cursor-default">
            {collapsed ? (
              i > 0 ? <div className="mx-2 my-2 border-t border-border" /> : null
            ) : (
              <p className="mb-1 px-3 text-2xs font-bold uppercase tracking-caps text-muted-foreground">{section.title}</p>
            )}
            <div className="space-y-0.5">
              {section.items.map((item) => (
                <NavRow key={item.to} item={item} collapsed={collapsed} indicatorId={indicatorId} onNavigate={onNavigate} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className={cn('shrink-0 border-t border-border', collapsed ? 'space-y-1 py-3' : 'p-3')}>
        <div className={cn('flex items-center gap-2', collapsed && 'flex-col')}>
          <RailTip label={user?.displayName ?? 'Profile'} enabled={collapsed}>
            <Link
              to="/app/profile"
              onClick={onNavigate}
              aria-label="Profile"
              className={cn('flex min-w-0 items-center gap-2.5 rounded-xl transition-colors hover:bg-secondary/70', collapsed ? 'p-1' : 'px-2 py-2')}
            >
              <Avatar user={user} />
              {!collapsed ? (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-foreground">{user?.displayName ?? 'Student'}</span>
                  <span className="block truncate text-2xs text-muted-foreground">{user?.email}</span>
                </span>
              ) : null}
            </Link>
          </RailTip>
          <RailTip label="Log out" enabled={collapsed}>
            <button
              type="button"
              onClick={handleLogout}
              className={cn('rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground', !collapsed && 'ml-auto')}
              aria-label="Log out"
              title={collapsed ? undefined : 'Log out'}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </RailTip>
        </div>
      </div>
    </div>
  );
}
