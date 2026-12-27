import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Laptop, LifeBuoy, MonitorSmartphone, RefreshCw, Smartphone, Tablet, Wifi } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { AppNotification, DeviceInfo, MyDevicesResponse } from '../lib/types';
import { formatDateTime, relativeTime } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ErrorState, InlineNotice, PageSkeleton } from '../components/ui/Feedback';
import { cn } from '../utils/cn';

const ICONS: Record<string, typeof Laptop> = { laptop: Laptop, desktop: Laptop, mobile: Smartphone, tablet: Tablet };

export default function Devices() {
  const [data, setData] = useState<MyDevicesResponse | null>(null);
  const [notes, setNotes] = useState<AppNotification[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [devices, notifications] = await Promise.all([
        api.get<MyDevicesResponse>('/devices'),
        api.get<{ notifications: AppNotification[] }>('/notifications')
      ]);
      setData(devices);
      setNotes(notifications.notifications.filter((n) => n.type.startsWith('DEVICE')).slice(0, 5));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) return <PageSkeleton />;
  if (error && !data) return <ErrorState title="Could not load your devices" message={error} onRetry={() => void load()} />;
  if (!data) return null;

  const slots = Array.from({ length: data.limit }, (_, i) => data.devices[i] ?? null);

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        eyebrow={<><MonitorSmartphone className="h-3.5 w-3.5" /> Account security</>}
        title="My devices"
        description="You can register up to two devices, but only one device can use GateQuest at a time."
        actions={<Button variant="outline" size="sm" onClick={() => void load()} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>Refresh</Button>}
      />

      <Card>
        <CardHeader
          title="Device slots" icon={<MonitorSmartphone className="h-4 w-4" />}
          description={`${data.used}/${data.limit} slots used`}
          action={<Badge tone={data.used >= data.limit ? 'warning' : 'success'}>{data.used}/{data.limit}</Badge>}
        />
        <CardBody>
          <div className="grid gap-3 md:grid-cols-2">
            {slots.map((device, index) => (
              <DeviceCard key={device?.id ?? `empty-${index}`} device={device} current={device?.id === data.currentDeviceId} slot={index + 1} />
            ))}
          </div>
        </CardBody>
      </Card>

      <InlineNotice tone="info" title="How device registration works" icon={<Wifi className="h-4 w-4" />}>
        Signing out never frees a slot — it only ends the session, so you can switch between your two devices after logging out. If another device is signed in, a new
        sign-in is declined until you log out there (or it has been idle for a while). Clearing your browser data creates a new device identity, so please avoid it on a registered device.
      </InlineNotice>

      {data.replacementRequests.length > 0 || notes.length > 0 ? (
        <Card>
          <CardHeader title="Replacement requests" icon={<RefreshCw className="h-4 w-4" />} />
          <CardBody className="space-y-2">
            {data.replacementRequests.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface/50 px-3.5 py-2.5 text-[13px]">
                <span>
                  New device <span className="font-medium text-foreground">{r.newDeviceName}</span> · requested {relativeTime(r.requestedAt)}
                </span>
                <Badge tone={r.status === 'APPROVED' ? 'success' : r.status === 'REJECTED' ? 'danger' : 'warning'}>{r.status.toLowerCase()}</Badge>
              </div>
            ))}
            {notes.map((n) => (
              <p key={n.id} className="text-[12.5px] text-muted-foreground"><span className="font-medium text-foreground">{n.title}.</span> {n.body}</p>
            ))}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Lost, replaced or reinstalled a device?" icon={<LifeBuoy className="h-4 w-4" />} />
        <CardBody>
          <p className="text-[13.5px] leading-6 text-muted-foreground">
            Device changes need identity verification by GateQuest support — they are never done from this page, so nobody else can remove your devices.
            Your free trial and Premium dates are <span className="font-medium text-foreground">not</span> affected by a replacement.
          </p>
          <Link to="/device-replacement" className="mt-3 inline-block">
            <Button variant="outline" size="sm">Request a device replacement</Button>
          </Link>
        </CardBody>
      </Card>
    </div>
  );
}

function DeviceCard({ device, current, slot }: { device: DeviceInfo | null; current: boolean; slot: number }) {
  if (!device) {
    return (
      <div className="flex min-h-[116px] items-center justify-center rounded-2xl border border-dashed border-border bg-surface/30 p-4 text-center text-[13px] text-muted-foreground">
        Slot {slot} is free. Sign in on another device to register it.
      </div>
    );
  }
  const Icon = ICONS[device.type] ?? MonitorSmartphone;
  return (
    <div className={cn('rounded-2xl border bg-card p-4', current ? 'border-primary/40' : 'border-border')}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-brand dark:text-primary"><Icon className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-semibold text-foreground">{device.name}</p>
            {current ? <Badge tone="brand">This device</Badge> : null}
            {device.hasActiveSession ? <Badge tone="success">Signed in now</Badge> : <Badge tone="neutral">Signed out</Badge>}
          </div>
          <p className="mt-0.5 text-[12.5px] capitalize text-muted-foreground">{device.type} · {device.platform} · {device.browser}</p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
        <div><dt className="text-muted-foreground">Registered</dt><dd className="font-medium text-foreground">{formatDateTime(device.registeredAt)}</dd></div>
        <div><dt className="text-muted-foreground">Last activity</dt><dd className="font-medium text-foreground">{device.lastSeenAt ? relativeTime(device.lastSeenAt) : '—'}</dd></div>
        <div className="col-span-2"><dt className="text-muted-foreground">Device ID</dt><dd className="font-mono text-foreground">{device.identifier ?? '—'}</dd></div>
      </dl>
    </div>
  );
}
