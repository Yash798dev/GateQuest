import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Clock,
  Flag,
  Layers,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Timer,
  Trophy,
  XCircle
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { MockResultResponse } from '../lib/types';
import { formatDateTime, formatDuration, formatMarks, formatNumber, formatPercent, relativeTime } from '../lib/format';
import { PageHeader } from '../components/ui/PageHeader';
import { StatCard } from '../components/ui/StatCard';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Tabs } from '../components/ui/Tabs';
import { ErrorState, EmptyState, PageSkeleton } from '../components/ui/Feedback';
import { ProgressBar, Ring } from '../components/ui/Progress';
import { QuestionRenderer, SolutionPanel } from '../components/QuestionRenderer';
import { VideoLessons } from '../components/VideoLessons';
import { ConfettiBurst } from '../components/Celebrations';
import { cn } from '../utils/cn';

type ReviewTab = 'all' | 'correct' | 'incorrect' | 'unattempted' | 'marked';

export default function MockResult() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const justSubmitted = Boolean((location.state as { justSubmitted?: boolean } | null)?.justSubmitted);

  const [result, setResult] = useState<MockResultResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ReviewTab>('all');
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<MockResultResponse>(`/mock-tests/${id}/result`);
      setResult(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load this mock result.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    if (!result) return [];
    switch (tab) {
      case 'correct':
        return result.questions.filter((q) => q.status === 'correct');
      case 'incorrect':
        return result.questions.filter((q) => q.status === 'incorrect');
      case 'unattempted':
        return result.questions.filter((q) => q.status === 'unattempted');
      case 'marked':
        return result.questions.filter((q) => q.isMarkedForReview);
      default:
        return result.questions;
    }
  }, [result, tab]);

  if (loading) return <PageSkeleton />;

  if (error || !result) {
    return (
      <Card>
        <ErrorState message={error ?? undefined} onRetry={() => void load()} />
      </Card>
    );
  }

  const accuracyTone = result.accuracy >= 70 ? 'success' : result.accuracy >= 45 ? 'warning' : 'danger';
  const bestSubject = [...result.subjectBreakdown].sort((a, b) => b.marks - a.marks)[0];
  const weakestSubject = [...result.subjectBreakdown].sort((a, b) => a.marks - b.marks)[0];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><Trophy className="h-3.5 w-3.5" /> Mock result</>}
        title={result.testName}
        description={
          result.session
            ? `${result.session.year} · ${result.session.paperCode} · Session ${result.session.sessionNumber} · submitted ${relativeTime(result.submittedAt)}`
            : `Custom mock test · submitted ${relativeTime(result.submittedAt)}`
        }
        actions={
          <>
            <Link to="/app/mock-tests">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>All mocks</Button>
            </Link>
            <Link to="/app/mock-tests">
              <Button size="sm" leftIcon={<Play className="h-4 w-4" />}>Take another</Button>
            </Link>
          </>
        }
      />

      {justSubmitted ? (
        <div className="relative overflow-hidden rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/12 via-card to-card p-4">
          <ConfettiBurst />
          <div className="relative flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-brand dark:text-primary">
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">Paper submitted successfully</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Your answers were graded on the server with the official marking scheme. XP and any level-up were already
                credited to your profile.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Score hero */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="relative p-5">
            <div className="absolute right-0 top-0 h-40 w-40 rounded-full bg-primary/10 blur-3xl" aria-hidden />
            <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
              <Ring value={result.scorePercent} max={100} size={124} stroke={10} tone={result.scorePercent >= 60 ? 'success' : result.scorePercent >= 35 ? 'warning' : 'danger'}>
                <span className="font-display text-2xl font-extrabold text-foreground">{formatMarks(result.marksObtained)}</span>
                <span className="text-2xs font-semibold text-muted-foreground">of {formatNumber(result.totalMarks)}</span>
              </Ring>
              <div className="min-w-0 flex-1">
                <p className="text-2xs font-bold uppercase tracking-caps text-brand dark:text-primary">Final score</p>
                <h2 className="mt-0.5 font-display text-3xl font-extrabold tracking-tight text-foreground">
                  {formatPercent(result.scorePercent, 1)}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  {result.isOfficial ? 'Official previous-year paper' : 'Custom mock paper'} · {formatDuration(result.timeTakenSeconds)} taken
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-success/25 bg-success/8 px-1.5 py-1.5 sm:px-2.5">
                    <p className="font-display text-base font-bold text-success">{result.correctCount}</p>
                    <p className="text-2xs text-muted-foreground">Correct</p>
                  </div>
                  <div className="rounded-lg border border-destructive/25 bg-destructive/8 px-1.5 py-1.5 sm:px-2.5">
                    <p className="font-display text-base font-bold text-destructive">{result.incorrectCount}</p>
                    <p className="text-2xs text-muted-foreground">Incorrect</p>
                  </div>
                  <div className="rounded-lg border border-border bg-surface/60 px-1.5 py-1.5 sm:px-2.5">
                    <p className="font-display text-base font-bold text-muted-foreground">{result.unattemptedCount}</p>
                    <p className="text-2xs text-muted-foreground">Unattempted</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="border-t border-border bg-surface/40 px-5 py-3">
            <p className="text-2xs leading-5 text-muted-foreground">{result.note}</p>
          </div>
        </Card>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Accuracy" value={formatPercent(result.accuracy, 1)} hint={`${result.attemptedCount} attempted`} icon={<Target className="h-5 w-5" />} tone={accuracyTone} />
            <StatCard label="Time taken" value={formatDuration(result.timeTakenSeconds)} hint={`of ${result.durationMinutes} min`} icon={<Clock className="h-5 w-5" />} tone="info" />
          </div>
          <Card>
            <CardBody className="space-y-2 pt-5">
              <p className="text-2xs font-bold uppercase tracking-wider text-muted-foreground">Marks at a glance</p>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Attempted</span>
                <span className="font-semibold text-foreground">{result.attemptedCount} / {result.totalQuestions}</span>
              </div>
              <ProgressBar value={result.totalQuestions > 0 ? (result.attemptedCount / result.totalQuestions) * 100 : 0} barClassName="h-1.5" />
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Score</span>
                <span className="font-semibold text-foreground">{formatMarks(result.marksObtained)} / {formatNumber(result.totalMarks)}</span>
              </div>
              <ProgressBar value={result.scorePercent} tone={accuracyTone} barClassName="h-1.5" />
              <div className="flex items-center justify-between pt-1 text-2xs text-muted-foreground">
                <span>Submitted {formatDateTime(result.submittedAt)}</span>
                <span>{result.durationMinutes} min paper</span>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* Subject breakdown + history */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Subject breakdown" description="Marks and status by subject in this paper" icon={<Layers className="h-4 w-4" />} />
          <CardBody className="pt-3">
            {result.subjectBreakdown.length === 0 ? (
              <EmptyState title="No subject data" description="This paper has no classified subjects." />
            ) : (
              <div className="space-y-2.5">
                {result.subjectBreakdown.map((row) => {
                  const attempted = row.correct + row.incorrect;
                  const rowAccuracy = attempted > 0 ? (row.correct / attempted) * 100 : 0;
                  return (
                    <div key={row.subject} className="rounded-xl border border-border bg-surface/40 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0 truncate text-xs font-semibold text-foreground">{row.subject}</p>
                        <div className="flex items-center gap-1.5">
                          <Badge tone="success">{row.correct} correct</Badge>
                          {row.incorrect > 0 ? <Badge tone="danger">{row.incorrect} wrong</Badge> : null}
                          {row.unattempted > 0 ? <Badge tone="neutral">{row.unattempted} blank</Badge> : null}
                          <span className="text-2xs font-semibold tabular-nums text-foreground">{formatMarks(row.marks)} marks</span>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <ProgressBar value={rowAccuracy} tone={rowAccuracy >= 70 ? 'success' : rowAccuracy >= 45 ? 'warning' : 'danger'} className="flex-1" barClassName="h-1.5" />
                        <span className="w-10 shrink-0 text-right text-2xs tabular-nums text-muted-foreground">{formatPercent(rowAccuracy, 0)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {result.subjectBreakdown.length > 1 ? (
              <div className="mt-3 flex flex-wrap gap-3 border-t border-border pt-3 text-2xs text-muted-foreground">
                {bestSubject ? (
                  <span className="inline-flex items-center gap-1 text-success">
                    <CheckCircle2 className="h-3 w-3" /> Strongest: {bestSubject.subject} ({formatMarks(bestSubject.marks)} marks)
                  </span>
                ) : null}
                {weakestSubject && weakestSubject.subject !== bestSubject?.subject ? (
                  <span className="inline-flex items-center gap-1 text-warning">
                    <Flag className="h-3 w-3" /> Needs work: {weakestSubject.subject} ({formatMarks(weakestSubject.marks)} marks)
                  </span>
                ) : null}
              </div>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Previous mocks" description="Your other submitted papers" icon={<Timer className="h-4 w-4" />} />
          <CardBody className="pt-2">
            {result.history.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">This is your first submitted mock.</p>
            ) : (
              <ul className="divide-y divide-border">
                {result.history.map((item) => (
                  <li key={item.id}>
                    <Link to={`/app/mock-tests/${item.id}/result`} className="flex items-center gap-2 py-2.5 transition-colors hover:bg-surface/50">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-foreground">{item.testName}</p>
                        <p className="text-2xs text-muted-foreground">{relativeTime(item.submittedAt)}</p>
                      </div>
                      <span className="shrink-0 text-2xs font-semibold tabular-nums text-foreground">
                        {formatMarks(item.marksObtained)}/{formatNumber(item.totalMarks)}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link to="/app/analytics" className="mt-3 inline-flex items-center gap-1 text-2xs font-medium text-brand hover:underline dark:text-primary">
              See full analytics <BarChart3 className="h-3 w-3" />
            </Link>
          </CardBody>
        </Card>
      </div>

      {/* Review */}
      <Card>
        <CardHeader
          title="Question review"
          description="Open any question to see the official key and explanation"
          icon={<Layers className="h-4 w-4" />}
        />
        <CardBody className="pt-3">
          <Tabs
            size="sm"
            className="mb-3"
            value={tab}
            onChange={(value) => setTab(value as ReviewTab)}
            tabs={[
              { value: 'all', label: 'All', count: result.questions.length },
              { value: 'correct', label: 'Correct', count: result.correctCount },
              { value: 'incorrect', label: 'Wrong', count: result.incorrectCount },
              { value: 'unattempted', label: 'Blank', count: result.unattemptedCount },
              { value: 'marked', label: 'Marked', count: result.questions.filter((q) => q.isMarkedForReview).length }
            ]}
          />
          {filtered.length === 0 ? (
            <EmptyState title="Nothing in this view" description="Switch to another tab to review more questions." />
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((row) => {
                const isOpen = expanded === row.questionId;
                return (
                  <li key={row.questionId}>
                    <button
                      onClick={() => setExpanded(isOpen ? null : row.questionId)}
                      className="flex w-full items-start gap-3 py-3 text-left transition-colors hover:bg-surface/40"
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                          row.status === 'correct'
                            ? 'bg-success/12 text-success'
                            : row.status === 'incorrect'
                              ? 'bg-destructive/12 text-destructive'
                              : 'bg-secondary text-muted-foreground'
                        )}
                      >
                        {row.status === 'correct' ? <CheckCircle2 className="h-3.5 w-3.5" /> : row.status === 'incorrect' ? <XCircle className="h-3.5 w-3.5" /> : <Flag className="h-3.5 w-3.5" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs leading-5 text-foreground">
                          <span className="font-semibold">Q{row.question.questionNumber}.</span>{' '}
                          {row.question.questionText.replace(/\s+/g, ' ').slice(0, 180)}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-2xs text-muted-foreground">
                          <span>{row.question.subject?.subjectName ?? 'Unclassified'}</span>
                          <span>· {row.question.type}</span>
                          <span>· {row.question.marks} mark{row.question.marks === 1 ? '' : 's'}</span>
                          {row.isMarkedForReview ? <span className="text-warning">· marked for review</span> : null}
                          {row.timeTakenSeconds ? <span>· {formatDuration(row.timeTakenSeconds)}</span> : null}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={cn(
                            'text-2xs font-semibold tabular-nums',
                            row.marksObtained > 0 ? 'text-success' : row.marksObtained < 0 ? 'text-destructive' : 'text-muted-foreground'
                          )}
                        >
                          {row.marksObtained > 0 ? '+' : ''}{formatMarks(row.marksObtained)}
                        </span>
                        <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', isOpen && 'rotate-180')} />
                      </div>
                    </button>

                    {isOpen ? (
                      <div className="space-y-3 pb-4 pl-10 pr-1">
                        <div className="rounded-xl border border-border bg-card p-3.5">
                          <QuestionRenderer question={row.question} readOnly showBookmark={false} />
                        </div>
                        <SolutionPanel
                          questionId={row.questionId}
                          correctAnswers={row.solution.correctAnswers}
                          acceptedAnswers={row.solution.acceptedAnswers}
                          mta={row.solution.mta}
                          verificationStatus={row.solution.verificationStatus}
                          verificationNote={row.solution.verificationNote}
                          explanation={row.solution.explanation}
                          whyOthersAreWrong={row.solution.whyOthersAreWrong}
                          optionExplanations={row.solution.optionExplanations}
                          locked={row.solution.locked}
                          userAnswer={row.userAnswer}
                          isCorrect={row.isCorrect}
                          marksObtained={row.marksObtained}
                        />
                        <VideoLessons key={row.questionId} questionId={row.questionId} />
                        <div className="flex flex-wrap gap-2">
                          <Link to={`/app/tutor?questionId=${row.questionId}`}>
                            <Button variant="outline" size="sm" leftIcon={<Sparkles className="h-3.5 w-3.5" />}>Ask the tutor</Button>
                          </Link>
                          <Link to={`/app/pyq?questionId=${row.questionId}`}>
                            <Button variant="ghost" size="sm">Open in PYQ Explorer</Button>
                          </Link>
                          <Link to={`/app/practice?mode=topic&topic=${encodeURIComponent(row.question.topic?.topicCode ?? '')}`}>
                            <Button variant="ghost" size="sm" leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>Practise this topic</Button>
                          </Link>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      <div className="flex flex-wrap items-center justify-center gap-2 pb-2">
        <Button variant="outline" onClick={() => navigate('/app/mock-tests')} leftIcon={<ArrowLeft className="h-4 w-4" />}>
          Back to mock tests
        </Button>
        <Link to="/app/analytics">
          <Button variant="ghost" leftIcon={<BarChart3 className="h-4 w-4" />}>Open analytics</Button>
        </Link>
      </div>
    </div>
  );
}
