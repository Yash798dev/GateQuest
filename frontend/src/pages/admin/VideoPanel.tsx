import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Video as VideoIcon } from 'lucide-react';
import { api, buildQuery, getErrorMessage } from '../../lib/api';
import { formatClock, formatDateTime } from '../../lib/format';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState, ErrorState, InlineNotice } from '../../components/ui/Feedback';
import { Checkbox, Field, Input, Select, Textarea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { VIDEO_CATEGORY_LABELS } from '../../components/VideoLessons';
import { toast } from '../../store/toastStore';

type Category = keyof typeof VIDEO_CATEGORY_LABELS;
type Department = 'CS' | 'EC';
interface Summary {
  counts: Record<string, number>;
  reported: number;
  unavailable: number;
  youtube: { configured: boolean; searchesUsed: number; searchLimit: number };
  auto: { enabled: boolean; last: { detail: string; at: string } | null };
  rules: { publish: number; review: number; scoreMax: Record<string, number>; technicalMax: number; checks: Record<string, string>; categories: Category[] };
}
interface Concept { id: string; name: string; terms: string[]; excludeTerms: string[]; topic: string | null; subject: string | null; questions: number; verified: number }
interface Topic { id: string; name: string; subject: string }
interface TagQuestion { id: string; label: string; text: string; tagged: boolean; suggested: boolean }
interface Screening { titleMatches: string[]; descriptionMatches: string[]; warnings: string[]; blockers: string[] }
interface Mapping {
  id: string;
  status: string;
  category: Category;
  priority: number;
  totalScore: number | null;
  scores: Record<string, number> | null;
  reviewNote: string | null;
  screening: Screening | null;
  video: {
    id: string; youtubeVideoId: string; title: string; channelName: string; description: string; thumbnailUrl: string;
    durationSeconds: number; hasCaptions: boolean; availability: string; unavailableReason: string | null;
    blockedAt: string | null; blockReason: string | null; publishedAt: string; lastCheckedAt: string;
  };
  concept: { id: string; name: string } | null;
  question: { id: string; questionNumber: number; questionText: string } | null;
}
interface Detail {
  mapping: Mapping;
  history: Array<{ id: string; action: string; status: string | null; note: string | null; actor: string; createdAt: string }>;
  feedback: Array<{ id: string; kind: string; note: string | null; createdAt: string }>;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  VERIFIED: 'success', REJECTED: 'danger', NEEDS_REVERIFICATION: 'warning', HUMAN_REVIEWED: 'violet', AUTO_EVALUATED: 'info', PENDING: 'neutral'
};
const words = (value: string) => value.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const SCORE_LABELS: Record<string, string> = {
  concept: 'Exact concept relevance', content: 'What the lecture actually covers', syllabus: 'GATE syllabus alignment',
  teaching: 'Teaching quality', channel: 'Channel credibility'
};
const splitTerms = (value: string) => value.split(',').map((t) => t.trim()).filter(Boolean);

/** Video lessons: concepts, question tagging, candidate discovery and human review. */
export function VideoPanel() {
  const [view, setView] = useState<'queue' | 'concepts'>('queue');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api.get<Summary>('/admin/videos/summary').then((s) => { setSummary(s); setError(null); }).catch((e) => setError(getErrorMessage(e)));
  }, [version]);

  if (error) return <ErrorState message={error} onRetry={changed} />;

  return (
    <div className="space-y-4" data-testid="video-panel">
      {summary && !summary.youtube.configured ? (
        <InlineNotice tone="warning" title="YouTube is not connected">
          Set <code>YOUTUBE_API_KEY</code> on the backend to discover, add and re-check videos.
        </InlineNotice>
      ) : null}
      {summary ? (
        <InlineNotice title={summary.auto.enabled ? 'Automatic filling is on' : 'Automatic filling is off'}>
          {summary.auto.enabled
            ? summary.auto.last ? `${summary.auto.last.detail} · ${formatDateTime(summary.auto.last.at)}` : 'Starting: the first step runs within a minute.'
            : 'Set GEMINI_API_KEY and YOUTUBE_API_KEY on the backend to let the server find and check videos itself.'}
        </InlineNotice>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {(['queue', 'concepts'] as const).map((v) => (
          <Button key={v} size="sm" variant={view === v ? 'primary' : 'outline'} onClick={() => setView(v)}>
            {v === 'queue' ? 'Review queue' : 'Concepts & discovery'}
          </Button>
        ))}
        {summary ? (
          <p className="ml-auto text-2xs text-muted-foreground">
            {summary.counts.VERIFIED ?? 0} published · {summary.reported} reported · {summary.unavailable} unavailable ·
            searches today {summary.youtube.searchesUsed}/{summary.youtube.searchLimit}
          </p>
        ) : null}
      </div>
      {summary ? view === 'queue' ? <Queue rules={summary.rules} version={version} onChanged={changed} /> : <Concepts onChanged={changed} /> : null}
    </div>
  );
}

function Queue({ rules, version, onChanged }: { rules: Summary['rules']; version: number; onChanged: () => void }) {
  const [status, setStatus] = useState('awaiting');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ mappings: Mapping[]; total: number; pageSize: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api.get<{ mappings: Mapping[]; total: number; pageSize: number }>(`/admin/videos/queue${buildQuery({ status, search, page })}`)
      .then(setData)
      .catch((e) => setError(getErrorMessage(e)));
  }, [status, search, page]);

  useEffect(() => {
    const timer = window.setTimeout(load, 250);
    return () => window.clearTimeout(timer);
  }, [load, version]);

  const sweep = async () => {
    try {
      const r = await api.post<{ checked: number; unavailable: number; changed: number }>('/admin/videos/maintenance');
      toast.success('Check finished', `${r.checked} checked · ${r.unavailable} unavailable · ${r.changed} changed`);
      onChanged();
    } catch (e) {
      toast.error('Check failed', getErrorMessage(e));
    }
  };

  return (
    <Card>
      <CardHeader
        title="Recommendations"
        description="Nothing reaches students until someone has watched it and approved it here."
        icon={<VideoIcon className="h-4 w-4" />}
        action={<Button variant="ghost" size="sm" onClick={() => void sweep()} leftIcon={<RefreshCw className="h-4 w-4" />}>Check videos now</Button>}
      />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} className="h-9 w-auto py-1.5 text-sm">
            {['awaiting', 'VERIFIED', 'HUMAN_REVIEWED', 'NEEDS_REVERIFICATION', 'REJECTED', 'reported', 'unavailable', 'due'].map((s) => (
              <option key={s} value={s}>{s === 'due' ? 'Due for re-review' : words(s)}</option>
            ))}
          </Select>
          <Input aria-label="Search videos" placeholder="Search title, channel or concept" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} className="h-9 min-w-0 flex-1 py-1.5 text-sm" />
        </div>
        {error ? <ErrorState message={error} onRetry={load} /> : data && !data.mappings.length ? (
          <EmptyState title="Nothing here" description="Add concepts, then discover or add videos." />
        ) : (
          data?.mappings.map((m) => (
            <div key={m.id} className="flex flex-col gap-3 rounded-xl border border-border bg-surface/40 p-3 sm:flex-row" data-testid="video-row">
              <img src={m.video.thumbnailUrl} alt="" loading="lazy" className="aspect-video w-full rounded-lg bg-secondary object-cover sm:w-40" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-foreground">{m.video.title}</p>
                <p className="text-xs text-muted-foreground">
                  {m.video.channelName} · {formatClock(m.video.durationSeconds)} · for {m.concept?.name ?? `question ${m.question?.questionNumber}`}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone={STATUS_TONE[m.status]}>{words(m.status)}</Badge>
                  {m.totalScore !== null ? <Badge>{m.totalScore}/100</Badge> : null}
                  {m.video.availability !== 'AVAILABLE' ? <Badge tone="danger">{m.video.unavailableReason ?? 'Unavailable'}</Badge> : null}
                  {m.video.blockedAt ? <Badge tone="danger">Removed</Badge> : null}
                  {m.screening?.warnings.length ? <Badge tone="warning">{m.screening.warnings.length} warnings</Badge> : null}
                </div>
              </div>
              <Button variant="outline" size="sm" className="self-start" onClick={() => setOpen(m.id)}>Review</Button>
            </div>
          ))
        )}
        {data && data.total > data.pageSize ? (
          <div className="flex items-center justify-between text-2xs text-muted-foreground">
            <Button variant="ghost" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
            <span>Page {page + 1} of {Math.ceil(data.total / data.pageSize)}</span>
            <Button variant="ghost" size="sm" disabled={(page + 1) * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Older</Button>
          </div>
        ) : null}
      </CardBody>
      {open ? <Review key={open} id={open} rules={rules} onClose={() => setOpen(null)} onChanged={onChanged} /> : null}
    </Card>
  );
}

function Review({ id, rules, onClose, onChanged }: { id: string; rules: Summary['rules']; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [category, setCategory] = useState<Category>('CONCEPT_EXPLANATION');
  const [priority, setPriority] = useState('0');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get<Detail>(`/admin/videos/mappings/${id}`);
      setDetail(d);
      setCategory(d.mapping.category);
      setPriority(String(d.mapping.priority));
    } catch (e) {
      toast.error('Could not load the video', getErrorMessage(e));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const act = async (run: () => Promise<unknown>) => {
    setBusy(true);
    try {
      const result = (await run()) as { status?: string; reason?: string } | undefined;
      toast.success(result?.status ? words(result.status) : 'Saved', result?.reason || undefined);
      onChanged();
      await load();
    } catch (e) {
      toast.error('Not saved', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const m = detail?.mapping;
  const complete = Object.keys(rules.scoreMax).every((k) => scores[k] !== undefined && scores[k] !== '');
  const review = (decision: 'approve' | 'reject') =>
    act(() => api.post(`/admin/videos/mappings/${id}/review`, {
      decision, note, category, checks,
      scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Number(v)]))
    }));

  return (
    <Modal open onClose={onClose} title="Review video" size="xl">
      {!m ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <div className="space-y-4 text-sm">
          <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
            <iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${m.video.youtubeVideoId}?rel=0`} title={m.video.title} allow="encrypted-media; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
          </div>
          <div>
            <p className="font-semibold text-foreground">{m.video.title}</p>
            <p className="text-xs text-muted-foreground">
              {m.video.channelName} · {formatClock(m.video.durationSeconds)} · published {formatDateTime(m.video.publishedAt)} · checked {formatDateTime(m.video.lastCheckedAt)}
            </p>
            <a href={`https://www.youtube.com/watch?v=${m.video.youtubeVideoId}`} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand dark:text-primary">
              Open on YouTube <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
          <InlineNotice title={m.concept ? `Judge it for the concept: ${m.concept.name}` : `Judge it for question ${m.question?.questionNumber}`}>
            {m.question ? <p className="line-clamp-4">{m.question.questionText}</p> : null}
            <p>No transcript was examined: YouTube only gives captions to a video&apos;s owner. Watch the lecture.</p>
          </InlineNotice>
          {m.screening ? (
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
              <li>Concept named in title: {m.screening.titleMatches.join(', ') || 'no'}; in description: {m.screening.descriptionMatches.join(', ') || 'no'}</li>
              {[...m.screening.blockers, ...m.screening.warnings].map((w) => <li key={w} className="text-warning">{w}</li>)}
            </ul>
          ) : null}
          <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Description</summary><p className="mt-1 whitespace-pre-wrap break-words">{m.video.description}</p></details>

          {detail.feedback.length ? (
            <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs">
              <p className="font-semibold text-foreground">Student feedback ({detail.feedback.length} open)</p>
              {detail.feedback.map((f) => <p key={f.id}>{words(f.kind)}{f.note ? `: ${f.note}` : ''}</p>)}
              <Button size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => void act(() => api.post(`/admin/videos/videos/${m.video.id}/feedback/resolve`))}>Mark handled</Button>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {Object.entries(rules.scoreMax).map(([key, max]) => (
              <Field key={key} label={`${SCORE_LABELS[key] ?? key} (0–${max})`}>
                <Input type="number" min={0} max={max} value={scores[key] ?? ''} placeholder={m.scores ? `last: ${m.scores[key]}` : ''} onChange={(e) => setScores((s) => ({ ...s, [key]: e.target.value }))} aria-label={SCORE_LABELS[key] ?? key} />
              </Field>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Technical quality adds up to {rules.technicalMax} automatically. {rules.publish}+ publishes; {rules.review}–{rules.publish - 1} needs a second confirmation; lower is rejected.
          </p>
          <div className="space-y-2">
            {Object.entries(rules.checks).map(([key, label]) => (
              <Checkbox key={key} label={label} checked={Boolean(checks[key])} onChange={(v) => setChecks((c) => ({ ...c, [key]: v }))} />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="Category">
              <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
                {rules.categories.map((c) => <option key={c} value={c}>{VIDEO_CATEGORY_LABELS[c]}</option>)}
              </Select>
            </Field>
            <Field label="Priority (0–100, higher shows first)">
              <Input aria-label="Priority" type="number" min={0} max={100} value={priority} onChange={(e) => setPriority(e.target.value)} />
            </Field>
          </div>
          <Field label="Note (required to reject, confirm or remove)">
            <Textarea aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {m.reviewNote ? <p className="text-xs text-muted-foreground">Last note: {m.reviewNote}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!complete} loading={busy} onClick={() => void review('approve')}>Submit approval</Button>
            <Button variant="outline" disabled={busy || !note} onClick={() => void review('reject')}>Reject</Button>
            {m.status === 'HUMAN_REVIEWED' ? <Button variant="outline" disabled={busy || !note} onClick={() => void act(() => api.post(`/admin/videos/mappings/${id}/confirm`, { note }))}>Confirm and publish</Button> : null}
            <Button variant="ghost" disabled={busy} onClick={() => void act(() => api.patch(`/admin/videos/mappings/${id}`, { priority: Number(priority), category }))}>Save category and priority</Button>
            {m.status === 'VERIFIED' ? <Button variant="ghost" disabled={busy} onClick={() => void act(() => api.patch(`/admin/videos/mappings/${id}`, { reverify: true }))}>Mark for re-verification</Button> : null}
            <Button variant="ghost" className="text-destructive" disabled={busy || (!m.video.blockedAt && !note)} onClick={() => void act(() => api.post(`/admin/videos/videos/${m.video.id}/block`, { blocked: !m.video.blockedAt, note }))}>
              {m.video.blockedAt ? 'Restore video' : 'Remove everywhere'}
            </Button>
          </div>
          <div className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">History</p>
            {detail.history.map((h) => (
              <p key={h.id}>{formatDateTime(h.createdAt)} · {words(h.action)}{h.status ? ` → ${words(h.status)}` : ''} · {h.actor}{h.note ? ` · ${h.note}` : ''}</p>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Concepts({ onChanged }: { onChanged: () => void }) {
  const [department, setDepartment] = useState<Department>('CS');
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [form, setForm] = useState({ topicId: '', name: '', terms: '', excludeTerms: '' });
  const [tagging, setTagging] = useState<Concept | null>(null);
  const [adding, setAdding] = useState<{ concept: Concept; url: string; category: Category } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.get<{ concepts: Concept[] }>(`/admin/videos/concepts?department=${department}`).then((d) => setConcepts(d.concepts)).catch((e) => toast.error('Could not load concepts', getErrorMessage(e)));
  }, [department]);
  useEffect(load, [load]);
  useEffect(() => {
    setForm((f) => ({ ...f, topicId: '' }));
    api.get<{ topics: Topic[] }>(`/admin/videos/topics?department=${department}`).then((d) => setTopics(d.topics)).catch((e) => toast.error('Could not load topics', getErrorMessage(e)));
  }, [department]);

  const run = async (key: string, work: () => Promise<string>) => {
    setBusy(key);
    try {
      toast.success(await work());
      load();
      onChanged();
    } catch (e) {
      toast.error('That did not work', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Concepts"
        description="A concept is what a question actually tests. Tag its questions, then add or discover videos for it."
        action={
          <Select aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value as Department)} className="h-9 w-auto py-1.5 text-sm">
            <option value="CS">Computer Science</option>
            <option value="EC">Electronics</option>
          </Select>
        }
      />
      <CardBody className="space-y-3">
        <form
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run('create', async () => {
              await api.post('/admin/videos/concepts', { departmentCode: department, topicId: form.topicId, name: form.name, terms: splitTerms(form.terms), excludeTerms: splitTerms(form.excludeTerms) });
              setForm((f) => ({ ...f, name: '', terms: '', excludeTerms: '' }));
              return 'Concept created';
            });
          }}
        >
          <Select aria-label="Topic" value={form.topicId} onChange={(e) => setForm({ ...form, topicId: e.target.value })} required>
            <option value="">Choose a topic</option>
            {topics.map((t) => <option key={t.id} value={t.id}>{t.subject} · {t.name}</option>)}
          </Select>
          <Input aria-label="Concept name" placeholder="Concept, e.g. Binary Search" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Input aria-label="Other names" placeholder="Other names, comma separated" value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} />
          <Input aria-label="Not to be confused with" placeholder="Not to be confused with, comma separated" value={form.excludeTerms} onChange={(e) => setForm({ ...form, excludeTerms: e.target.value })} />
          <Button type="submit" size="sm" loading={busy === 'create'} className="sm:col-span-2 sm:justify-self-start">Add concept</Button>
        </form>

        {concepts.map((c) => (
          <div key={c.id} className="rounded-xl border border-border bg-surface/40 p-3 text-sm" data-testid="concept-row">
            <p className="font-semibold text-foreground">{c.name}</p>
            <p className="text-xs text-muted-foreground">{c.subject} · {c.topic ?? 'Topic removed'} · {c.questions} questions · {c.verified} published</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setTagging(c)}>Tag questions</Button>
              <Button variant="outline" size="sm" onClick={() => setAdding({ concept: c, url: '', category: 'CONCEPT_EXPLANATION' })}>Add by link</Button>
              <Button
                variant="outline"
                size="sm"
                loading={busy === c.id}
                disabled={busy !== null}
                onClick={() => void run(c.id, async () => {
                  const r = await api.post<{ found: number; queued: number; skipped: number }>('/admin/videos/discover', { conceptId: c.id });
                  return `${r.queued} queued for review (${r.found} found, ${r.skipped} screened out)`;
                })}
              >
                Discover
              </Button>
            </div>
          </div>
        ))}
        {!concepts.length ? <EmptyState title="No concepts yet" description="Create one above." /> : null}
      </CardBody>

      {tagging ? <Tagging key={tagging.id} concept={tagging} onClose={() => setTagging(null)} onSaved={load} /> : null}
      <Modal open={adding !== null} onClose={() => setAdding(null)} title={`Add a video for ${adding?.concept.name ?? ''}`}>
        {adding ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run('add', async () => {
                await api.post('/admin/videos/add', { url: adding.url, conceptId: adding.concept.id, category: adding.category });
                setAdding(null);
                return 'Added to the review queue';
              });
            }}
          >
            <Input aria-label="YouTube link" placeholder="https://youtu.be/…" value={adding.url} onChange={(e) => setAdding({ ...adding, url: e.target.value })} required />
            <Select aria-label="Category" value={adding.category} onChange={(e) => setAdding({ ...adding, category: e.target.value as Category })}>
              {Object.entries(VIDEO_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
            <Button type="submit" loading={busy === 'add'}>Add</Button>
          </form>
        ) : null}
      </Modal>
    </Card>
  );
}

function Tagging({ concept, onClose, onSaved }: { concept: Concept; onClose: () => void; onSaved: () => void }) {
  const [questions, setQuestions] = useState<TagQuestion[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<{ questions: TagQuestion[] }>(`/admin/videos/concepts/${concept.id}/questions`)
      .then((d) => {
        setQuestions(d.questions);
        setPicked(new Set(d.questions.filter((q) => q.tagged).map((q) => q.id)));
      })
      .catch((e) => toast.error('Could not load questions', getErrorMessage(e)));
  }, [concept.id]);

  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/admin/videos/concepts/${concept.id}/questions`, { questionIds: [...picked] });
      toast.success(`${picked.size} questions tagged`);
      onSaved();
      onClose();
    } catch (e) {
      toast.error('Not saved', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Which questions test ${concept.name}?`}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!questions} onClick={() => void save()}>Save {picked.size} tags</Button></div>}
    >
      <div className="space-y-2">
        {questions?.map((q) => (
          <Checkbox
            key={q.id}
            label={<span>{q.label} {q.suggested ? <Badge tone="info">names the concept</Badge> : null}</span>}
            description={q.text}
            checked={picked.has(q.id)}
            onChange={(on) => setPicked((set) => {
              const next = new Set(set);
              if (on) next.add(q.id); else next.delete(q.id);
              return next;
            })}
          />
        ))}
        {questions && !questions.length ? <p className="text-sm text-muted-foreground">This topic has no questions.</p> : null}
      </div>
    </Modal>
  );
}
