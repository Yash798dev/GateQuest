import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSessionHeartbeat } from '../hooks/useSessionHeartbeat';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  FileText,
  Flag,
  Grid3x3,
  Loader2,
  Maximize,
  Monitor,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Timer,
  X,
  Zap
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import type { MockQuestion, MockSubmitResponse, MockTestDetail } from '../lib/types';
import { formatNumber } from '../lib/format';
import { toast } from '../store/toastStore';
import { useAuthStore } from '../store/authStore';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { ErrorState } from '../components/ui/Feedback';
import { ExamInstructions, EXAM_MAX_VIOLATIONS } from '../components/exam/ExamInstructions';
import { ExamQuestion } from '../components/exam/ExamQuestion';
import { QuestionPalette, countStatuses } from '../components/exam/QuestionPalette';
import { ScientificCalculator } from '../components/exam/ScientificCalculator';
import { useDesktopOnly } from '../hooks/useDesktopOnly';
import { useExamSecurity } from '../hooks/useExamSecurity';
import { useExamProctoring, requestExamFullscreen, exitExamFullscreen } from '../hooks/useExamProctoring';
import { isAnswerEmpty, type AnswerValue } from '../components/AnswerInput';
import { cn } from '../utils/cn';

function parseStoredAnswer(raw: string | null | undefined, type: string): AnswerValue {
  if (raw === null || raw === undefined || raw === '') return null;
  if (type === 'MSQ') return raw.split(',').map((s) => s.trim()).filter(Boolean);
  return raw;
}

function examClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';
type SubmitReason = 'manual' | 'time' | 'proctor';
type PendingAnswer = { answer: AnswerValue; marked: boolean };

export default function MockRunner() {
  useSessionHeartbeat();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const user = useAuthStore((s) => s.user);

  const [detail, setDetail] = useState<MockTestDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [timeLeft, setTimeLeft] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittingReason, setSubmittingReason] = useState<SubmitReason | null>(null);
  const [networkDown, setNetworkDown] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [entered, setEntered] = useState<boolean>(
    () => Boolean((location.state as { examStarted?: boolean } | null)?.examStarted)
  );

  const endsAtRef = useRef<number>(0);
  const pendingRef = useRef<Record<string, PendingAnswer>>({});
  const saveTimers = useRef<Record<string, number>>({});
  const submittingRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const questionEnteredAt = useRef<number>(Date.now());
  const timeSpent = useRef<Record<string, number>>({});

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<MockTestDetail>(`/mock-tests/${id}`);
      if (data.status === 'submitted') {
        navigate(`/app/mock-tests/${id}/result`, { replace: true });
        return;
      }
      setDetail(data);
      const initialAnswers: Record<string, AnswerValue> = {};
      const initialMarked: Record<string, boolean> = {};
      for (const question of data.questions) {
        initialAnswers[question.id] = parseStoredAnswer(question.userAnswer, question.type);
        initialMarked[question.id] = Boolean(question.isMarkedForReview);
        if (question.timeTakenSeconds) timeSpent.current[question.id] = question.timeTakenSeconds;
      }
      setAnswers(initialAnswers);
      setMarked(initialMarked);
      endsAtRef.current = new Date(data.endsAt).getTime();
      setTimeLeft(Math.max(0, Math.floor((endsAtRef.current - Date.now()) / 1000)));
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load this mock test.'));
    } finally {
      setLoading(false);
    }
  }, [id, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  const questions = useMemo(() => detail?.questions ?? [], [detail]);
  const current: MockQuestion | undefined = questions[index];
  const currentId = current?.id;
  const candidateName = user?.displayName ?? user?.fullName ?? 'Candidate';
  const sessionLabel = detail?.session
    ? `${detail.session.year} ${detail.session.paperCode} · Session ${detail.session.sessionNumber}`
    : undefined;

  const submitRef = useRef<(reason?: SubmitReason) => void>(() => undefined);
  const proctoringActive = entered && Boolean(detail) && detail?.status === 'in_progress' && !submitting;

  const {
    violation,
    acknowledge: acknowledgeViolation,
    pause: pauseProctoring,
    resume: resumeProctoring
  } = useExamProctoring({
    active: proctoringActive,
    maxViolations: EXAM_MAX_VIOLATIONS,
    onLimitReached: () => {
      submitRef.current('proctor');
    }
  });

  const isDesktop = useDesktopOnly();
  const { shielded } = useExamSecurity(proctoringActive);
  const watermark = useMemo(() => {
    const label = `${candidateName} · ${user?.email ?? ''}`.replace(/[<>&"']/g, '');
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='160'><text x='20' y='90' transform='rotate(-24 160 80)' font-size='14' font-family='sans-serif' fill='rgba(128,128,128,0.16)'>${label}</text></svg>`;
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
  }, [candidateName, user?.email]);

  const flushSave = useCallback(
    async (questionId: string) => {
      if (!id) return;
      const payload = pendingRef.current[questionId];
      if (!payload) return;
      setSaveState('saving');
      try {
        await api.put(`/mock-tests/${id}/answer`, {
          questionId,
          answer: payload.answer,
          isMarkedForReview: payload.marked,
          timeTakenSeconds: timeSpent.current[questionId] ?? 0
        });
        if (pendingRef.current[questionId] === payload) {
          delete pendingRef.current[questionId];
        }
        if (Object.keys(pendingRef.current).length === 0) {
          setSaveState('saved');
        }
        setLastSavedAt(new Date());
        setNetworkDown(false);
      } catch (err) {
        setSaveState('error');
        setNetworkDown(true);
        toast.error('Answer not saved', getErrorMessage(err, 'Check your connection — we will retry when you answer again.'));
      }
    },
    [id]
  );

  const queueSave = useCallback(
    (questionId: string, answer: AnswerValue, isMarked: boolean) => {
      pendingRef.current[questionId] = { answer, marked: isMarked };
      setSaveState('saving');
      if (saveTimers.current[questionId]) window.clearTimeout(saveTimers.current[questionId]);
      saveTimers.current[questionId] = window.setTimeout(() => {
        delete saveTimers.current[questionId];
        void flushSave(questionId);
      }, 450);
    },
    [flushSave]
  );

  const retrySaves = useCallback(() => {
    for (const [questionId, timer] of Object.entries(saveTimers.current)) {
      window.clearTimeout(timer);
      delete saveTimers.current[questionId];
    }
    const ids = Object.keys(pendingRef.current);
    if (ids.length === 0) {
      setSaveState('idle');
      setNetworkDown(false);
      return;
    }
    void (async () => {
      setSaveState('saving');
      for (const questionId of ids) {
        await flushSave(questionId);
      }
    })();
  }, [flushSave]);

  const submit = useCallback(
    async (reason: SubmitReason = 'manual') => {
      if (!id || submittingRef.current) return;
      submittingRef.current = true;
      pauseProctoring();
      setSubmitting(true);
      setSubmittingReason(reason);
      setSubmitOpen(false);
      setPaletteOpen(false);

      // Flush every unsaved change before finalising.
      for (const [questionId, timer] of Object.entries(saveTimers.current)) {
        window.clearTimeout(timer);
        delete saveTimers.current[questionId];
      }
      for (const questionId of Object.keys(pendingRef.current)) {
        const payload = pendingRef.current[questionId];
        if (!payload) continue;
        try {
          await api.put(`/mock-tests/${id}/answer`, {
            questionId,
            answer: payload.answer,
            isMarkedForReview: payload.marked,
            timeTakenSeconds: timeSpent.current[questionId] ?? 0
          });
          delete pendingRef.current[questionId];
        } catch {
          // Submission still proceeds; the server keeps the last stored answer.
        }
      }

      try {
        const result = await api.post<MockSubmitResponse>(`/mock-tests/${id}/submit`);
        if (result.xpEarned > 0) {
          toast.xp(
            `+${result.xpEarned} XP`,
            reason === 'time'
              ? 'Time expired — your paper was submitted automatically.'
              : reason === 'proctor'
                ? 'Proctoring limit reached — your paper was submitted automatically.'
                : 'Mock test submitted.'
          );
        }
        if (result.levelUp) {
          toast.success(`Level ${result.levelUp.to} · ${result.levelUp.name}`, 'Your mock performance unlocked a new level.');
        }
        if (result.questXpAwarded > 0) {
          toast.success(`Daily quest complete · +${result.questXpAwarded} XP`);
        }
        exitExamFullscreen();
        void fetchMe();
        navigate(`/app/mock-tests/${id}/result`, { replace: true, state: { justSubmitted: true } });
      } catch (err) {
        submittingRef.current = false;
        setSubmitting(false);
        setSubmittingReason(null);
        resumeProctoring();
        toast.error('Could not submit the mock test', getErrorMessage(err));
      }
    },
    [fetchMe, id, navigate, pauseProctoring, resumeProctoring]
  );

  useEffect(() => {
    submitRef.current = submit;
  }, [submit]);

  // Server-anchored countdown + auto-submit at zero.
  useEffect(() => {
    if (!detail) return;
    const tick = () => {
      const remaining = Math.max(0, Math.floor((endsAtRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        submitRef.current('time');
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [detail]);

  // Mark current question visited and track time spent per question.
  useEffect(() => {
    if (!currentId) return;
    setVisited((prev) => (prev[currentId] ? prev : { ...prev, [currentId]: true }));
    questionEnteredAt.current = Date.now();
    return () => {
      const seconds = Math.round((Date.now() - questionEnteredAt.current) / 1000);
      if (seconds > 0) {
        timeSpent.current[currentId] = (timeSpent.current[currentId] ?? 0) + seconds;
      }
    };
  }, [currentId]);

  const updateAnswer = (value: AnswerValue) => {
    if (!current) return;
    setAnswers((prev) => ({ ...prev, [current.id]: value }));
    queueSave(current.id, value, Boolean(marked[current.id]));
  };

  const goTo = (nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= questions.length) return;
    setIndex(nextIndex);
    setPaletteOpen(false);
    window.scrollTo({ top: 0 });
  };

  const clearResponse = () => {
    if (!current) return;
    setAnswers((prev) => ({ ...prev, [current.id]: null }));
    queueSave(current.id, null, Boolean(marked[current.id]));
  };

  const saveAndNext = () => {
    if (!current) return;
    if (index < questions.length - 1) goTo(index + 1);
  };

  const markForReviewAndNext = () => {
    if (!current) return;
    setMarked((prev) => ({ ...prev, [current.id]: true }));
    queueSave(current.id, answers[current.id] ?? null, true);
    if (index < questions.length - 1) goTo(index + 1);
  };

  const enterExam = () => {
    requestExamFullscreen();
    setEntered(true);
  };

  const returnToExam = () => {
    requestExamFullscreen();
    acknowledgeViolation();
  };

  const counts = useMemo(
    () => countStatuses(questions, answers, marked, visited, currentId),
    [questions, answers, marked, visited, currentId]
  );
  const answeredTotal = counts.answered + counts.answered_marked;
  const markedTotal = counts.marked + counts.answered_marked;
  const unattemptedTotal = questions.length - answeredTotal;
  const answeredCurrent = current ? !isAnswerEmpty(answers[current.id] ?? null) : false;

  if (!isDesktop) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="card max-w-md p-6 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/20 text-brand dark:text-primary">
            <Monitor className="h-6 w-6" />
          </span>
          <h1 className="mt-4 font-display text-lg font-bold text-foreground">Use a laptop or desktop</h1>
          <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">
            Mock exams can only be written on a laptop or desktop computer with a window at least 1024&nbsp;px wide.
            Phones and tablets are not supported. Your timer keeps running, so switch devices or widen this window to continue.
          </p>
          <Button className="mt-4" variant="outline" onClick={() => navigate('/app/mock-tests')}>Back to Mock Tests</Button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <p className="text-sm">Loading your paper…</p>
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="card w-full max-w-md">
          <ErrorState message={error ?? undefined} onRetry={() => void load()} />
          <div className="border-t border-border p-4 text-center">
            <Button variant="outline" onClick={() => navigate('/app/mock-tests')}>Back to mock tests</Button>
          </div>
        </div>
      </div>
    );
  }

  // Pre-exam gate for resumed papers: full-screen must be entered by a click.
  if (!entered) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="card w-full max-w-xl p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-brand dark:text-primary">
            <ShieldCheck className="h-3.5 w-3.5" /> Proctored exam · In progress
          </div>
          <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-foreground">{detail.testName}</h1>
          <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
            {sessionLabel ? `${sessionLabel} · ` : ''}
            Your timer is already running on the server and does not pause at this screen.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Questions', value: String(detail.totalQuestions) },
              { label: 'Total marks', value: formatNumber(detail.totalMarks) },
              { label: 'Duration', value: `${detail.durationMinutes} min` },
              { label: 'Time left', value: examClock(timeLeft) }
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-border bg-surface/60 px-3 py-2">
                <p className="text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">{item.label}</p>
                <p className="mt-0.5 font-mono text-[15px] font-bold text-foreground">{item.value}</p>
              </div>
            ))}
          </div>

          <ul className="mt-4 space-y-2 rounded-xl border border-border bg-surface/40 p-3.5 text-[12.5px] leading-5 text-muted-foreground">
            <li className="flex gap-2"><Maximize className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> The exam reopens in full-screen. Stay on this tab until you submit.</li>
            <li className="flex gap-2"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" /> Switching tabs or windows, exiting full-screen, copying text or taking screenshots counts as a violation. {EXAM_MAX_VIOLATIONS} violations submit the paper automatically.</li>
            <li className="flex gap-2"><Calculator className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> The on-screen Casio-style scientific calculator is available from the top bar.</li>
            <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> Your saved answers are loaded exactly as you left them. Changes autosave.</li>
          </ul>

          <div className="mt-5 flex flex-col gap-2">
            <Button size="lg" onClick={enterExam} leftIcon={<Maximize className="h-4 w-4" />} data-testid="resume-fullscreen">
              Enter full-screen &amp; resume exam
            </Button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('Leave the exam? Your timer keeps running and you can resume later from Mock Tests.')) {
                  navigate('/app/mock-tests');
                }
              }}
              className="text-center text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Back to Mock Tests (timer keeps running)
            </button>
          </div>
        </div>
      </div>
    );
  }

  const lowTime = timeLeft <= 300;
  const criticalTime = timeLeft <= 60;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <div className="pointer-events-none fixed inset-0 z-[55]" style={{ backgroundImage: watermark }} aria-hidden />
      {shielded ? (
        <div className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-2 bg-background text-center" role="alert">
          <ShieldAlert className="h-8 w-8 text-warning" />
          <p className="font-display text-base font-bold text-foreground">Exam content hidden</p>
          <p className="text-[13px] text-muted-foreground">Click back into this window to continue. Screenshots are not allowed.</p>
        </div>
      ) : null}
      {/* Exam top bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 sm:px-4">
          <div className="flex min-w-[8.5rem] flex-1 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary font-display text-[11px] font-extrabold tracking-tight text-primary-foreground">
              <Zap className="h-4 w-4" strokeWidth={2.5} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-bold text-foreground">{detail.testName}</p>
              <p className="truncate text-[10.5px] text-muted-foreground">
                Candidate: <span className="font-medium text-foreground">{candidateName}</span>
                <span className="hidden sm:inline"> · {detail.totalQuestions} questions · {formatNumber(detail.totalMarks)} marks</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {/* Autosave indicator */}
            <div className="hidden items-center md:flex" aria-live="polite">
              {networkDown || saveState === 'error' ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2 py-1 text-[10.5px] font-medium text-destructive">
                  <CloudOff className="h-3 w-3" /> Not saved
                </span>
              ) : saveState === 'saving' ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface/70 px-2 py-1 text-[10.5px] text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" /> Saving…
                </span>
              ) : saveState === 'saved' ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface/70 px-2 py-1 text-[10.5px] text-muted-foreground">
                  <Check className="h-3 w-3 text-primary" /> Saved
                  {lastSavedAt ? (
                    <span className="hidden lg:inline">
                      {' '}
                      {lastSavedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => {
                setCalculatorOpen(false);
                setInstructionsOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2.5 text-[12px] font-medium text-foreground transition-colors hover:border-primary/50"
              title="View exam instructions"
              data-testid="open-instructions"
            >
              <FileText className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Instructions</span>
            </button>

            <button
              type="button"
              onClick={() => setCalculatorOpen((v) => !v)}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                calculatorOpen
                  ? 'border-primary bg-primary/15 text-foreground'
                  : 'border-border bg-surface/60 text-foreground hover:border-primary/50'
              )}
              aria-pressed={calculatorOpen}
              title="Open scientific calculator"
              data-testid="calculator-toggle"
            >
              <Calculator className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Calculator</span>
            </button>

            <div
              className={cn(
                'flex h-9 items-center gap-2 rounded-lg border px-2.5',
                criticalTime
                  ? 'animate-pulse border-destructive/60 bg-destructive/10 text-destructive'
                  : lowTime
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-surface/60 text-foreground'
              )}
              aria-live="polite"
              title="Time remaining (server-enforced)"
            >
              <Timer className="h-3.5 w-3.5" />
              <div className="leading-none">
                <span className="block text-[8.5px] font-semibold uppercase tracking-wider text-muted-foreground">Time Left</span>
                <span className="block font-mono text-[14px] font-bold tabular-nums" data-testid="exam-timer">
                  {examClock(timeLeft)}
                </span>
              </div>
            </div>

            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setCalculatorOpen(false);
                setSubmitOpen(true);
              }}
              leftIcon={<Send className="h-3.5 w-3.5" />}
              data-testid="open-submit"
            >
              Submit Test
            </Button>
          </div>
        </div>
      </header>

      {/* Exam body */}
      <div className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-3 px-3 py-3 sm:px-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <main className="min-w-0">
          <div className="card overflow-hidden">
            <div className="p-4 sm:p-5">
              {current ? (
                <ExamQuestion
                  question={current}
                  index={index + 1}
                  value={answers[current.id] ?? null}
                  onChange={updateAnswer}
                />
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">This paper has no questions.</p>
              )}
            </div>

            {current ? (
              <div className="border-t border-border bg-surface/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => goTo(index - 1)}
                      disabled={index === 0}
                      leftIcon={<ChevronLeft className="h-4 w-4" />}
                      data-testid="prev-question"
                    >
                      Previous
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setCalculatorOpen(false);
                        setPaletteOpen(true);
                      }}
                      className="lg:hidden"
                      leftIcon={<Grid3x3 className="h-3.5 w-3.5" />}
                      data-testid="open-palette"
                    >
                      Palette ({answeredTotal}/{questions.length})
                    </Button>
                  </div>

                  <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={clearResponse}
                      disabled={!answeredCurrent}
                      data-testid="clear-response"
                    >
                      Clear Response
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={markForReviewAndNext}
                      leftIcon={<Flag className="h-3.5 w-3.5" />}
                      data-testid="mark-next"
                    >
                      Mark for Review &amp; Next
                    </Button>
                    <Button
                      size="sm"
                      onClick={saveAndNext}
                      disabled={index === questions.length - 1}
                      rightIcon={<ChevronRight className="h-4 w-4" />}
                      data-testid="save-next"
                    >
                      Save &amp; Next
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[10.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Proctored exam · full-screen · answers autosave
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3 w-3" /> Time is enforced by the server and keeps running if you close the tab.
            </span>
          </div>
        </main>

        {/* Palette sidebar — GATE-style legend + question map */}
        <aside className="hidden lg:block">
          <div className="sticky top-[68px] space-y-3">
            <QuestionPalette
              questions={questions}
              answers={answers}
              marked={marked}
              visited={visited}
              currentId={currentId}
              onSelect={goTo}
            />
            <p className="rounded-xl border border-border bg-surface/50 px-3 py-2 text-[10.5px] leading-5 text-muted-foreground">
              <span className="font-semibold text-foreground">Tip:</span> use{' '}
              <span className="font-semibold text-foreground">Mark for Review &amp; Next</span> for questions to revisit. Marked
              questions that have an answer are evaluated normally.
            </p>
          </div>
        </aside>
      </div>

      {/* Mobile / tablet palette */}
      <Modal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        title="Question Palette"
        description={`${answeredTotal} answered · ${markedTotal} marked · ${unattemptedTotal} unattempted`}
        size="lg"
      >
        <QuestionPalette
          questions={questions}
          answers={answers}
          marked={marked}
          visited={visited}
          currentId={currentId}
          onSelect={goTo}
        />
      </Modal>

      {/* In-exam instructions */}
      <ExamInstructions
        open={instructionsOpen}
        onClose={() => setInstructionsOpen(false)}
        mode="in-exam"
        testName={detail.testName}
        candidateName={candidateName}
        meta={{
          questions: detail.totalQuestions,
          durationMinutes: detail.durationMinutes,
          totalMarks: detail.totalMarks,
          sessionLabel
        }}
      />

      {/* Scientific calculator */}
      <ScientificCalculator open={calculatorOpen} onClose={() => setCalculatorOpen(false)} />

      {/* Submit confirmation */}
      <Modal
        open={submitOpen}
        onClose={() => {
          if (!submitting) setSubmitOpen(false);
        }}
        title="Submit your exam?"
        description="Once submitted, you cannot change your answers."
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setSubmitOpen(false)} disabled={submitting}>
              Keep working
            </Button>
            <Button
              variant="danger"
              loading={submitting}
              onClick={() => void submit('manual')}
              leftIcon={<Send className="h-4 w-4" />}
              data-testid="confirm-submit"
            >
              Submit paper
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-primary/30 bg-primary/10 p-2.5">
              <p className="font-display text-xl font-bold text-foreground">{answeredTotal}</p>
              <p className="text-[10px] font-medium text-muted-foreground">Answered</p>
            </div>
            <div className="rounded-xl border border-border bg-surface/60 p-2.5">
              <p className="font-display text-xl font-bold text-foreground">{markedTotal}</p>
              <p className="text-[10px] font-medium text-muted-foreground">Marked for review</p>
            </div>
            <div className="rounded-xl border border-border bg-surface/60 p-2.5">
              <p className="font-display text-xl font-bold text-muted-foreground">{unattemptedTotal}</p>
              <p className="text-[10px] font-medium text-muted-foreground">Unattempted</p>
            </div>
          </div>
          {unattemptedTotal > 0 ? (
            <div className="flex gap-2.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5 text-[12px] leading-5 text-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>
                {unattemptedTotal} question{unattemptedTotal === 1 ? '' : 's'} will be treated as unattempted (0 marks). Negative
                marking only applies to wrong answers, not to questions left blank.
              </span>
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-[12px] text-foreground">
              <CheckCircle2 className="h-4 w-4 text-primary" /> All questions answered. Ready to submit.
            </p>
          )}
          <p className="text-[11px] leading-5 text-muted-foreground">
            Your score is computed on the server with the official GATE marking scheme. Accuracy is reported on attempted
            questions only; no official rank or percentile is claimed. Submitting also exits full-screen mode.
          </p>
        </div>
      </Modal>

      {/* Proctoring warning — blocks the exam until acknowledged */}
      {violation ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="proctor-warning-title"
          data-testid="proctor-warning"
        >
          <div className="w-full max-w-lg rounded-2xl border-2 border-destructive/60 bg-card p-5 shadow-2xl sm:p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-destructive">
                <ShieldAlert className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-destructive">
                  Proctoring warning · Violation {violation.count} of {EXAM_MAX_VIOLATIONS}
                </p>
                <h2 id="proctor-warning-title" className="mt-1 font-display text-xl font-bold text-foreground">
                  {violation.title}
                </h2>
                <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{violation.detail}</p>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-[12px] leading-5 text-foreground">
              <strong>
                {violation.count} of {EXAM_MAX_VIOLATIONS} violations recorded.
              </strong>{' '}
              On violation {EXAM_MAX_VIOLATIONS}, your exam is submitted automatically. The timer keeps running while this
              warning is open.
            </div>

            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => {
                  acknowledgeViolation();
                  setSubmitOpen(true);
                }}
                className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                End exam &amp; submit instead
              </button>
              <Button onClick={returnToExam} leftIcon={<Maximize className="h-4 w-4" />} data-testid="proctor-return">
                Return to exam
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Submission overlay (manual, time-up or proctoring limit) */}
      {submitting ? (
        <div className="fixed inset-0 z-[110] flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center text-white backdrop-blur-sm">
          <Loader2 className="h-9 w-9 animate-spin text-primary" />
          <p className="font-display text-lg font-bold">
            {submittingReason === 'time'
              ? 'Time is up — submitting your paper'
              : submittingReason === 'proctor'
                ? 'Violation limit reached — submitting your paper'
                : 'Submitting your paper…'}
          </p>
          <p className="text-xs text-neutral-400">Please keep this window open. Your answers are being graded on the server.</p>
        </div>
      ) : null}

      {/* Critical time banner */}
      {criticalTime && !submitting ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-destructive/50 bg-destructive px-3.5 py-1.5 text-[11.5px] font-semibold text-destructive-foreground shadow-lg">
            <Clock className="h-3.5 w-3.5" /> Less than a minute left
            <button
              type="button"
              onClick={() => {
                setCalculatorOpen(false);
                setSubmitOpen(true);
              }}
              className="rounded-full bg-black/25 px-2 py-0.5 text-[10.5px] font-semibold hover:bg-black/35"
            >
              Submit now
            </button>
          </div>
        </div>
      ) : null}

      {/* Save failure toast (bottom-left, stays clear of the calculator) */}
      {saveState === 'error' && !submitting ? (
        <div className="fixed bottom-4 left-4 z-40 max-w-xs">
          <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-card px-3 py-2.5 shadow-lg">
            <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="text-[11px] leading-5 text-muted-foreground">
              <p className="font-semibold text-foreground">Answers are not saving</p>
              <p>Check your connection and retry. The next change also retries automatically.</p>
              <button
                type="button"
                onClick={retrySaves}
                className="mt-1 inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10.5px] font-semibold text-foreground hover:border-primary/60"
              >
                <RefreshCw className="h-3 w-3" /> Retry save
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setNetworkDown(false);
                setSaveState('idle');
              }}
              className="ml-1 text-muted-foreground hover:text-foreground"
              aria-label="Dismiss save error"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
