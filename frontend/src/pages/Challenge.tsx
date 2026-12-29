import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, BookOpen, BrainCircuit, CheckCircle2, Clock, Flame, Layers, Timer, XCircle, Zap } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { Question } from '../lib/types';
import { formatDate } from '../lib/format';
import { useAuthStore } from '../store/authStore';
import { useEngagementStore, type ChallengeStats } from '../store/engagementStore';
import { toast } from '../store/toastStore';
import { MathText } from '../components/MathText';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { EmptyState, ErrorState, PageSkeleton } from '../components/ui/Feedback';
import { cn } from '../utils/cn';

interface ChallengeData {
  id: string;
  day: string;
  open: boolean;
  closed: boolean;
  question: Question;
  openedAt: string | null;
  stats: ChallengeStats;
  result?: {
    submitted: boolean;
    userAnswer: string | null;
    isCorrect: boolean | null;
    xpEarned: number;
    timeTakenSeconds: number | null;
    correctAnswers: string[];
    explanation: string | null;
    whyOthersAreWrong: Record<string, string>;
  };
  related?: Array<{ id: string; type: string; marks: number; difficulty: string; topicName: string; year: number; preview: string }>;
  links?: { topic: string; subject: string; mocks: string; solution: string };
}

interface History {
  stats: ChallengeStats;
  challenges: Array<{ id: string; day: string; subject: string; preview: string; completed: boolean; isCorrect: boolean | null }>;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-muted-foreground" title="Time on this visit">
      <Timer className="h-3.5 w-3.5" /> {clock(seconds)}
    </span>
  );
}

export default function Challenge() {
  const { id } = useParams();
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const refresh = useEngagementStore((s) => s.refresh);
  const [data, setData] = useState<ChallengeData | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadHistory = useCallback(() => {
    api.get<History>('/challenge/history').then(setHistory).catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    setError(null);
    setData(null);
    setChoice(null);
    try {
      setData(await api.get<ChallengeData>(id ? `/challenge/${id}` : '/challenge/today'));
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the challenge.'));
    }
  }, [id]);

  useEffect(() => {
    void load();
    loadHistory();
  }, [load, loadHistory]);

  const submit = async (answer: string | null = choice) => {
    if (!data || !answer) return;
    setBusy(true);
    try {
      setData(await api.post<ChallengeData>(`/challenge/${data.id}/submit`, { answer }));
      loadHistory();
      void refresh();
      void fetchMe();
    } catch (err) {
      toast.error('Could not submit', getErrorMessage(err));
      void load();
    } finally {
      setBusy(false);
    }
  };

  // An option tapped in an email arrives as ?pick=B: answer with it once, then tidy the address.
  const [params, setParams] = useSearchParams();
  const picked = useRef<string | null>(null);
  useEffect(() => {
    const pick = params.get('pick');
    if (!pick || !data || data.id !== id || picked.current === data.id) return;
    picked.current = data.id;
    const rest = new URLSearchParams(params);
    rest.delete('pick');
    setParams(rest, { replace: true });
    if (data.result?.submitted) {
      toast.info('You already answered this challenge', 'Your first answer is the one that counts.');
    } else if (data.open && data.question.options?.some((o) => o.optionLabel === pick)) {
      setChoice(pick);
      void submit(pick);
    }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) {
    return (
      <Card>
        <ErrorState title="No challenge to show" message={error} onRetry={() => void load()} />
      </Card>
    );
  }
  if (!data) return <PageSkeleton />;

  const { question, result, stats } = data;
  const reveal = Boolean(result);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b1437] to-[#5b21b6] p-5 text-white sm:p-6">
        <p className="inline-flex items-center gap-2 rounded-full border border-white/30 px-3 py-1 text-2xs font-bold uppercase tracking-caps">
          <BrainCircuit className="h-3.5 w-3.5" /> Daily Brain Challenge
        </p>
        <h1 className="mt-3 font-display text-2xl font-extrabold">{formatDate(data.day)}</h1>
        <p className="mt-1 text-sm text-white/80">
          {question.subject?.subjectName} · {question.topic?.topicName} · {question.difficulty}
        </p>
        <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
          <span className="inline-flex items-center gap-1.5"><Flame className="h-4 w-4 text-amber-300" /> {stats.currentStreak}-day streak</span>
          <span>Best {stats.longestStreak}</span>
          <span>{stats.completed} completed</span>
          <span>{stats.accuracy}% accuracy</span>
        </div>
      </section>

      {result ? (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <Card className={cn(result.submitted && result.isCorrect && 'border-success/50', result.submitted && !result.isCorrect && 'border-warning/50')}>
            <CardBody className="flex items-start gap-3 p-4 sm:p-5">
              {result.submitted && result.isCorrect ? <CheckCircle2 className="h-7 w-7 shrink-0 text-success" /> : <BookOpen className="h-7 w-7 shrink-0 text-warning" />}
              <div>
                <h2 className="font-display text-card font-bold text-foreground">
                  {!result.submitted ? 'This challenge has closed.' : result.isCorrect ? 'Excellent! You got it right!' : 'Good attempt! Learn why the correct answer is right.'}
                </h2>
                <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                  <span>Correct answer: <strong className="text-foreground">{result.correctAnswers.join(', ')}</strong></span>
                  {result.userAnswer ? <span>Your answer: <strong className="text-foreground">{result.userAnswer}</strong></span> : null}
                  {result.submitted ? <span className="inline-flex items-center gap-1"><Zap className="h-3.5 w-3.5" />+{result.xpEarned} XP</span> : null}
                  {result.timeTakenSeconds ? <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{clock(result.timeTakenSeconds)}</span> : null}
                </p>
                {result.submitted ? <Badge tone="success" className="mt-2">Today’s participation recorded</Badge> : null}
              </div>
            </CardBody>
          </Card>
        </motion.div>
      ) : null}

      <Card>
        <CardBody className="p-4 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Badge tone="brand">{question.marks} {question.marks === 1 ? 'mark' : 'marks'}</Badge>
            {data.open ? <Elapsed /> : null}
          </div>
          <div className="text-base leading-7 text-foreground"><MathText text={question.questionText} /></div>
          <div className="mt-4 space-y-2.5" role="radiogroup" aria-label="Answer options">
            {question.options?.map((o) => {
              const correct = reveal && result!.correctAnswers.includes(o.optionLabel);
              const wrong = reveal && result!.userAnswer === o.optionLabel && !correct;
              const picked = !reveal && choice === o.optionLabel;
              return (
                <button
                  key={o.optionLabel}
                  type="button"
                  role="radio"
                  aria-checked={picked || result?.userAnswer === o.optionLabel}
                  disabled={!data.open || busy}
                  onClick={() => setChoice(o.optionLabel)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border border-border p-3 text-left transition-colors',
                    data.open && 'hover:border-primary/60',
                    picked && 'border-primary bg-primary/10',
                    correct && 'border-success bg-success/10',
                    wrong && 'border-destructive bg-destructive/10'
                  )}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-bold">{o.optionLabel}</span>
                  <span className="min-w-0 flex-1 text-sm leading-6 text-foreground">
                    <MathText text={o.optionText} />
                    {reveal && result!.whyOthersAreWrong[o.optionLabel] && !correct ? (
                      <span className="mt-1 block text-xs leading-5 text-muted-foreground"><MathText text={result!.whyOthersAreWrong[o.optionLabel]} /></span>
                    ) : null}
                  </span>
                  {correct ? <CheckCircle2 className="h-5 w-5 shrink-0 text-success" /> : null}
                  {wrong ? <XCircle className="h-5 w-5 shrink-0 text-destructive" /> : null}
                </button>
              );
            })}
          </div>
          {data.open ? (
            <>
              <Button className="mt-4 w-full" size="lg" disabled={!choice} loading={busy} onClick={() => void submit()}>Submit Answer</Button>
              <p className="mt-2 text-center text-2xs text-muted-foreground">One answer per day. The correct answer appears after you submit.</p>
            </>
          ) : null}
        </CardBody>
      </Card>

      {result?.explanation ? (
        <Card>
          <CardHeader title="Why this is right" icon={<BookOpen className="h-4 w-4" />} />
          <CardBody className="pt-3 text-sm leading-7 text-foreground">
            <MathText text={result.explanation} />
            {data.links ? (
              <Link to={data.links.solution} className="mt-3 block text-xs font-semibold text-brand hover:underline dark:text-primary">
                Open the full solution and video lessons
              </Link>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {data.related?.length ? (
        <Card>
          <CardHeader title="Keep going" description="Five related questions you have not tried" icon={<Layers className="h-4 w-4" />} />
          <CardBody className="divide-y divide-border pt-2">
            {data.related.map((r) => (
              <Link key={r.id} to={`/app/pyq?questionId=${r.id}`} className="group flex items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block text-sm text-foreground">{r.preview}</span>
                  <span className="mt-0.5 block text-2xs text-muted-foreground">{r.topicName} · GATE {r.year} · {r.difficulty}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            ))}
          </CardBody>
          {data.links ? (
            <div className="flex flex-wrap gap-2 px-5 pb-5">
              <Link to={data.links.topic}><Button size="sm">Practise this topic</Button></Link>
              <Link to={data.links.subject}><Button size="sm" variant="outline">Practise this subject</Button></Link>
              <Link to={data.links.mocks}><Button size="sm" variant="outline">Take a mock test</Button></Link>
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Recent challenges" />
        <CardBody className="divide-y divide-border pt-2">
          {history?.challenges.length ? (
            history.challenges.map((c) => (
              <Link key={c.id} to={`/app/challenge/${c.id}`} className={cn('flex items-center gap-3 py-2.5', c.id === data.id && 'opacity-60')}>
                <span className="w-24 shrink-0 text-xs font-semibold text-muted-foreground">{formatDate(c.day)}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{c.subject} · {c.preview}</span>
                {c.completed ? <Badge tone={c.isCorrect ? 'success' : 'warning'}>{c.isCorrect ? 'Correct' : 'Tried'}</Badge> : null}
              </Link>
            ))
          ) : (
            <EmptyState title="No earlier challenges" description="Come back tomorrow for the next one." />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
