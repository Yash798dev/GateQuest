import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, BookOpen, BrainCircuit, CheckCheck, Megaphone, Target, UserRound, X } from 'lucide-react';
import { api } from '../../lib/api';
import { relativeTime } from '../../lib/format';
import { useEngagementStore } from '../../store/engagementStore';
import { cn } from '../../utils/cn';

export const CATEGORIES: Record<string, { label: string; icon: typeof Bell }> = {
  challenge: { label: 'Daily Challenges', icon: BrainCircuit },
  practice: { label: 'Practice Reminders', icon: Target },
  learning: { label: 'Learning Updates', icon: BookOpen },
  announcement: { label: 'Platform Announcements', icon: Megaphone },
  account: { label: 'Account Notifications', icon: UserRound }
};

export interface AppNotice {
  id: string;
  category: string;
  link: string | null;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export function useNotifications(category?: string, page = 0) {
  const setUnread = useEngagementStore((s) => s.setUnread);
  const [items, setItems] = useState<AppNotice[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const query = new URLSearchParams({ page: String(page), ...(category ? { category } : {}) });
      const data = await api.get<{ notifications: AppNotice[]; unread: number; total: number }>(`/notifications?${query}`);
      setItems(data.notifications);
      setTotal(data.total);
      setUnread(data.unread);
    } catch {
      setFailed(true);
    }
  }, [category, page, setUnread]);

  const act = async (request: Promise<unknown>) => {
    await request.catch(() => undefined);
    await load();
  };

  return {
    items,
    total,
    failed,
    load,
    read: (id: string) => act(api.post(`/notifications/${id}/read`)),
    readAll: () => act(api.post('/notifications/read')),
    dismiss: (id: string) => act(api.del(`/notifications/${id}`))
  };
}

export function NotificationItem({ item, onOpen, onDismiss }: { item: AppNotice; onOpen: () => void; onDismiss: () => void }) {
  const Icon = CATEGORIES[item.category]?.icon ?? Bell;
  return (
    <div className={cn('flex gap-3 px-3.5 py-3', !item.readAt && 'bg-primary/8')}>
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-brand dark:text-primary">
        <Icon className="h-4 w-4" />
      </span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-foreground">{item.title}</span>
          {!item.readAt ? <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-muted-foreground">{item.body}</span>
        <span className="mt-1 block text-2xs text-muted-foreground">{relativeTime(item.createdAt)}</span>
      </button>
      <button type="button" onClick={onDismiss} className="h-fit rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label={`Dismiss ${item.title}`}>
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function NotificationBell() {
  const enabled = useEngagementStore((s) => s.data?.notificationCentre ?? false);
  const unread = useEngagementStore((s) => s.data?.unread ?? 0);
  const [open, setOpen] = useState(false);
  const { items, failed, load, read, readAll, dismiss } = useNotifications();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!enabled) return null;
  const openItem = (item: AppNotice) => {
    if (!item.readAt) void read(item.id);
    setOpen(false);
    if (item.link?.startsWith('/app')) navigate(item.link);
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-lg p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        data-testid="notification-bell"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread ? (
          <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      <AnimatePresence>
        {open ? (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.14 }}
              className="fixed inset-x-2 top-[68px] z-50 overflow-hidden rounded-xl border border-border bg-popover shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
            >
              <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
                <p className="text-sm font-bold text-foreground">Notifications</p>
                {unread ? (
                  <button onClick={() => void readAll()} className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline dark:text-primary">
                    <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                  </button>
                ) : null}
              </div>
              <div className="max-h-[60vh] divide-y divide-border overflow-y-auto">
                {failed ? (
                  <p className="px-4 py-8 text-center text-sm text-muted-foreground">Could not load notifications.</p>
                ) : items === null ? (
                  <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading…</p>
                ) : items.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-muted-foreground">You are all caught up.</p>
                ) : (
                  items.slice(0, 8).map((item) => <NotificationItem key={item.id} item={item} onOpen={() => openItem(item)} onDismiss={() => void dismiss(item.id)} />)
                )}
              </div>
              <Link to="/app/notifications" className="block border-t border-border px-3.5 py-2.5 text-center text-xs font-semibold text-brand hover:bg-secondary/60 dark:text-primary">
                View all
              </Link>
            </motion.div>
          </>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
