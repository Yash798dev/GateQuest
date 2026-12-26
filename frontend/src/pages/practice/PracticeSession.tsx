import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Home,
  Lightbulb,
  MessageCircleQuestion,
  RotateCcw,
  SkipForward,
  StickyNote,
  Target,
  Trophy,
  XCircle,
  Zap
} from 'lucide-react';
import { api, getErrorMessage } from '../../lib/api';
import type { PracticeAnswerResponse, Question, UnlockedAchievement } from '../../lib/types';
import { formatClock, formatNumber, formatPercent, modeLabel } from '../../lib/format';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { Field, Input, Textarea } from '../../components/ui/Input';
import { ProgressBar } from '../../components/ui/Progress';
import { SolutionPanel } from '../../components/QuestionRenderer';
import { ExamQuestion } from '../../components/exam/ExamQuestion';
import { BookmarkButton } from '../../components/BookmarkButton';
import { AchievementModal, LevelUpModal } from '../../components/Celebrations';
import { EmptyState } from '../../components/ui/Feedback';
import { isAnswerEmpty, normalizeAnswer, type AnswerValue } from '../../components/AnswerInput';
import { cn } from '../../utils/cn';

type ResultMap = Record<string, PracticeAnswerResponse | { skipped: true; questionId: string }>;

function isSkipped(result: PracticeAnswerResponse | { skipped: true } | undefined): boolean {
  return Boolean(result && 'skipped' in result && result.skipped);
}

function PracticePalette({
  questions,
  results,
  currentId,
  onSelect
}: {
  questions: Question[];
  results: ResultMap;
  currentId: string;
  onSelect: (index: number) => void;
}) {
  const status = (q: Question): 'right' | 'wrong' | 'skipped' | 'new' => {
    const r = results[q.id];
    if (!r) return 'new';
    if (isSkipped(r)) return 'skipped';
    return (r as PracticeAnswerResponse).isCorrect ? 'right' : 'wrong';
  };
  const counts = { right: 0, wrong: 0, skipped: 0, new: 0 };
  questions.forEach((q) => {
    counts[status(q)] += 1;
  });
  const STYLE = {
    right: 'border-success/60 bg-success/15 text-success',
    wrong: 'border-destructive/60 bg-destructive/15 text-destructive',
    skipped: 'border-warning/50 bg-warning/15 text-warning',
    new: 'border-border bg-secondary text-muted-foreground'
  } as const;
  const LEGEND: Array<[keyof typeof STYLE, string]> = [
    ['right', 'Right'],
    ['wrong', 'Wrong'],
    ['skipped', 'Skipped'],
    ['new', 'Not tried']
  ];
  return (
    <div className="card p-4">
      <p className="text-[13px] font-bold text-foreground">Question palette</p>
      <p className="mb-3 text-[11.5px] text-muted-foreground">
        {questions.length - counts.new} of {questions.length} tried · {counts.right} right
      </p>
      <div className="grid max-h-[50vh] grid-cols-6 gap-1.5 overflow-y-auto pr-1">
        {questions.map((q, i) => (
          <button
            key={q.id}
            type="button"
            onClick={() => onSelect(i)}
            aria-label={`Go to question ${i + 1}`}
            aria-current={q.id === currentId ? 'true' : undefined}
            className={cn(
              'flex h-9 items-center justify-center rounded-lg border text-[12px] font-bold tabular-nums transition-all hover:brightness-110',
              STYLE[status(q)],
              q.id === currentId && 'ring-2 ring-primary ring-offset-2 ring-offset-card'
            )}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {LEGEND.map(([key, label]) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className={cn('h-2.5 w-2.5 rounded-sm border', STYLE[key])} /> {label} {counts[key]}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PracticeSession({
  questions,
  sessionId,
  mode,
  onExit,
  onRestart
}: {
  questions: Question[];
  sessionId: string;
  mode: string;
  onExit: () => void;
  onRestart: () => void;
}) {
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [results, setResults] = useState<ResultMap>({});
  const [submitting, setSubmitting] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [finished, setFinished] = useState(false);
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [levelUp, setLevelUp] = useState<PracticeAnswerResponse['levelUp']>(null);
  const [unlocked, setUnlocked] = useState<UnlockedAchievement | null>(null);
  const [xpTotal, setXpTotal] = useState(0);
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [questionSeconds, setQuestionSeconds] = useState(0);

  const questionStart = useRef<number>(Date.now());
  const sessionStart = useRef<number>(Date.now());

  const question = questions[index];
  const currentAnswer = question ? answers[question.id] ?? null : null;
  const currentResult = question ? results[question.id] : undefined;
  const answered = Boolean(currentResult);
  const reviewing = reviewIndex !== null;
  const reviewQuestion = reviewing ? questions[reviewIndex] : null;
  const reviewResult = reviewQuestion ? results[reviewQuestion.id] : undefined;

  useEffect(() => {
    questionStart.current = Date.now();
    setQuestionSeconds(0);
  }, [index]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSessionSeconds(Math.floor((Date.now() - sessionStart.current) / 1000));
      setQuestionSeconds(Math.floor((Date.now() - questionStart.current) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const completedCount = useMemo(() => Object.keys(results).length, [results]);

  const submit = useCallback(async () => {
    if (!question || submitting || answered) return;
    if (isAnswerEmpty(currentAnswer)) {
      toast.info('Pick an answer first', 'Select an option or type a numeric value, then submit.');
      return;
    }
    setSubmitting(true);
    const seconds = Math.max(1, Math.round((Date.now() - questionStart.current) / 1000));
    try {
      const result = await api.post<PracticeAnswerResponse>('/practice/answer', {
        questionId: question.id,
        answer: currentAnswer,
        timeTakenSeconds: seconds,
        practiceMode: mode,
        sessionId
      });
      setResults((prev) => ({ ...prev, [question.id]: result }));
      if (result.xpEarned && result.xpEarned > 0) {
        setXpTotal((prev) => prev + (result.xpEarned ?? 0));
        toast.xp(`+${result.xpEarned} XP`, result.firstSolve ? 'First correct solve — full XP awarded.' : undefined);
      }
      if (result.levelUp) setLevelUp(result.levelUp);
      if (result.newlyUnlocked && result.newlyUnlocked.length > 0) {
        setUnlocked((prev) => prev ?? result.newlyUnlocked![0]);
        result.newlyUnlocked.slice(1).forEach((achievement) => {
          toast.achievement(achievement.name, achievement.description);
        });
      }
      if (result.dailyXpAwarded && result.dailyXpAwarded > 0) {
        toast.success(`Daily quest complete · +${result.dailyXpAwarded} XP`, 'Keep going to finish the rest.');
      }
      void fetchMe();
    } catch (error) {
      toast.error('Could not grade your answer', getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }, [answered, currentAnswer, fetchMe, mode, question, sessionId, submitting]);

  const skip = async () => {
    if (!question || skipping || answered) return;
    setSkipping(true);
    try {
      await api.post('/practice/answer', {
        questionId: question.id,
        skip: true,
        practiceMode: mode,
        sessionId
      });
      setResults((prev) => ({ ...prev, [question.id]: { skipped: true, questionId: question.id } }));
      if (index + 1 < questions.length) {
        setIndex(index + 1);
      } else {
        setFinished(true);
      }
    } catch (error) {
      toast.error('Could not skip this question', getErrorMessage(error));
    } finally {
      setSkipping(false);
    }
  };

  const next = useCallback(() => {
    if (index + 1 < questions.length) {
      setIndex(index + 1);
    } else {
      setFinished(true);
    }
  }, [index, questions.length]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (finished || reviewing) return;
      if (!question) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        if (answered) next();
        else void submit();
        return;
      }
      if (question.type === 'MCQ' && /^[1-4]$/.test(event.key)) {
        const option = question.options?.[Number(event.key) - 1];
        if (option) setAnswers((prev) => ({ ...prev, [question.id]: option.optionLabel }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answered, finished, next, question, reviewing, submit]);

  const openNote = () => {
    if (!question) return;
    setNoteTitle(`Q${question.questionNumber} · ${question.subject?.subjectName ?? 'Practice note'}`);
    setNoteContent('');
    setNoteOpen(true);
  };

  const saveNote = async () => {
    if (!question) return;
    if (!noteTitle.trim()) {
      toast.info('Give the note a title');
      return;
    }
    setNoteSaving(true);
    try {
      await api.post('/notes', {
        title: noteTitle.trim(),
        content: noteContent.trim(),
        questionId: question.id,
        subjectCode: question.subject?.subjectCode
      });
      toast.success('Note saved', 'Find it under Notes & Bookmarks.');
      setNoteOpen(false);
    } catch (error) {
      toast.error('Could not save the note', getErrorMessage(error));
    } finally {
      setNoteSaving(false);
    }
  };

  /* ---------- Summary ---------- */
  if (finished) {
    const entries = questions.map((q) => ({ question: q, result: results[q.id] }));
    const answeredEntries = entries.filter((e) => e.result && !isSkipped(e.result));
    const correct = answeredEntries.filter((e) => (e.result as PracticeAnswerResponse).isCorrect).length;
    const skippedCount = entries.filter((e) => isSkipped(e.result)).length;
    const accuracy = answeredEntries.length > 0 ? (correct / answeredEntries.length) * 100 : 0;

    return (
      <div className="mx-auto w-full max-w-4xl space-y-5">
        <div className="card overflow-hidden">
          <div className="relative border-b border-border bg-gradient-to-br from-primary/12 via-card to-card p-6">
            <div className="absolute right-4 top-4 opacity-10">
              <Trophy className="h-24 w-24" />
            </div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand dark:text-primary">Session complete</p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight">
              {accuracy >= 80 ? 'Sharp session.' : accuracy >= 50 ? 'Solid work — keep refining.' : 'Good reps. Review and retry.'}
            </h1>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {modeLabel(mode)} · {questions.length} questions · {formatClock(sessionSeconds)} total time
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: 'Correct', value: correct, tone: 'text-success' },
                { label: 'Incorrect', value: answeredEntries.length - correct, tone: 'text-destructive' },
                { label: 'Skipped', value: skippedCount, tone: 'text-muted-foreground' },
                { label: 'XP earned', value: xpTotal, tone: 'text-brand dark:text-primary' }
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-border bg-card/70 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{stat.label}</p>
                  <p className={cn('mt-1 font-display text-xl font-bold', stat.tone)}>{stat.value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3">
              <ProgressBar value={accuracy} showLabel label="Accuracy on attempted questions" tone={accuracy >= 70 ? 'success' : accuracy >= 45 ? 'warning' : 'danger'} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2 p-4">
            <Button onClick={onRestart} leftIcon={<RotateCcw className="h-4 w-4" />}>Practice again</Button>
            <Button variant="outline" onClick={onExit} leftIcon={<Home className="h-4 w-4" />}>Back to setup</Button>
            <Link to="/app/analytics">
              <Button variant="ghost">View analytics</Button>
            </Link>
            <Link to="/app/library?tab=mistakes">
              <Button variant="ghost">Open mistake book</Button>
            </Link>
          </div>
        </div>

        <div className="card">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-[15px] font-semibold">Question breakdown</h2>
            <p className="text-[12px] text-muted-foreground">Open any question to review the official solution.</p>
          </div>
          <ul className="divide-y divide-border">
            {entries.map((entry, entryIndex) => {
              const result = entry.result as PracticeAnswerResponse | undefined;
              const skipped = isSkipped(result);
              const correct = result && !skipped ? result.isCorrect : null;
              return (
                <li key={entry.question.id}>
                  <button
                    onClick={() => setReviewIndex(entryIndex)}
                    className="flex w-full items-start gap-3 px-5 py-3 text-left transition-colors hover:bg-surface/50"
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold',
                        skipped
                          ? 'bg-secondary text-muted-foreground'
                          : correct
                            ? 'bg-success/12 text-success'
                            : 'bg-destructive/12 text-destructive'
                      )}
                    >
                      {skipped ? <SkipForward className="h-3.5 w-3.5" /> : correct ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-foreground">
                        Q{entryIndex + 1} · {entry.question.questionText.replace(/\s+/g, ' ').slice(0, 120)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {entry.question.session?.paper?.exam?.year} · {entry.question.subject?.subjectName} · {entry.question.type} · {entry.question.marks} mark{entry.question.marks === 1 ? '' : 's'}
                      </p>
                    </div>
                    <ArrowRight className="mt-1.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  }

  /* ---------- Review mode ---------- */
  if (reviewing && reviewQuestion) {
    const result = reviewResult as PracticeAnswerResponse | undefined;
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />} onClick={() => setReviewIndex(null)}>
            Back to summary
          </Button>
          <Badge tone={result?.isCorrect ? 'success' : isSkipped(result) ? 'neutral' : 'danger'}>
            {result?.isCorrect ? 'Correct' : isSkipped(result) ? 'Skipped' : 'Incorrect'}
          </Badge>
        </div>
        <div className="card p-4 sm:p-5">
          <ExamQuestion
            practice
            readOnly
            question={reviewQuestion}
            index={reviewIndex! + 1}
            value={answers[reviewQuestion.id] ?? null}
            onChange={() => undefined}
            correctAnswers={result && !isSkipped(result) ? result.correctAnswers : undefined}
            revealResult={Boolean(result && !isSkipped(result))}
          />
          {result && !isSkipped(result) ? (
            <SolutionPanel
              questionId={reviewQuestion.id}
              className="mt-4"
              correctAnswers={result.correctAnswers}
              acceptedAnswers={result.acceptedAnswers}
              mta={result.mta}
              verificationStatus={result.verificationStatus}
              verificationNote={result.verificationNote}
              explanation={result.explanation}
              whyOthersAreWrong={result.whyOthersAreWrong}
              optionExplanations={result.optionExplanations}
              locked={result.locked}
              isCorrect={result.isCorrect}
              marksObtained={result.marksObtained}
            />
          ) : (
            <div className="mt-4 rounded-xl border border-border bg-surface/50 px-3.5 py-3 text-[13px] text-muted-foreground">
              This question was skipped, so no solution was graded. Open it in the PYQ Explorer to study it.
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to={`/app/tutor?questionId=${reviewQuestion.id}`}>
              <Button variant="outline" size="sm" leftIcon={<MessageCircleQuestion className="h-4 w-4" />}>Ask the tutor</Button>
            </Link>
            <Link to={`/app/pyq?questionId=${reviewQuestion.id}`}>
              <Button variant="ghost" size="sm">Open in PYQ Explorer</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!question) {
    return (
      <div className="card">
        <EmptyState title="No questions in this session" description="Go back and choose a different practice mode." action={<Button onClick={onExit}>Back to setup</Button>} />
      </div>
    );
  }

  const progressPercent = (completedCount / questions.length) * 100;

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_290px]">
     <div className="min-w-0 space-y-4">
      {/* Session header */}
      <div className="card sticky top-[68px] z-20 p-3.5 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setExitOpen(true)}
              className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              aria-label="Exit practice"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[12px] font-semibold text-foreground">{modeLabel(mode)}</p>
              <p className="text-[10.5px] text-muted-foreground">
                Question {index + 1} of {questions.length} · {completedCount} answered
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface/70 px-2 py-1 text-[11px] font-medium tabular-nums text-muted-foreground">
              <Clock className="h-3 w-3" /> {formatClock(sessionSeconds)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-bold tabular-nums text-brand dark:text-primary">
              <Zap className="h-3 w-3" /> {formatNumber(xpTotal)} XP
            </span>
          </div>
        </div>
        <ProgressBar value={progressPercent} className="mt-2.5" barClassName="h-1.5" />
      </div>

      <div className="card p-4 sm:p-5">
        <p className="mb-3 text-[11.5px] text-muted-foreground">
          Time on this question <span className="font-mono font-semibold text-foreground">{formatClock(questionSeconds)}</span> · aim for about{' '}
          {formatClock(question.marks >= 2 ? 180 : 90)}
        </p>
        <ExamQuestion
          practice
          question={question}
          index={index + 1}
          value={currentAnswer}
          onChange={(value) => setAnswers((prev) => ({ ...prev, [question.id]: value }))}
          readOnly={answered}
          correctAnswers={currentResult && !isSkipped(currentResult) ? (currentResult as PracticeAnswerResponse).correctAnswers : undefined}
          revealResult={answered && !isSkipped(currentResult)}
          headerRight={<BookmarkButton questionId={question.id} initialState={question.userState} size="sm" />}
          footer={
            answered && !isSkipped(currentResult) ? (
              <div className="mt-4 space-y-3">
                <SolutionPanel
                  questionId={question.id}
                  correctAnswers={(currentResult as PracticeAnswerResponse)?.correctAnswers}
                  acceptedAnswers={(currentResult as PracticeAnswerResponse)?.acceptedAnswers}
                  mta={(currentResult as PracticeAnswerResponse)?.mta}
                  verificationStatus={(currentResult as PracticeAnswerResponse)?.verificationStatus}
                  verificationNote={(currentResult as PracticeAnswerResponse)?.verificationNote}
                  explanation={(currentResult as PracticeAnswerResponse)?.explanation}
                  whyOthersAreWrong={(currentResult as PracticeAnswerResponse)?.whyOthersAreWrong}
                  optionExplanations={(currentResult as PracticeAnswerResponse)?.optionExplanations}
                  locked={(currentResult as PracticeAnswerResponse)?.locked}
                  userAnswer={normalizeAnswer(currentAnswer)}
                  isCorrect={(currentResult as PracticeAnswerResponse)?.isCorrect}
                  marksObtained={(currentResult as PracticeAnswerResponse)?.marksObtained}
                />
                {(currentResult as PracticeAnswerResponse)?.mistakeRevised ? (
                  <p className="flex items-center gap-1.5 text-[12px] font-medium text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Mistake marked as revised.
                  </p>
                ) : null}
              </div>
            ) : null
          }
        />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={openNote} leftIcon={<StickyNote className="h-4 w-4" />}>
              Add note
            </Button>
            <Link to={`/app/tutor?questionId=${question.id}`}>
              <Button variant="ghost" size="sm" leftIcon={<MessageCircleQuestion className="h-4 w-4" />}>Ask tutor</Button>
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {!answered ? (
              <>
                <Button variant="outline" size="sm" onClick={skip} loading={skipping} leftIcon={<SkipForward className="h-4 w-4" />}>
                  Skip
                </Button>
                <Button onClick={() => void submit()} loading={submitting} leftIcon={<Flag className="h-4 w-4" />}>
                  Check answer
                </Button>
              </>
            ) : (
              <Button onClick={next} rightIcon={<ArrowRight className="h-4 w-4" />}>
                {index + 1 < questions.length ? 'Next question' : 'Finish session'}
              </Button>
            )}
          </div>
        </div>

        {!answered ? (
          <p className="mt-2 text-right text-[10.5px] text-muted-foreground">
            Tip: press <span className="kbd">1</span>–<span className="kbd">4</span> to pick an option, <span className="kbd">Enter</span> to submit.
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><Lightbulb className="h-3.5 w-3.5" /> Answers are graded on the server with the official key.</span>
        <span className="inline-flex items-center gap-1.5"><Target className="h-3.5 w-3.5" /> {formatPercent((completedCount / questions.length) * 100)} complete</span>
      </div>

     </div>
     <aside className="lg:sticky lg:top-[68px] lg:self-start">
       <PracticePalette
         questions={questions}
         results={results}
         currentId={question.id}
         onSelect={(i) => setIndex(i)}
       />
     </aside>

      <Modal
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Leave this practice session?"
        description="Your answered questions are already saved. Unanswered questions will be lost."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setExitOpen(false)}>Keep practising</Button>
            <Button variant="danger" onClick={onExit}>Leave session</Button>
          </div>
        }
      >
        <p className="text-[13px] leading-6 text-muted-foreground">
          You have answered {completedCount} of {questions.length} questions. You can always start a new session from the
          practice setup.
        </p>
      </Modal>

      <Modal
        open={noteOpen}
        onClose={() => setNoteOpen(false)}
        title="Add a note"
        description="Saved to your workspace and linked to this question."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNoteOpen(false)}>Cancel</Button>
            <Button loading={noteSaving} onClick={saveNote}>Save note</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Title">
            <Input value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} placeholder="What is this note about?" />
          </Field>
          <Field label="Note">
            <Textarea value={noteContent} onChange={(e) => setNoteContent(e.target.value)} placeholder="Write the idea, formula or mistake to remember…" />
          </Field>
        </div>
      </Modal>

      <LevelUpModal open={Boolean(levelUp)} level={levelUp ?? null} onClose={() => setLevelUp(null)} />
      <AchievementModal achievement={unlocked} onClose={() => setUnlocked(null)} />
    </div>
  );
}
