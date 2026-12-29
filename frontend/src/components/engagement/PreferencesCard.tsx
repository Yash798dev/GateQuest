import { useCallback, useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import { askForNotifications, permissionState, registerPushToken } from '../../lib/push';
import { useEngagementStore } from '../../store/engagementStore';
import { toast } from '../../store/toastStore';
import { Card, CardBody, CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { Field, Select, Toggle } from '../ui/Input';
import { InlineNotice } from '../ui/Feedback';

interface Preferences {
  pushEnabled: boolean;
  dailyChallenge: boolean;
  practiceReminders: boolean;
  emailEnabled: boolean;
  reminderHour: number | null;
  frequency: 'normal' | 'low';
  devices: number;
}

const hourLabel = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}`;

export function PreferencesCard() {
  const push = useEngagementStore((s) => s.data?.push);
  const refresh = useEngagementStore((s) => s.refresh);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [permission, setPermission] = useState(permissionState());

  const load = useCallback(() => {
    api.get<Preferences>('/preferences').then(setPrefs).catch(() => undefined);
  }, []);
  useEffect(() => {
    load();
    void refresh();
  }, [load, refresh]);

  // a link in an email ends with #notifications
  useEffect(() => {
    if (prefs && window.location.hash === '#notifications') document.getElementById('notifications')?.scrollIntoView();
  }, [Boolean(prefs)]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: Partial<Preferences>) => {
    try {
      setPrefs(await api.put<Preferences>('/preferences', patch));
    } catch (err) {
      toast.error('Could not save', getErrorMessage(err));
    }
  };

  const enable = async () => {
    if (!push?.config) return;
    try {
      // asked straight from the click so the browser shows its box
      const result = permission === 'granted' ? ((await registerPushToken(push.config)), 'granted' as const) : await askForNotifications(push.config);
      setPermission(result);
      if (result === 'granted') {
        await save({ pushEnabled: true });
        toast.success('This browser will receive notifications');
      }
    } catch (err) {
      toast.error('Could not enable notifications', getErrorMessage(err));
    }
  };

  if (!prefs) return null;

  const row = (label: string, hint: string, key: 'pushEnabled' | 'dailyChallenge' | 'practiceReminders' | 'emailEnabled') => (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Toggle label={label} checked={prefs[key]} onChange={(v) => void save({ [key]: v })} />
    </div>
  );

  return (
    <div id="notifications" className="scroll-mt-20">
      <Card>
        <CardHeader title="Notifications" description="Choose what reaches you, and when" icon={<Bell className="h-4 w-4" />} />
        <CardBody className="space-y-3 pt-3">
          {!push?.available ? (
            <InlineNotice tone="info">Browser notifications are not switched on for this site yet.</InlineNotice>
          ) : permission === 'unsupported' ? (
            <InlineNotice tone="warning">This browser does not support web notifications.</InlineNotice>
          ) : permission === 'denied' ? (
            <InlineNotice tone="warning" title="Notifications are blocked in this browser">
              Open the lock or settings icon beside the address bar, set Notifications to “Allow”, then reload this page.
            </InlineNotice>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface/60 px-3 py-2.5">
              <p className="text-sm text-muted-foreground">
                {permission === 'granted' ? 'Allowed in this browser.' : 'Not yet allowed in this browser.'} {prefs.devices} connected {prefs.devices === 1 ? 'browser' : 'browsers'}.
              </p>
              <Button size="sm" variant={permission === 'granted' ? 'outline' : 'primary'} onClick={() => void enable()}>
                {permission === 'granted' ? 'Reconnect this browser' : 'Enable Notifications'}
              </Button>
            </div>
          )}
          <div className="divide-y divide-border">
            {row('Browser push notifications', 'Messages on this and your other devices', 'pushEnabled')}
            {row('Daily challenge', 'The question of the day', 'dailyChallenge')}
            {row('Practice reminders', 'Only when you have not practised', 'practiceReminders')}
            {row('Email notifications', 'Challenges and reminders in your inbox', 'emailEnabled')}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Preferred reminder time (IST)">
              <Select value={prefs.reminderHour ?? ''} onChange={(e) => void save({ reminderHour: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">Recommended time</option>
                {Array.from({ length: 14 }, (_, i) => i + 8).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </Select>
            </Field>
            <Field label="Frequency">
              <Select value={prefs.frequency} onChange={(e) => void save({ frequency: e.target.value as Preferences['frequency'] })}>
                <option value="normal">Normal</option>
                <option value="low">Low: at most twice a week</option>
              </Select>
            </Field>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
