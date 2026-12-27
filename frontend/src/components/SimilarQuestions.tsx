import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, type MotionStyle } from 'framer-motion';
import { ArrowUpRight, Check, Layers, RefreshCw, RotateCw, Send, Shuffle, Sparkles, Undo2, X, Zap } from 'lucide-react';
import { api, buildQuery, getErrorMessage } from '../lib/api';
import type { PracticeAnswerResponse, Question, QuestionListResponse } from '../lib/types';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/toastStore';
import { cn } from '../utils/cn';
import { AnswerInput, isAnswerEmpty, type AnswerValue } from './AnswerInput';
import { MathText } from './MathText';
import { DiagramCard, SolutionPanel } from './QuestionRenderer';
import { Button } from './ui/Button';

const HAND = 3;

type CardState = { value: AnswerValue; result?: PracticeAnswerResponse };

/** Unseen questions first, then the ones answered wrongly, then solved ones. */
function freshness(q: Question): number {
  if (!q.userState?.attempted) return 0;
  return q.userState.lastIsCorrect ? 2 : 1;
}

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const teaser = (text: string) => (text.length > 170 ? `${text.slice(0, 170).replace(/\s+\S*$/, '')}…` : text);

/** A cut teaser must not leave half a formula behind. */
function safeTeaser(text: string) {
  const cut = teaser(text.replace(/\s+/g, ' '));
  const dollars = (cut.match(/\$/g) ?? []).length;
  return dollars % 2 === 0 ? cut : `${cut.slice(0, cut.lastIndexOf('$')).trimEnd()}…`;
}

/**
 * Flash cards of questions from the same topic, shown once a question has been
 * answered. Cards are dealt face down to a teaser, flip to be attempted, and
 * answers are saved like any other practice attempt.
 */
export function SimilarQuestions({ question, excludeIds }: { question: Question; excludeIds?: string[] }) {
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const [pool, setPool] = useState<Question[] | null>(null);
  const [scope, setScope] = useState<'topic' | 'subject'>('topic');
  const [deal, setDeal] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [busy, setBusy] = useState(false);
  const openedAt = useRef(Date.now());
  const panelRef = useRef<HTMLDivElement>(null);

  const topicCode = question.topic?.topicCode;
  const subjectCode = question.subject?.subjectCode;
  const skipIds = useRef(excludeIds);
  skipIds.current = excludeIds;

  useEffect(() => {
    let cancelled = false;
    setPool(null);
    setOpenId(null);
    setCards({});
    setDeal(0);

    const load = async () => {
      // Questions already in the running set are only used when nothing else is left.
      const inSet = new Set(skipIds.current ?? []);
      const rank = (q: Question) => (inSet.has(q.id) ? 3 : 0) + freshness(q);
      const fetchBy = async (filter: Record<string, string>) => {
        const data = await api.get<QuestionListResponse>(`/questions${buildQuery({ ...filter, limit: 100 })}`);
        // A card has to be answerable on its own.
        return data.questions.filter((q) => q.id !== question.id && (q.type === 'NAT' || (q.options?.length ?? 0) > 0));
      };
      let found = topicCode ? await fetchBy({ topic: topicCode }) : [];
      let from: 'topic' | 'subject' = 'topic';
      if (found.length < HAND && subjectCode) {
        const known = new Set(found.map((q) => q.id));
        const more = (await fetchBy({ subject: subjectCode })).filter((q) => !known.has(q.id));
        found = [...found, ...more];
        from = 'subject';
      }
      if (!cancelled) {
        setScope(from);
        // Same topic first, then by how new the question is to the student.
        const offTopic = (q: Question) => (q.topic?.topicCode === topicCode ? 0 : 1);
        setPool(shuffled(found).sort((a, b) => offTopic(a) - offTopic(b) || rank(a) - rank(b)));
      }
    };

    load().catch(() => !cancelled && setPool([]));
    return () => {
      cancelled = true;
    };
  }, [question.id, topicCode, subjectCode]);

  useEffect(() => {
    if (!openId) return;
    openedAt.current = Date.now();
    const timer = window.setTimeout(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 250);
    return () => window.clearTimeout(timer);
  }, [openId]);

  if (pool && pool.length === 0) return null;

  const deals = pool ? Math.ceil(pool.length / HAND) : 1;
  const hand = pool ? pool.slice((deal % deals) * HAND, (deal % deals) * HAND + HAND) : [];
  const open = hand.find((q) => q.id === openId) ?? null;
  const card = open ? cards[open.id] ?? { value: null } : null;
  const solved = Object.values(cards).filter((c) => c.result).length;
  const right = Object.values(cards).filter((c) => c.result?.isCorrect).length;
  const label = scope === 'topic' ? question.topic?.topicName : question.subject?.subjectName;

  const patchCard = (id: string, patch: Partial<CardState>) =>
    setCards((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { value: null }), ...patch } }));

  const check = async () => {
    if (!open || !card || busy) return;
    if (isAnswerEmpty(card.value)) {
      toast.info('Pick an answer first', 'Select an option or type a value.');
      return;
    }
    setBusy(true);
    try {
      const result = await api.post<PracticeAnswerResponse>('/practice/answer', {
        questionId: open.id,
        answer: card.value,
        timeTakenSeconds: Math.max(1, Math.round((Date.now() - openedAt.current) / 1000)),
        practiceMode: 'topic'
      });
      patchCard(open.id, { result });
      if (result.xpEarned && result.xpEarned > 0) toast.xp(`+${result.xpEarned} XP`, 'Flash card solved.');
      void fetchMe();
    } catch (error) {
      toast.error('Could not check your answer', getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const reshuffle = () => {
    setOpenId(null);
    setDeal((d) => d + 1);
  };

  // Enter and 1-4 belong to the main question's shortcuts, not to these cards.
  const keepKeys = (event: KeyboardEvent) => event.stopPropagation();

  return (
    <section
      onKeyDown={keepKeys}
      aria-label="Similar questions"
      className="flash-zone relative overflow-hidden rounded-3xl border border-primary/30 bg-card p-4 sm:p-6"
      data-testid="similar-questions"
    >
      <div className="glow-orb -right-16 -top-20 h-52 w-52 bg-primary/20" aria-hidden />

      <header className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-glow">
            <Layers className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-foreground sm:text-xl">Try similar questions</h2>
            <p className="truncate text-[12px] text-muted-foreground">
              {label ? `More from ${label}` : 'More like this one'} · tap a card to flip it
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {solved > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/40 bg-success/10 px-3 py-1.5 text-[11.5px] font-bold text-success">
              <Zap className="h-3.5 w-3.5" /> {right}/{solved} right
            </span>
          ) : null}
          {deals > 1 ? (
            <Button size="sm" variant="outline" onClick={reshuffle} leftIcon={<Shuffle className="h-3.5 w-3.5" />}>
              New cards
            </Button>
          ) : null}
        </div>
      </header>

      {!pool ? (
        <div className="relative mt-5 grid gap-3 grid-cols-[repeat(auto-fit,minmax(200px,1fr))]" aria-busy="true">
          {Array.from({ length: HAND }, (_, i) => (
            <div key={i} className="h-56 animate-pulse rounded-2xl border border-border bg-surface/60" />
          ))}
        </div>
      ) : (
        <div className="relative mt-5 grid gap-3 grid-cols-[repeat(auto-fit,minmax(200px,1fr))] [perspective:1400px]">
          {hand.map((q, i) => {
            const result = cards[q.id]?.result;
            const active = q.id === openId;
            const year = q.session?.paper?.exam?.year;
            return (
              <motion.button
                key={`${deal}-${q.id}`}
                type="button"
                data-testid="flash-card"
                aria-expanded={active}
                onClick={() => setOpenId(active ? null : q.id)}
                initial={{ opacity: 0, y: 70, rotateY: -90, rotate: (i - 1) * 9 }}
                whileInView={{ opacity: 1, y: 0, rotateY: 0, rotate: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ type: 'spring', stiffness: 130, damping: 16, delay: i * 0.14 }}
                whileHover={{ y: -8, rotate: (i - 1) * 1.6, transition: { type: 'spring', stiffness: 300, damping: 18 } }}
                whileTap={{ scale: 0.97 }}
                style={{ '--flash-delay': `${i * 0.6}s` } as MotionStyle}
                className={cn(
                  'flash-card group relative flex min-h-[14rem] flex-col rounded-2xl border p-4 text-left',
                  active ? 'border-primary shadow-glow' : 'border-border hover:border-primary/60',
                  result && (result.isCorrect ? 'border-success/60' : 'border-destructive/60')
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-primary px-2.5 py-1 text-[10.5px] font-bold text-primary-foreground">
                    {year ? `GATE ${year}` : 'GATE'} · Q.{q.questionNumber}
                  </span>
                  {result ? (
                    <span
                      className={cn(
                        'flex h-7 w-7 items-center justify-center rounded-full',
                        result.isCorrect ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive'
                      )}
                    >
                      {result.isCorrect ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                    </span>
                  ) : (
                    <Sparkles className="h-4 w-4 text-brand transition-transform duration-300 group-hover:rotate-45 group-hover:scale-125 dark:text-primary" />
                  )}
                </span>
                <span className="mt-3 line-clamp-4 block text-[13px] leading-6 text-foreground">
                  <MathText text={safeTeaser(q.questionText)} />
                </span>
                <span className="mt-auto flex items-center justify-between gap-2 pt-3">
                  <span className="flex flex-wrap gap-1 text-[10px] font-semibold text-muted-foreground">
                    {[q.type, `${q.marks} mark${q.marks === 1 ? '' : 's'}`, q.difficulty].map((tag) => (
                      <span key={tag} className="rounded-md border border-border bg-card/70 px-1.5 py-0.5">{tag}</span>
                    ))}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-brand dark:text-primary">
                    <RotateCw className="h-3.5 w-3.5 transition-transform duration-500 group-hover:rotate-180" />
                    {active ? 'Close' : result ? 'Review' : 'Flip'}
                  </span>
                </span>
              </motion.button>
            );
          })}
        </div>
      )}

      <AnimatePresence mode="wait">
        {open && card ? (
          <motion.div
            key={open.id}
            ref={panelRef}
            initial={{ opacity: 0, rotateX: -55, y: -10 }}
            animate={{ opacity: 1, rotateX: 0, y: 0 }}
            exit={{ opacity: 0, rotateX: 35, y: -10 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            style={{ transformPerspective: 1200, originY: 0 }}
            className="relative mt-4 rounded-2xl border border-primary/40 bg-surface/70 p-4 sm:p-5"
            data-testid="flash-panel"
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand dark:text-primary">
                GATE {open.session?.paper?.exam?.year} · Q.{open.questionNumber}
                {open.topic?.topicName ? ` · ${open.topic.topicName}` : ''}
              </p>
              <button
                type="button"
                onClick={() => setOpenId(null)}
                aria-label="Close card"
                className="-m-1 rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 whitespace-pre-wrap break-words text-[14px] leading-7 text-foreground">
              <MathText text={open.questionText} />
            </div>
            <div className="mt-3 empty:hidden">
              <DiagramCard question={open} />
            </div>
            <AnswerInput
              className="mt-4"
              type={open.type}
              options={open.options}
              value={card.value}
              onChange={(value) => patchCard(open.id, { value })}
              disabled={Boolean(card.result)}
              correctAnswers={card.result?.correctAnswers}
              revealResult={Boolean(card.result)}
            />

            {card.result ? (
              <motion.p
                role="status"
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 16 }}
                className={cn(
                  'mt-4 rounded-xl border px-4 py-2.5 text-[13.5px] font-semibold',
                  card.result.isCorrect
                    ? 'border-success/40 bg-success/10 text-success'
                    : 'border-destructive/40 bg-destructive/10 text-destructive'
                )}
              >
                {card.result.isCorrect
                  ? 'Correct — nicely done.'
                  : `Not quite. Correct answer: ${(card.result.acceptedAnswers ?? card.result.correctAnswers ?? []).join(', ') || 'see the solution'}`}
              </motion.p>
            ) : null}
            {card.result ? (
              <details className="mt-3">
                <summary className="cursor-pointer text-[12.5px] font-semibold text-brand dark:text-primary">
                  Show the solution
                </summary>
                <SolutionPanel
                  questionId={open.id}
                  className="mt-3"
                  correctAnswers={card.result.correctAnswers ?? []}
                  acceptedAnswers={card.result.acceptedAnswers}
                  mta={card.result.mta}
                  verificationStatus={card.result.verificationStatus}
                  verificationNote={card.result.verificationNote}
                  explanation={card.result.explanation}
                  whyOthersAreWrong={card.result.whyOthersAreWrong}
                  optionExplanations={card.result.optionExplanations}
                  locked={card.result.locked}
                  isCorrect={card.result.isCorrect}
                  marksObtained={card.result.marksObtained}
                />
              </details>
            ) : null}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {card.result ? (
                <Button variant="outline" size="sm" leftIcon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => patchCard(open.id, { value: null, result: undefined })}>
                  Try again
                </Button>
              ) : (
                <Button size="sm" loading={busy} onClick={() => void check()} leftIcon={<Send className="h-3.5 w-3.5" />} data-testid="flash-check">
                  Check answer
                </Button>
              )}
              {hand.length > 1 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={() => setOpenId(hand[(hand.indexOf(open) + 1) % hand.length].id)}
                >
                  Next card
                </Button>
              ) : null}
              <Link
                to={`/app/pyq?questionId=${open.id}`}
                className="ml-auto inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground"
              >
                Open full page <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
