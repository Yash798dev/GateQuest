import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, Filter, Timer } from 'lucide-react';
import { api, buildQuery, getErrorMessage } from '../../lib/api';
import type { FiltersResponse, Question, QuestionListResponse } from '../../lib/types';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/Feedback';
import { Card } from '../../components/ui/Card';
import { cn } from '../../utils/cn';
import { countStatuses, questionStatus, sortQuestions, type QStatus } from './shared';

const SELECT =
  'h-11 w-full rounded-xl border-2 border-border bg-card px-3 text-[14px] font-medium text-foreground outline-none transition-colors focus:border-primary';

const STATUS_BADGE: Record<QStatus, { label: string; cls: string } | null> = {
  right: { label: 'Right', cls: 'bg-success/15 text-success' },
  wrong: { label: 'Wrong', cls: 'bg-destructive/15 text-destructive' },
  skipped: { label: 'Skipped', cls: 'bg-warning/15 text-warning' },
  new: null
};

export function PyqPaper({ year, params, setParams }: { year: string; params: URLSearchParams; setParams: (p: URLSearchParams) => void }) {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FiltersResponse | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [section, setSection] = useState('');
  const [topic, setTopic] = useState('');
  const [marks, setMarks] = useState('');
  const [type, setType] = useState('');
  const [show, setShow] = useState('');

  const paperParam = params.get('paper') ?? '';
  const sessionParam = params.get('session') ?? '';

  useEffect(() => {
    api.get<FiltersResponse>('/questions/filters').then(setFilters).catch(() => undefined);
  }, []);

  // Paper/session combos of this year (usually a single one).
  const variants = useMemo(() => {
    if (!filters) return [];
    return filters.papers
      .filter((p) => String(p.year) === year)
      .flatMap((p) => p.sessions.map((s) => ({ paper: p.paperCode, session: s.sessionNumber, name: p.paperName, count: s.questionCount })));
  }, [filters, year]);

  const active = useMemo(
    () => variants.find((v) => v.paper === paperParam && String(v.session) === sessionParam) ?? variants[0],
    [variants, paperParam, sessionParam]
  );

  useEffect(() => {
    if (!filters) return;
    if (!active) {
      setLoading(false);
      setQuestions([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get<QuestionListResponse>(
        `/questions${buildQuery({ year, paper: active.paper, session: active.session, limit: 100, offset: 0 })}`
      )
      .then((d) => {
        if (!cancelled) setQuestions(sortQuestions(d.questions));
      })
      .catch((e) => {
        if (!cancelled) setError(getErrorMessage(e, 'Could not load this paper.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters, active, year]);

  const counts = useMemo(() => countStatuses(questions), [questions]);
  const total = questions.length;
  const sections = useMemo(() => Array.from(new Set(questions.map((q) => q.section))).filter(Boolean), [questions]);
  const topics = useMemo(() => {
    const map = new Map<string, string>();
    questions.forEach((q) => q.topic && map.set(q.topic.topicCode, q.topic.topicName));
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [questions]);
  const types = useMemo(() => Array.from(new Set(questions.map((q) => q.type))), [questions]);
  const totalMarks = questions.reduce((s, q) => s + q.marks, 0);

  const filtered = useMemo(
    () =>
      questions.filter((q) => {
        if (section && q.section !== section) return false;
        if (topic && q.topic?.topicCode !== topic) return false;
        if (type && q.type !== type) return false;
        if (marks === '1' && q.marks !== 1) return false;
        if (marks === '2' && q.marks !== 2) return false;
        const st = questionStatus(q);
        if (show === 'new' && st !== 'new') return false;
        if (show === 'right' && st !== 'right') return false;
        if (show === 'wrong' && st !== 'wrong') return false;
        if (show === 'bookmarked' && !q.userState?.bookmarked) return false;
        if (show === 'mistakes' && !q.userState?.inMistakeBook) return false;
        return true;
      }),
    [questions, section, topic, marks, type, show]
  );

  const groups = useMemo(() => {
    const map = new Map<string, Question[]>();
    filtered.forEach((q) => {
      const key = `${q.section || 'Questions'} · ${q.marks} mark${q.marks === 1 ? '' : 's'} each`;
      (map.get(key) ?? map.set(key, []).get(key)!).push(q);
    });
    return Array.from(map.entries());
  }, [filtered]);

  const reset = () => {
    setSection('');
    setTopic('');
    setMarks('');
    setType('');
    setShow('');
  };
  const filtersActive = Boolean(section || topic || marks || type || show);
  const dept = variants[0]?.name?.replace(/^GATE\s*\d{4}\s*[-–·]?\s*/i, '') || '';
  const first = questions.find((q) => questionStatus(q) === 'new') ?? questions[0];

  return (
    <div className="space-y-5">
      <nav className="text-[13px] text-muted-foreground" aria-label="Breadcrumb">
        <Link to="/app/pyq" className="underline-offset-2 hover:text-foreground hover:underline">Papers</Link>
        <span className="mx-1.5">›</span>
        <span className="text-foreground">GATE {year}</span>
      </nav>

      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
          GATE {year}{dept ? ` · ${dept}` : ''}
        </h1>
        <p className="mt-2 text-[14px] text-muted-foreground">
          {total} questions · {totalMarks} marks · 3 hours. Open any question to answer it, then see the full solution.
        </p>
        {variants.length > 1 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {variants.map((v) => {
              const on = active && v.paper === active.paper && v.session === active.session;
              return (
                <button
                  key={`${v.paper}-${v.session}`}
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    next.set('paper', v.paper);
                    next.set('session', String(v.session));
                    setParams(next);
                  }}
                  className={cn(
                    'rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  )}
                >
                  {v.paper} · Session {v.session}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Progress */}
      <div className="max-w-xl">
        <div className="flex h-3 overflow-hidden rounded-md bg-secondary">
          <span className="bg-success" style={{ width: `${total ? (counts.right / total) * 100 : 0}%` }} />
          <span
            className="bg-destructive/80"
            style={{
              width: `${total ? (counts.wrong / total) * 100 : 0}%`,
              backgroundImage: 'repeating-linear-gradient(135deg, transparent 0 3px, rgba(255,255,255,.35) 3px 5px)'
            }}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 text-[12.5px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-success" /> {counts.right} right</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-destructive/80" /> {counts.wrong} wrong</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-secondary ring-1 ring-border" /> {total - counts.right - counts.wrong} not tried</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2.5">
        <Link to="/app/mock-tests">
          <Button size="lg" leftIcon={<Timer className="h-4 w-4" />}>Take the timed mock</Button>
        </Link>
        <Button
          size="lg"
          variant="outline"
          disabled={!first}
          onClick={() => first && navigate(`/app/pyq?questionId=${first.id}`)}
        >
          {counts.right + counts.wrong > 0 ? 'Continue practising' : 'Start from Q.1'}
        </Button>
        <Link to={`/app/practice?mode=pyq&year=${year}${active ? `&paper=${encodeURIComponent(active.paper)}&session=${active.session}` : ''}`}>
          <Button size="lg" variant="ghost">Build a practice set</Button>
        </Link>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: 'Section', value: section, set: setSection, opts: [['', 'All sections'], ...sections.map((s) => [s, s])] },
          { label: 'Topic', value: topic, set: setTopic, opts: [['', 'All topics'], ...topics] },
          { label: 'Marks', value: marks, set: setMarks, opts: [['', '1 and 2 marks'], ['1', '1 mark'], ['2', '2 marks']] },
          { label: 'Type', value: type, set: setType, opts: [['', 'All types'], ...types.map((t) => [t, t])] },
          {
            label: 'Show',
            value: show,
            set: setShow,
            opts: [['', 'All questions'], ['new', 'Not tried'], ['right', 'Right'], ['wrong', 'Wrong'], ['bookmarked', 'Bookmarked'], ['mistakes', 'In mistake book']]
          }
        ].map((f) => (
          <label key={f.label} className="block">
            <span className="mb-1.5 block text-[13px] font-bold text-foreground">{f.label}</span>
            <select className={SELECT} value={f.value} onChange={(e) => f.set(e.target.value)}>
              {f.opts.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <p className="text-[13px] text-muted-foreground">Showing {filtered.length} of {total} questions</p>
        {filtersActive ? <Button variant="ghost" size="sm" onClick={reset}>Clear filters</Button> : null}
      </div>

      {error ? (
        <Card><ErrorState message={error} onRetry={() => setParams(new URLSearchParams(params))} /></Card>
      ) : loading ? (
        <div className="space-y-2.5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState icon={<Filter className="h-6 w-6" />} title="No questions match" description="Try a different topic or clear the filters." action={<Button variant="outline" onClick={reset}>Clear filters</Button>} />
        </Card>
      ) : (
        groups.map(([label, list]) => (
          <section key={label} className="space-y-2.5">
            <h2 className="pt-2 text-[14px] font-bold text-foreground">{label}</h2>
            {list.map((q) => {
              const badge = STATUS_BADGE[questionStatus(q)];
              return (
                <button
                  key={q.id}
                  onClick={() => navigate(`/app/pyq?questionId=${q.id}`)}
                  className="flex w-full items-center gap-4 rounded-2xl border border-border bg-card px-4 py-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-glow"
                >
                  <span className="w-12 shrink-0 font-display text-[16px] font-bold text-foreground">Q.{q.questionNumber}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-foreground">
                      {q.topic?.topicName ?? q.questionText.slice(0, 80)}
                    </span>
                    <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">
                      {q.subject?.subjectName} · {q.type} · {q.difficulty}
                    </span>
                  </span>
                  {q.userState?.bookmarked ? <Badge tone="brand">Saved</Badge> : null}
                  {q.userState?.inMistakeBook && !q.userState.mistakeRevisedAt ? <Badge tone="warning">Mistake</Badge> : null}
                  {badge ? <span className={cn('rounded-full px-3 py-1 text-[11.5px] font-bold', badge.cls)}>{badge.label}</span> : null}
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
          </section>
        ))
      )}
    </div>
  );
}
