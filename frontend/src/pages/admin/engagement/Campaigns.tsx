import { useEffect, useState } from 'react';
import { Eye, Monitor, Pencil, Plus, Send, Smartphone, Trash2, Users } from 'lucide-react';
import { api, getErrorMessage } from '../../../lib/api';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Checkbox, Field, Input, Select, Textarea } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { ErrorState, InlineNotice, PageSkeleton } from '../../../components/ui/Feedback';
import { toast } from '../../../store/toastStore';
import { useAdmin } from './shared';
import { Recipients } from './Recipients';

interface Campaign {
  id: string;
  name: string;
  type: string;
  automated: boolean;
  segment: string;
  userIds: string[];
  channels: string[];
  category: string;
  title: string;
  body: string;
  emailBody: string | null;
  ctaLabel: string;
  ctaPath: string;
  subjects: string[];
  status: string;
  sendHour: number;
  cooldownDays: number;
  maxPerUser: number;
  createdAt: string;
  stats: Record<string, number>;
}

interface Listing {
  campaigns: Campaign[];
  audiences: string[];
  categories: string[];
  channels: { push: boolean; email: boolean };
}

interface Preview {
  push: { title: string; body: string };
  link: string;
  email: { subject: string; html: string };
}

const AUDIENCE_LABELS: Record<string, string> = {
  all: 'Everyone', never: 'Never attempted', inactive_3: 'Inactive 3+ days', inactive_7: 'Inactive 7+ days', new: 'New, no question yet',
  never_attempted: 'Older accounts, never attempted', dormant_3: 'Inactive 3–6 days', dormant_7: 'Dormant 7+ days', active: 'Active', engaged: 'Engaged'
};
const VARIABLES = '{{user_name}} {{total_questions_attempted}} {{last_practice_date}} {{recommended_subject}} {{recommended_topic}} {{challenge_question}} {{current_streak}} {{motivational_message}} {{preparation_tip}}';

const blank = (userIds: string[]) => ({
  id: '', automated: false, name: '', segment: 'all', userIds, channels: ['inapp'], category: 'announcement', title: '', body: '', emailBody: '',
  ctaLabel: 'OPEN GATEQUEST', ctaPath: '/app', subjects: [] as string[], sendHour: 10, cooldownDays: 1, maxPerUser: 0
});
type Draft = ReturnType<typeof blank>;

export function Campaigns({ selectedUsers, onClearSelected }: { selectedUsers: string[]; onClearSelected: () => void }) {
  const { data, error, load } = useAdmin<Listing>('/campaigns');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<{ campaign: Campaign; content: Preview } | null>(null);
  const [width, setWidth] = useState<'desktop' | 'mobile'>('desktop');
  const [confirm, setConfirm] = useState<{ campaign: Campaign; total: number; reaching: number; push: number; email: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState<Campaign | null>(null);

  // arriving from the users table with a selection opens a message to exactly those people
  useEffect(() => {
    if (selectedUsers.length) setDraft(blank(selectedUsers));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) toast.success(done);
      await load();
      return true;
    } catch (err) {
      toast.error('That did not work', getErrorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const { id, automated, ...fields } = draft;
    const body = { ...fields, emailBody: fields.emailBody || null, subjects: fields.subjects.map((s) => s.trim()).filter(Boolean) };
    const ok = await run(() => (id ? api.patch(`/admin/engagement/campaigns/${id}`, body) : api.post('/admin/engagement/campaigns', body)), 'Campaign saved');
    if (ok) {
      setDraft(null);
      if (!automated) onClearSelected();
    }
  };

  const openPreview = (campaign: Campaign) =>
    run(async () => setPreview({ campaign, content: await api.get<Preview>(`/admin/engagement/campaigns/${campaign.id}/preview`) }));
  const openSend = (campaign: Campaign) =>
    run(async () => setConfirm({ campaign, ...(await api.get<{ total: number; reaching: number; push: number; email: number }>(`/admin/engagement/campaigns/${campaign.id}/recipients`)) }));

  if (error) return <Card><ErrorState message={error} onRetry={() => void load()} /></Card>;
  if (!data) return <PageSkeleton />;
  const count = confirm?.reaching ?? 0;

  const card = (c: Campaign) => (
    <Card key={c.id}>
      <CardBody className="space-y-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-semibold text-foreground">{c.name}</h4>
          {c.automated ? null : <Badge tone={c.status === 'sent' ? 'success' : 'neutral'}>{c.status}</Badge>}
        </div>
        <p className="line-clamp-2 text-xs text-muted-foreground">{c.title} · {c.body}</p>
        <p className="text-2xs text-muted-foreground">
          {c.channels.join(', ')}
          {c.automated ? '' : ` · ${c.userIds.length ? `${c.userIds.length} chosen users` : AUDIENCE_LABELS[c.segment]}`}
        </p>
        <p className="text-2xs text-muted-foreground">
          History: {Object.keys(c.stats).length ? Object.entries(c.stats).map(([k, v]) => `${v} ${k}`).join(', ') : 'nothing sent yet'}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" variant="outline" leftIcon={<Eye className="h-3.5 w-3.5" />} onClick={() => void openPreview(c)}>Preview</Button>
          <Button size="sm" variant="outline" leftIcon={<Users className="h-3.5 w-3.5" />} onClick={() => setPeople(c)}>{c.status === 'sent' ? 'Sent to' : 'Recipients'}</Button>
          {c.automated || c.status !== 'sent' ? (
            <Button size="sm" variant="outline" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setDraft({ ...blank([]), ...c, emailBody: c.emailBody ?? '' })}>Edit</Button>
          ) : null}
          <Button size="sm" leftIcon={<Send className="h-3.5 w-3.5" />} onClick={() => void openSend(c)}>Send now</Button>
          {!c.automated && c.status !== 'sent' ? (
            <Button size="sm" variant="ghost" aria-label="Delete campaign" onClick={() => { if (window.confirm(`Delete "${c.name}"?`)) void run(() => api.del(`/admin/engagement/campaigns/${c.id}`), 'Deleted'); }}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  return (
    <div className="space-y-4">
      {!data.channels.push || !data.channels.email ? (
        <InlineNotice tone="warning">
          {!data.channels.push ? 'Browser push is not configured (Firebase). ' : ''}{!data.channels.email ? 'Email is not configured. ' : ''}
          Those channels are skipped until the server variables are set.
        </InlineNotice>
      ) : null}
      <CardHeader className="!px-0 !pt-0" title="Ready-made campaigns" description="Nothing is sent by itself. Press Send now when you want one to go out." />
      <div className="grid gap-3 lg:grid-cols-2">{data.campaigns.filter((c) => c.automated).map(card)}</div>
      <div className="flex items-center justify-between gap-2 pt-2">
        <h3 className="text-card font-bold text-foreground">Your campaigns</h3>
        <Button size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setDraft(blank(selectedUsers))}>New campaign</Button>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">{data.campaigns.filter((c) => !c.automated).map(card)}</div>

      <Modal open={Boolean(draft)} onClose={() => setDraft(null)} size="lg" title={draft?.id ? 'Edit campaign' : 'New campaign'}
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Save</Button></div>}>
        {draft ? (
          <div className="space-y-3">
            <Field label="Campaign name" required><Input value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            {!draft.automated ? (
              <Field label="Audience">
                {draft.userIds.length ? (
                  <p className="text-sm text-foreground">{draft.userIds.length} chosen users <button className="ml-2 text-xs text-brand underline" onClick={() => set({ userIds: [] })}>use a segment instead</button></p>
                ) : (
                  <Select value={draft.segment} onChange={(e) => set({ segment: e.target.value })}>
                    {data.audiences.map((a) => <option key={a} value={a}>{AUDIENCE_LABELS[a] ?? a}</option>)}
                  </Select>
                )}
              </Field>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Channels">
                <div className="flex flex-wrap gap-2">
                  {[['push', 'Browser push'], ['email', 'Email'], ['inapp', 'In-app']].map(([value, label]) => (
                    <Checkbox key={value} label={label} checked={draft.channels.includes(value)} onChange={(on) => set({ channels: on ? [...draft.channels, value] : draft.channels.filter((c) => c !== value) })} />
                  ))}
                </div>
              </Field>
              <Field label="Category">
                <Select value={draft.category} onChange={(e) => set({ category: e.target.value })}>
                  {data.categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Title" required><Input maxLength={120} value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
            <Field label="Message (push and in-app)" required><Textarea maxLength={500} value={draft.body} onChange={(e) => set({ body: e.target.value })} /></Field>
            {draft.channels.includes('email') ? (
              <>
                <Field label="Email text" hint="A blank line starts a new paragraph. Empty uses the message above."><Textarea value={draft.emailBody} onChange={(e) => set({ emailBody: e.target.value })} /></Field>
                <Field label="Email subject lines" hint="One per line; they rotate"><Textarea value={draft.subjects.join('\n')} onChange={(e) => set({ subjects: e.target.value.split('\n') })} /></Field>
              </>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Button text"><Input value={draft.ctaLabel} onChange={(e) => set({ ctaLabel: e.target.value })} /></Field>
              <Field label="Button destination" hint="A page starting /app, or auto:challenge, auto:question, auto:practice"><Input value={draft.ctaPath} onChange={(e) => set({ ctaPath: e.target.value })} /></Field>
            </div>
            <p className="break-words text-2xs text-muted-foreground">Variables: {VARIABLES}</p>
          </div>
        ) : null}
      </Modal>

      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} size="xl" title={preview?.campaign.name} description="Filled with a real learner’s data; nothing is sent">
        {preview ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-border bg-surface/60 p-3">
              <p className="text-2xs font-semibold uppercase text-muted-foreground">Push / in-app</p>
              <p className="text-sm font-semibold text-foreground">{preview.content.push.title}</p>
              <p className="text-sm text-muted-foreground">{preview.content.push.body}</p>
              <p className="mt-1 break-all text-2xs text-muted-foreground">Opens {preview.content.link}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-sm text-foreground"><strong>Subject:</strong> {preview.content.email.subject}</p>
              <Button size="sm" variant={width === 'desktop' ? 'subtle' : 'outline'} onClick={() => setWidth('desktop')} leftIcon={<Monitor className="h-3.5 w-3.5" />}>Desktop</Button>
              <Button size="sm" variant={width === 'mobile' ? 'subtle' : 'outline'} onClick={() => setWidth('mobile')} leftIcon={<Smartphone className="h-3.5 w-3.5" />}>Mobile</Button>
            </div>
            {/* sandboxed: the preview can neither run scripts nor navigate the admin page */}
            <iframe title="Email preview" sandbox="" srcDoc={preview.content.email.html} className="mx-auto block h-[60vh] rounded-xl border border-border bg-white" style={{ width: width === 'desktop' ? '100%' : 375, maxWidth: '100%' }} />
            <div className="flex flex-wrap gap-2">
              {(['email', 'push', 'inapp'] as const).map((channel) => (
                <Button key={channel} size="sm" variant="outline" loading={busy} onClick={() => void run(() => api.post(`/admin/engagement/campaigns/${preview.campaign.id}/test`, { channel }), 'Test sent to you')}>
                  Send me a test {channel === 'inapp' ? 'in-app' : channel}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={Boolean(people)} onClose={() => setPeople(null)} size="lg" title={people?.name} description="Who this campaign reaches">
        {people ? <Recipients campaignId={people.id} history sentOnly={people.status === 'sent'} /> : null}
      </Modal>

      <Modal open={Boolean(confirm)} onClose={() => setConfirm(null)} size="lg" title="Send this campaign now?"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button loading={busy} disabled={!count} onClick={() => void run(() => api.post(`/admin/engagement/campaigns/${confirm!.campaign.id}/send`, { confirmRecipients: count }), 'Campaign sent').then(() => setConfirm(null))}>
            Send to {count} users
          </Button></div>}>
        {confirm ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              “{confirm.campaign.title}” goes by {confirm.campaign.channels.join(', ')}. Of {confirm.total} users, {confirm.push} will get push and {confirm.email} will get email. This cannot be undone.
              {' Opt-outs apply, and nobody gets this campaign twice in one day.'}
            </p>
            <Recipients campaignId={confirm.campaign.id} />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
