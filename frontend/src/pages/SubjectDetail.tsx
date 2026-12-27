import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Layers, Play, Timer } from 'lucide-react';
import { api, buildQuery, getErrorMessage } from '../lib/api';
import type { Catalog, Question, QuestionListResponse } from '../lib/types';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { Input } from '../components/ui/Input';
import { cn } from '../utils/cn';
import { countStatuses, questionStatus } from './pyq/shared';
import { useQuestionPatches } from './pyq/questionSet';
import { PyqQuestion } from './pyq/PyqQuestion';

const TILE: Record<string, string> = {
  right: 'border-success/70 bg-success/15 text-success hover:bg-success/25',
  wrong: 'border-destructive/70 bg-destructive/15 text-destructive hover:bg-destructive/25',
  skipped: 'border-warning/60 bg-warning/15 text-warning hover:bg-warning/25',
  new: 'border-border bg-card text-foreground hover:border-primary/60 hover:bg-secondary/60'
};

const topicKey = (q: Question) => q.topic?.topicCode ?? '_none';

/** Order of the tiles inside a topic, and therefore of Next / Previous. */
const byNewest = (a: Question, b: Question) =>
  (b.session?.paper?.exam?.year ?? 0) - (a.session?.paper?.exam?.year ?? 0) || a.questionNumber - b.questionNumber;

async function fetchAll(subject: string): Promise<Question[]> {
  const out: Question[] = [];
  let offset = 0;
  for (let guard = 0; guard < 20; guard += 1) {
    const d = await api.get<QuestionListResponse>(`/questions${buildQuery({ subject, limit: 100, offset })}`);
    out.push(...d.questions);
    offset += d.questions.length;
    if (d.questions.length === 0 || offset >= d.total) break;
  }
  return out;
}

export default function SubjectDetail() {
  const { subjectCode = '' } = useParams<{ subjectCode: string }>();
  const navigate = useNavigate();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [params] = useSearchParams();
  const questionId = params.get('questionId');
  const { apply, onPatch } = useQuestionPatches();
  const patched = useMemo(() => apply(questions), [apply, questions]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, qs] = await Promise.all([api.get<Catalog>('/catalog'), fetchAll(subjectCode)]);
      setCatalog(c);
      setQuestions(qs);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load this subject.'));
    } finally {
      setLoading(false);
    }
  }, [subjectCode]);

  useEffect(() => {
    void load();
  }, [load]);

  const subject = catalog?.subjects.find((s) => s.subjectCode === subjectCode);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, { name: string; items: Question[] }>();
    for (const item of patched) {
      const code = topicKey(item);
      const name = item.topic?.topicName ?? 'Other';
      if (q && !name.toLowerCase().includes(q)) continue;
      (map.get(code) ?? map.set(code, { name, items: [] }).get(code)!).items.push(item);
    }
    return Array.from(map.entries())
      .map(([code, g]) => ({
        code,
        name: g.name,
        items: g.items.sort(byNewest)
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [patched, query]);

  const subjectPath = `/app/subjects/${encodeURIComponent(subjectCode)}`;

  // A question opened from this subject stays here, so Next / Previous walk its topic.
  if (questionId) {
    const current = patched.find((q) => q.id === questionId);
    const items = current ? patched.filter((q) => topicKey(q) === topicKey(current)).sort(byNewest) : null;
    return (
      <PyqQuestion
        key={questionId}
        questionId={questionId}
        set={{
          title: current?.topic?.topicName ?? 'Topic',
          crumbs: [
            { label: 'Subjects', to: '/app/subjects' },
            { label: subject?.subjectName ?? 'Subject', to: subjectPath }
          ],
          backHref: subjectPath,
          items: loading ? null : items ?? [],
          hrefFor: (id) => `${subjectPath}?questionId=${id}`,
          onPatch
        }}
      />
    );
  }

  if (loading) return <PageSkeleton />;
  if (error || !catalog) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }
  if (!subject) {
    return (
      <Card>
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="Subject not found"
          description="This subject does not exist in the question bank."
          action={<Link to="/app/subjects"><Button variant="outline">All subjects</Button></Link>}
        />
      </Card>
    );
  }

  const counts = countStatuses(patched);

  return (
    <div className="space-y-5">
      <nav className="text-[13px] text-muted-foreground" aria-label="Breadcrumb">
        <Link to="/app/subjects" className="underline-offset-2 hover:text-foreground hover:underline">Subjects</Link>
        <span className="mx-1.5">›</span>
        <span className="text-foreground">{subject.subjectName}</span>
      </nav>

      <div>
        <h1 className="flex items-center gap-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
          <Layers className="h-8 w-8 text-primary" /> {subject.subjectName}
        </h1>
        <p className="mt-2 text-[14px] text-muted-foreground">
          {questions.length} questions · {groups.length} topics · {counts.right} right · {counts.wrong} wrong · {questions.length - counts.right - counts.wrong} not tried
        </p>
      </div>

      <div className="flex flex-wrap gap-2.5">
        <Link to={`/app/practice?mode=subject&subject=${encodeURIComponent(subject.subjectCode)}`}>
          <Button size="lg" leftIcon={<Play className="h-4 w-4" />}>Practise this subject</Button>
        </Link>
        <Link to="/app/mock-tests">
          <Button size="lg" variant="outline" leftIcon={<Timer className="h-4 w-4" />}>Subject test</Button>
        </Link>
        <Link to="/app/subjects">
          <Button size="lg" variant="outline">All subjects</Button>
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><i className="h-3.5 w-3.5 rounded-[4px] border-2 border-success/70" /> Got right</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-3.5 w-3.5 rounded-[4px] border-2 border-destructive/70" /> Got wrong</span>
          <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-primary" /> Bookmarked</span>
          <span className="inline-flex items-center gap-1.5"><b className="rounded bg-secondary px-1 text-[9px]">NAT</b> Numerical</span>
          <span className="inline-flex items-center gap-1.5"><b className="rounded bg-secondary px-1 text-[9px]">MSQ</b> Multiple select</span>
          <span>Others are MCQ</span>
        </div>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a topic…" className="h-9 sm:w-56" aria-label="Find a topic" />
      </div>

      {groups.length === 0 ? (
        <Card><EmptyState title="No topic matches" description="Try a different keyword." /></Card>
      ) : (
        groups.map((g) => (
          <section key={g.code} className="space-y-3">
            <h2 className="text-[15px] font-bold text-foreground">
              {g.name} <span className="font-medium text-muted-foreground">· {g.items.length}</span>
            </h2>
            <div className="stagger grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-9 xl:grid-cols-12">
              {g.items.map((q) => (
                <button
                  key={q.id}
                  onClick={() => navigate(`${subjectPath}?questionId=${q.id}`)}
                  title={`GATE ${q.session?.paper?.exam?.year} · Q.${q.questionNumber} · ${q.type} · ${q.marks} mark${q.marks === 1 ? '' : 's'}`}
                  className={cn('relative rounded-xl border-2 px-2.5 py-2 text-left transition-all hover:-translate-y-0.5', TILE[questionStatus(q)])}
                >
                  <span className="block text-[14px] font-bold leading-tight">{q.session?.paper?.exam?.year ?? '—'}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-[13px] font-bold leading-tight">
                    Q.{q.questionNumber}
                    {q.type !== 'MCQ' ? (
                      <span className="rounded bg-secondary px-1 py-px text-[8px] font-bold uppercase text-muted-foreground">{q.type}</span>
                    ) : null}
                  </span>
                  {q.userState?.bookmarked ? <i className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" /> : null}
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
