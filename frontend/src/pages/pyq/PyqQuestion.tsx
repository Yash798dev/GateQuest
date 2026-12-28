import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bookmark, BookmarkCheck, Eye, Flag, ListChecks, MessageCircleQuestion, RotateCcw, Send } from 'lucide-react';
import { api, buildQuery, getErrorMessage } from '../../lib/api';
import type {
  PracticeAnswerResponse,
  Question,
  QuestionDetailResponse,
  QuestionListResponse,
  QuestionUserState,
  StatelessAnswerResponse
} from '../../lib/types';
import { toast } from '../../store/toastStore';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../../components/ui/Button';
import { ErrorState, Skeleton } from '../../components/ui/Feedback';
import { Card } from '../../components/ui/Card';
import { ExamQuestion } from '../../components/exam/ExamQuestion';
import { SolutionPanel } from '../../components/QuestionRenderer';
import { SimilarQuestions } from '../../components/SimilarQuestions';
import { VideoLessons } from '../../components/VideoLessons';
import { isAnswerEmpty, normalizeAnswer, type AnswerValue } from '../../components/AnswerInput';
import { cn } from '../../utils/cn';
import { motion } from 'framer-motion';
import { pickQuote, RIGHT_QUOTES, WRONG_QUOTES } from './quotes';
import { countStatuses, negativeLabel, questionStatus, sortQuestions, STATUS_STYLE } from './shared';
import { EMPTY_STATE, type QuestionSet } from './questionSet';

type Reveal = {
  correctAnswers: string[];
  acceptedAnswers?: string[];
  mta?: boolean;
  verificationStatus?: string[] | string | null;
  verificationNote?: string | null;
  explanation?: string | null;
  whyOthersAreWrong?: Record<string, string>;
  optionExplanations?: Array<{ optionLabel: string; explanationText: string }>;
  locked?: { explanation: boolean; incorrectOptions: boolean };
  isCorrect?: boolean;
  marksObtained?: number;
  graded: boolean;
};

export function PyqQuestion({ questionId, set }: { questionId: string; set?: QuestionSet }) {
  const navigate = useNavigate();
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const [detail, setDetail] = useState<QuestionDetailResponse | null>(null);
  const [paperList, setList] = useState<Question[]>([]);
  const list = set ? set.items ?? [] : paperList;
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [answer, setAnswer] = useState<AnswerValue>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [busy, setBusy] = useState<null | 'check' | 'show' | 'bookmark' | 'mistake'>(null);
  // Time spent is still recorded for analytics; it is just not shown.
  const started = useRef(Date.now());

  const onSetPatch = set?.onPatch;
  const patchState = useCallback((id: string, patch: Partial<QuestionUserState>) => {
    onSetPatch?.(id, patch);
    setList((prev) => prev.map((q) => (q.id === id ? { ...q, userState: { ...(q.userState ?? EMPTY_STATE), ...patch } } : q)));
    setDetail((prev) => (prev && prev.id === id ? { ...prev, userState: { ...(prev.userState ?? EMPTY_STATE), ...patch } } : prev));
  }, [onSetPatch]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [questionId]);

  // Load question detail
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAnswer(null);
    setReveal(null);
    started.current = Date.now();
    api
      .get<QuestionDetailResponse>(`/questions/${questionId}`)
      .then((d) => !cancelled && setDetail(d))
      .catch((e) => !cancelled && setError(getErrorMessage(e, 'Could not load this question.')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [questionId]);

  // Load the rest of the paper for the palette (once per paper)
  const paperKey = detail
    ? `${detail.session?.paper?.exam?.year}|${detail.session?.paper?.paperCode}|${detail.session?.sessionNumber}`
    : '';
  useEffect(() => {
    if (!detail || set) return;
    const year = detail.session?.paper?.exam?.year;
    if (!year) return;
    let cancelled = false;
    api
      .get<QuestionListResponse>(
        `/questions${buildQuery({
          year,
          paper: detail.session?.paper?.paperCode,
          session: detail.session?.sessionNumber,
          limit: 100,
          offset: 0
        })}`
      )
      .then((d) => !cancelled && setList(sortQuestions(d.questions)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperKey]);

  const year = detail?.session?.paper?.exam?.year;
  const index = list.findIndex((q) => q.id === questionId);
  const prev = index > 0 ? list[index - 1] : null;
  const next = index >= 0 && index < list.length - 1 ? list[index + 1] : null;
  const counts = useMemo(() => countStatuses(list), [list]);
  const state = detail?.userState ?? EMPTY_STATE;
  const locked = Boolean(reveal);

  const hrefFor = (id: string) => (set ? set.hrefFor(id) : `/app/pyq?questionId=${id}`);
  const go = (q: Question | null) => q && navigate(hrefFor(q.id));
  // In a topic or mistake list question numbers repeat across years, so buttons are labelled by year too.
  const shortName = (item: Question) => (set ? `${item.session?.paper?.exam?.year ?? ''} · Q.${item.questionNumber}` : `Q.${item.questionNumber}`);

  const checkAnswer = async () => {
    if (!detail || busy) return;
    if (isAnswerEmpty(answer)) {
      toast.info('Pick an answer first', 'Select an option or type a value, then check.');
      return;
    }
    setBusy('check');
    try {
      const r = await api.post<PracticeAnswerResponse>('/practice/answer', {
        questionId: detail.id,
        answer,
        timeTakenSeconds: Math.max(1, Math.round((Date.now() - started.current) / 1000)),
        practiceMode: 'pyq'
      });
      setReveal({ ...r, correctAnswers: r.correctAnswers ?? [], graded: true });
      patchState(detail.id, {
        attempted: true,
        attempts: state.attempts + 1,
        correctAttempts: state.correctAttempts + (r.isCorrect ? 1 : 0),
        lastIsCorrect: Boolean(r.isCorrect),
        lastAttemptAt: new Date().toISOString(),
        lastSkipped: false,
        ...(r.isCorrect ? {} : { inMistakeBook: true, mistakeRevisedAt: null })
      });
      if (r.xpEarned && r.xpEarned > 0) toast.xp(`+${r.xpEarned} XP`, r.firstSolve ? 'First correct solve.' : undefined);
      void fetchMe();
    } catch (e) {
      toast.error('Could not check your answer', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const showAnswer = async () => {
    if (!detail || busy) return;
    setBusy('show');
    try {
      const r = await api.post<StatelessAnswerResponse>(`/questions/${detail.id}/answer`, { answer: null });
      setReveal({ ...r, isCorrect: undefined, marksObtained: undefined, graded: false });
    } catch (e) {
      toast.error('Could not load the answer', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const toggleBookmark = async () => {
    if (!detail || busy) return;
    setBusy('bookmark');
    const on = !state.bookmarked;
    try {
      if (on) await api.post('/bookmarks', { questionId: detail.id, collection: 'Saved' });
      else await api.del(`/bookmarks/${detail.id}`);
      patchState(detail.id, { bookmarked: on });
      toast.success(on ? 'Bookmarked' : 'Bookmark removed');
    } catch (e) {
      toast.error('Could not update bookmark', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const toggleMistake = async () => {
    if (!detail || busy) return;
    setBusy('mistake');
    const on = !state.inMistakeBook;
    try {
      if (on) await api.post('/mistakes', { questionId: detail.id });
      else await api.del(`/mistakes/${detail.id}`);
      patchState(detail.id, { inMistakeBook: on, mistakeRevisedAt: null });
      toast.success(on ? 'Added to mistake book' : 'Removed from mistake book', on ? 'Revise it from Notes & Bookmarks.' : undefined);
    } catch (e) {
      toast.error('Could not update mistake book', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const tryAgain = () => {
    setReveal(null);
    setAnswer(null);
    started.current = Date.now();
  };

  if (error) {
    return (
      <Card>
        <ErrorState message={error} onRetry={() => navigate(0)} />
      </Card>
    );
  }

  const q = detail;
  const total = list.length || undefined;
  const backHref = set
    ? set.backHref
    : year
    ? `/app/pyq?year=${year}&paper=${encodeURIComponent(q?.session?.paper?.paperCode ?? '')}&session=${q?.session?.sessionNumber ?? ''}`
    : '/app/pyq';

  return (
    <div className="space-y-4">
      <nav className="text-sm text-muted-foreground" aria-label="Breadcrumb">
        {(set ? set.crumbs : [{ label: 'Papers', to: '/app/pyq' }, { label: `GATE ${year ?? '…'}`, to: backHref }]).map((crumb) => (
          <span key={crumb.to}>
            <Link to={crumb.to} className="underline-offset-2 hover:text-foreground hover:underline">{crumb.label}</Link>
            <span className="mx-1.5">›</span>
          </span>
        ))}
        <span className="text-foreground">{set ? `GATE ${year ?? '…'} · ` : ''}Q.{q?.questionNumber ?? '…'}</span>
      </nav>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {/* Title row */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="font-display font-bold text-page">
                Q.{(set ? (index >= 0 ? index + 1 : undefined) : q?.questionNumber) ?? '…'}
                <span className="ml-2 text-xl font-semibold text-muted-foreground sm:text-2xl">
                  of {total ?? '…'} · {set ? set.title : `GATE ${year ?? ''}`}
                </span>
              </h1>
              {set ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  GATE {year ?? '…'} · question {q?.questionNumber ?? '…'} in the paper
                </p>
              ) : null}
            </div>
            {q ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip>{q.marks} mark{q.marks === 1 ? '' : 's'}</Chip>
                <Chip>{negativeLabel(q)}</Chip>
                {q.topic?.topicName ? <Chip>{q.topic.topicName}</Chip> : null}
                <Chip>{q.difficulty}</Chip>
                <Chip>{q.type}</Chip>
              </div>
            ) : null}
          </div>

          {/* Exam card */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
            {loading || !q ? (
              <div className="space-y-3">
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-5 w-1/2" />
                {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
              </div>
            ) : (
              <ExamQuestion
                practice
                hideHeader
                question={q}
                index={q.questionNumber}
                value={answer}
                onChange={setAnswer}
                readOnly={locked}
                correctAnswers={reveal?.correctAnswers}
                revealResult={locked}
              />
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Source: GATE {year}{q?.session?.paper?.exam?.departmentName ? `, ${q.session.paper.exam.departmentName}` : ''}. Solution and explanation from the official key dataset.
          </p>

          {/* Action buttons */}
          {q ? (
            <div className="flex flex-wrap items-center gap-2.5">
              {locked ? (
                <Button size="lg" variant="outline" onClick={tryAgain} leftIcon={<RotateCcw className="h-4 w-4" />}>Try again</Button>
              ) : (
                <Button size="lg" onClick={() => void checkAnswer()} loading={busy === 'check'} leftIcon={<Send className="h-4 w-4" />} data-testid="check-answer">
                  Check answer
                </Button>
              )}
              <Button size="lg" variant="outline" onClick={() => void showAnswer()} loading={busy === 'show'} disabled={locked} leftIcon={<Eye className="h-4 w-4" />} data-testid="show-answer">
                Show the answer
              </Button>
              <Button
                size="lg"
                variant={state.bookmarked ? 'subtle' : 'outline'}
                onClick={() => void toggleBookmark()}
                loading={busy === 'bookmark'}
                leftIcon={state.bookmarked ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                aria-pressed={state.bookmarked}
              >
                {state.bookmarked ? 'Bookmarked' : 'Bookmark'}
              </Button>
              <Button
                size="lg"
                variant={state.inMistakeBook ? 'subtle' : 'ghost'}
                onClick={() => void toggleMistake()}
                loading={busy === 'mistake'}
                leftIcon={<Flag className="h-4 w-4" />}
                aria-pressed={state.inMistakeBook}
              >
                {state.inMistakeBook ? 'In mistake book' : 'Add to mistake book'}
              </Button>
              <Link to={`/app/tutor?questionId=${q.id}`}>
                <Button size="lg" variant="ghost" leftIcon={<MessageCircleQuestion className="h-4 w-4" />}>Ask tutor</Button>
              </Link>
            </div>
          ) : null}

          {/* Solution */}
          {reveal ? (
            <div className="space-y-2">
              {reveal.graded ? (
                (() => {
                  const win = Boolean(reveal.mta || reveal.isCorrect);
                  const quote = pickQuote(win ? RIGHT_QUOTES : WRONG_QUOTES, `${questionId}${state.attempts}`);
                  return (
                    <motion.div
                      key={`${questionId}-${state.attempts}`}
                      initial={win ? { opacity: 0, scale: 0.92, y: 12 } : { opacity: 0, x: 0, y: 12 }}
                      animate={win ? { opacity: 1, scale: 1, y: 0 } : { opacity: 1, y: 0, x: [0, -8, 7, -5, 3, 0] }}
                      transition={win ? { type: 'spring', stiffness: 320, damping: 18 } : { duration: 0.55 }}
                      className={cn(
                        'relative overflow-hidden rounded-xl border px-4 py-3',
                        win ? 'border-success/40 bg-success/10' : 'border-destructive/40 bg-destructive/10'
                      )}
                    >
                      {win ? <Confetti /> : null}
                      <motion.p
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.25, duration: 0.5 }}
                        className={cn('text-base font-semibold italic', win ? 'text-success' : 'text-destructive')}
                      >
                        {win ? '✓ ' : '✗ '}“{quote.text}”
                      </motion.p>
                      {!win ? (
                        <motion.p
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ delay: 0.5 }}
                          className="mt-0.5 text-xs text-muted-foreground"
                        >
                          Added to your mistake book
                        </motion.p>
                      ) : null}
                    </motion.div>
                  );
                })()
              ) : (
                <p className="text-xs text-muted-foreground">Answer revealed · not counted in your progress.</p>
              )}
              <SolutionPanel
                questionId={questionId}
                correctAnswers={reveal.correctAnswers}
                acceptedAnswers={reveal.acceptedAnswers}
                mta={reveal.mta}
                verificationStatus={reveal.verificationStatus}
                verificationNote={reveal.verificationNote}
                explanation={reveal.explanation}
                whyOthersAreWrong={reveal.whyOthersAreWrong}
                optionExplanations={reveal.optionExplanations}
                locked={reveal.locked}
                userAnswer={reveal.graded ? normalizeAnswer(answer) : undefined}
                isCorrect={reveal.graded ? reveal.isCorrect : undefined}
                marksObtained={reveal.graded ? reveal.marksObtained : undefined}
              />
            </div>
          ) : null}

          {reveal && q && q.id === questionId ? <VideoLessons key={`video-${q.id}`} questionId={q.id} /> : null}

          {reveal && q && q.id === questionId ? <SimilarQuestions key={q.id} question={q} /> : null}

          {/* Prev / Next */}
          <div className="flex items-center justify-between border-t border-border pt-4">
            <Button variant="outline" disabled={!prev} onClick={() => go(prev)} leftIcon={<ArrowLeft className="h-4 w-4" />}>
              {prev ? shortName(prev) : 'Previous'}
            </Button>
            <Link to={backHref} className="text-sm font-medium text-muted-foreground hover:text-foreground">
              <ListChecks className="mr-1.5 inline h-4 w-4" /> All questions
            </Link>
            <Button variant="outline" disabled={!next} onClick={() => go(next)} rightIcon={<ArrowRight className="h-4 w-4" />}>
              {next ? shortName(next) : 'Next'}
            </Button>
          </div>
        </div>

        {/* Palette */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-display font-bold text-card">{set ? set.title : `GATE ${year ?? ''}`}</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              {counts.right + counts.wrong} of {list.length || '…'} tried · {counts.right} right
            </p>
            <div className="grid max-h-[50vh] grid-cols-6 gap-2 overflow-y-auto p-1">
              {list.map((item, position) => (
                <button
                  key={item.id}
                  onClick={() => go(item)}
                  aria-label={`Go to question ${set ? shortName(item) : item.questionNumber}`}
                  title={set ? shortName(item) : undefined}
                  aria-current={item.id === questionId ? 'true' : undefined}
                  className={cn(
                    'flex h-10 items-center justify-center rounded-lg border text-sm font-bold tabular-nums transition-all',
                    STATUS_STYLE[questionStatus(item)],
                    item.id === questionId && 'ring-2 ring-primary ring-offset-2 ring-offset-card'
                  )}
                >
                  {set ? position + 1 : item.questionNumber}
                </button>
              ))}
              {list.length === 0 ? Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />) : null}
            </div>
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <li className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-success" /> Right</li>
              <li className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-destructive" /> Wrong</li>
              <li className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-secondary ring-1 ring-border" /> Not tried</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

const CONFETTI = ['#22c55e', '#4ade80', '#facc15', '#ffffff', '#86efac'];

/** Small burst of particles rising from the banner on a correct answer. */
function Confetti() {
  const pieces = Array.from({ length: 22 }, (_, i) => i);
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {pieces.map((i) => {
        const angle = (i / pieces.length) * Math.PI * 2;
        const dist = 60 + (i % 5) * 18;
        return (
          <motion.span
            key={i}
            className="absolute left-6 top-1/2 h-2 w-1.5 rounded-sm"
            style={{ backgroundColor: CONFETTI[i % CONFETTI.length] }}
            initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 1 }}
            animate={{ x: Math.cos(angle) * dist * 2.2, y: Math.sin(angle) * dist - 20, opacity: 0, rotate: 360 + i * 20, scale: 0.6 }}
            transition={{ duration: 0.9 + (i % 4) * 0.12, ease: 'easeOut' }}
          />
        );
      })}
    </div>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-border bg-secondary/70 px-3 py-1 text-xs font-semibold text-foreground">{children}</span>
  );
}

