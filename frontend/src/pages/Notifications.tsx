import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Tabs } from '../components/ui/Tabs';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/Feedback';
import { CATEGORIES, NotificationItem, useNotifications } from '../components/engagement/notifications';

export default function Notifications() {
  const [category, setCategory] = useState('all');
  const [page, setPage] = useState(0);
  const navigate = useNavigate();
  const { items, total, failed, load, read, readAll, dismiss } = useNotifications(category === 'all' ? undefined : category, page);

  useEffect(() => {
    void load();
  }, [load]);

  const tabs = [{ value: 'all', label: 'All' }, ...Object.entries(CATEGORIES).map(([value, c]) => ({ value, label: c.label }))];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        description="Challenges, reminders and updates, on every device you use."
        actions={<Button variant="outline" size="sm" onClick={() => void readAll()} leftIcon={<CheckCheck className="h-3.5 w-3.5" />}>Mark all read</Button>}
      />
      <Tabs tabs={tabs} value={category} onChange={(v) => { setCategory(v); setPage(0); }} size="sm" />
      <Card className="overflow-hidden">
        {failed ? (
          <ErrorState onRetry={() => void load()} />
        ) : items === null ? (
          <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
        ) : items.length === 0 ? (
          <EmptyState icon={<Bell className="h-6 w-6" />} title="Nothing here yet" description="New notifications will appear here." />
        ) : (
          <div className="divide-y divide-border">
            {items.map((item) => (
              <NotificationItem
                key={item.id}
                item={item}
                onDismiss={() => void dismiss(item.id)}
                onOpen={() => {
                  if (!item.readAt) void read(item.id);
                  if (item.link?.startsWith('/app')) navigate(item.link);
                }}
              />
            ))}
          </div>
        )}
      </Card>
      {total > 30 ? (
        <div className="flex justify-center gap-2">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
          <Button size="sm" variant="outline" disabled={(page + 1) * 30 >= total} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      ) : null}
    </div>
  );
}
