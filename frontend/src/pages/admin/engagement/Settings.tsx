import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { api, getErrorMessage } from '../../../lib/api';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Field, Input, Textarea, Toggle } from '../../../components/ui/Input';
import { ErrorState, InlineNotice, PageSkeleton } from '../../../components/ui/Feedback';
import { formatDateTime } from '../../../lib/format';
import { toast } from '../../../store/toastStore';
import { Table, Td, useAdmin } from './shared';

interface Values {
  automationEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  inAppEnabled: boolean;
  permissionPromptEnabled: boolean;
  notificationCentreEnabled: boolean;
  inactiveDashboardEnabled: boolean;
  inactiveHeadline: string;
  exitPopup: { enabled: boolean; title: string; body: string; cta: string; cooldownHours: number; maxShows: number; idleSeconds: number };
  challengeEnabled: boolean;
  challengeShowExplanation: boolean;
  challengeXp: number;
  quietStartHour: number;
  quietEndHour: number;
  dailyPushCap: number;
  dailyEmailCap: number;
  dailyEmailLimit: number;
  emailFooterAddress: string;
  quotes: string[];
  tips: string[];
}

interface Status {
  configured: { push: boolean; email: boolean; emailProvider: string | null; emailWebhook: boolean; cronSecret: boolean; publicApiUrl: string | null; frontendUrl: string };
  queued: number;
  failedLastDay: number;
  activeDevices: number;
  jobs: Array<{ id: string; job: string; runKey: string; status: string; runs: number; failures: number; finishedAt: string | null; summary: unknown; error: string | null }>;
}

type Flag = 'automationEnabled' | 'pushEnabled' | 'emailEnabled' | 'inAppEnabled' | 'permissionPromptEnabled' | 'notificationCentreEnabled' | 'inactiveDashboardEnabled' | 'challengeEnabled' | 'challengeShowExplanation';
type NumberKey = 'challengeXp' | 'quietStartHour' | 'quietEndHour' | 'dailyPushCap' | 'dailyEmailCap' | 'dailyEmailLimit';

export function Settings() {
  const settings = useAdmin<Values>('/settings');
  const status = useAdmin<Status>('/status');
  const [form, setForm] = useState<Values | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);

  if (settings.error) return <Card><ErrorState message={settings.error} onRetry={() => void settings.load()} /></Card>;
  if (!form) return <PageSkeleton />;
  const set = (patch: Partial<Values>) => setForm({ ...form, ...patch });
  const popup = (patch: Partial<Values['exitPopup']>) => set({ exitPopup: { ...form.exitPopup, ...patch } });

  const save = async () => {
    setBusy(true);
    try {
      const clean = (list: string[]) => list.map((s) => s.trim()).filter(Boolean);
      settings.setData(await api.put<Values>('/admin/engagement/settings', { ...form, quotes: clean(form.quotes), tips: clean(form.tips) }));
      toast.success('Settings saved');
    } catch (err) {
      toast.error('Could not save', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    setBusy(true);
    try {
      await api.post('/admin/engagement/jobs/run');
      toast.success('Jobs finished');
      await status.load();
    } catch (err) {
      toast.error('Jobs failed', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (key: Flag, label: string, hint: string) => (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Toggle label={label} checked={form[key]} onChange={(v) => set({ [key]: v })} />
    </div>
  );
  const number = (key: NumberKey, label: string) => (
    <Field label={label}><Input type="number" min={0} value={form[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} /></Field>
  );
  const s = status.data;

  return (
    <div className="space-y-4">
      {!form.automationEnabled ? (
        <InlineNotice tone="warning" title="Automated sending is off">
          No reminders or challenge messages go out until you switch it on. Check the previews and send yourself a test first.
        </InlineNotice>
      ) : null}
      <Card>
        <CardHeader title="Switches" />
        <CardBody className="divide-y divide-border pt-2">
          {toggle('automationEnabled', 'Automated sending', 'Master switch for every scheduled reminder and challenge message')}
          {toggle('pushEnabled', 'Browser push channel', 'Firebase Cloud Messaging')}
          {toggle('emailEnabled', 'Email channel', 'Reminders and challenge emails')}
          {toggle('inAppEnabled', 'In-app channel', 'Messages in the notification bell')}
          {toggle('permissionPromptEnabled', 'Notification introduction', 'Shown once per browser after sign-in')}
          {toggle('notificationCentreEnabled', 'Notification bell', 'Header bell for every user')}
          {toggle('inactiveDashboardEnabled', 'First-question dashboard', 'For learners with no attempts')}
          {toggle('challengeEnabled', 'Daily Brain Challenge', 'Page, selection and messages')}
          {toggle('challengeShowExplanation', 'Free explanation on the challenge', 'Shown after submitting, also to free accounts')}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Limits and timing" description="Hours are India time" />
        <CardBody className="grid gap-3 pt-3 sm:grid-cols-3">
          {number('quietStartHour', 'Quiet from (hour)')}
          {number('quietEndHour', 'Quiet until (hour)')}
          {number('challengeXp', 'XP for answering a challenge')}
          {number('dailyPushCap', 'Pushes per user per day')}
          {number('dailyEmailCap', 'Emails per user per day')}
          {number('dailyEmailLimit', 'Total emails per day (provider quota)')}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Popup, dashboard and email wording" />
        <CardBody className="space-y-3 pt-3">
          <Field label="First-question dashboard headline"><Input value={form.inactiveHeadline} onChange={(e) => set({ inactiveHeadline: e.target.value })} /></Field>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">Exit popup (only for learners with no attempts)</p>
            <Toggle label="Exit popup" checked={form.exitPopup.enabled} onChange={(enabled) => popup({ enabled })} />
          </div>
          <Field label="Popup title"><Input value={form.exitPopup.title} onChange={(e) => popup({ title: e.target.value })} /></Field>
          <Field label="Popup message"><Input value={form.exitPopup.body} onChange={(e) => popup({ body: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Button"><Input value={form.exitPopup.cta} onChange={(e) => popup({ cta: e.target.value })} /></Field>
            <Field label="Hours between shows"><Input type="number" min={1} value={form.exitPopup.cooldownHours} onChange={(e) => popup({ cooldownHours: Number(e.target.value) })} /></Field>
            <Field label="Most shows ever"><Input type="number" min={1} value={form.exitPopup.maxShows} onChange={(e) => popup({ maxShows: Number(e.target.value) })} /></Field>
            <Field label="Phone idle seconds"><Input type="number" min={20} value={form.exitPopup.idleSeconds} onChange={(e) => popup({ idleSeconds: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Motivational lines" hint="One per line; rotated per learner"><Textarea value={form.quotes.join('\n')} onChange={(e) => set({ quotes: e.target.value.split('\n') })} /></Field>
          <Field label="Preparation tips" hint="One per line; only claims you can stand behind"><Textarea value={form.tips.join('\n')} onChange={(e) => set({ tips: e.target.value.split('\n') })} /></Field>
          <Field label="Postal address in the email footer" hint="Some anti-spam laws require one"><Input value={form.emailFooterAddress} onChange={(e) => set({ emailFooterAddress: e.target.value })} /></Field>
        </CardBody>
      </Card>

      <Button loading={busy} onClick={() => void save()}>Save settings</Button>

      {s ? (
        <Card className="overflow-hidden">
          <CardHeader title="System" description={`${s.queued} queued · ${s.failedLastDay} failed in 24h · ${s.activeDevices} subscribed browsers`}
            action={<Button size="sm" variant="outline" loading={busy} onClick={() => void runNow()} leftIcon={<Play className="h-3.5 w-3.5" />}>Run jobs now</Button>} />
          <CardBody className="space-y-3 px-0 pt-3">
            <div className="flex flex-wrap gap-2 px-5">
              {([
                ['Firebase push', s.configured.push],
                [`Email${s.configured.emailProvider ? ` (${s.configured.emailProvider})` : ''}`, s.configured.email],
                ['Email webhooks', s.configured.emailWebhook],
                ['Cron secret', s.configured.cronSecret],
                ['PUBLIC_API_URL', Boolean(s.configured.publicApiUrl)]
              ] as const).map(([label, ok]) => <Badge key={label} tone={ok ? 'success' : 'warning'}>{label}: {ok ? 'set' : 'missing'}</Badge>)}
              <Badge>Links point to {s.configured.frontendUrl}</Badge>
            </div>
            <Table head={['Job', 'Day', 'Last run', 'Status', 'Runs / failures', 'Last result']}>
              {s.jobs.map((j) => (
                <tr key={j.id}>
                  <Td>{j.job}</Td><Td>{j.runKey}</Td><Td className="whitespace-nowrap">{formatDateTime(j.finishedAt)}</Td>
                  <Td><Badge tone={j.status === 'ok' ? 'success' : 'danger'}>{j.status}</Badge></Td>
                  <Td>{j.runs} / {j.failures}</Td>
                  <Td className="max-w-xs break-words text-xs text-muted-foreground">{j.error ?? JSON.stringify(j.summary)}</Td>
                </tr>
              ))}
            </Table>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
