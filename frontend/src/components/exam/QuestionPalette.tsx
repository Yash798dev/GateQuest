import { useMemo } from 'react';
import type { MockQuestion } from '../../lib/types';
import { isAnswerEmpty, type AnswerValue } from '../AnswerInput';
import { cn } from '../../utils/cn';

export type QuestionStatus = 'answered' | 'not_answered' | 'not_visited' | 'marked' | 'answered_marked';

export function getQuestionStatus(input: {
  answered: boolean;
  marked: boolean;
  visited: boolean;
}): QuestionStatus {
  if (input.marked && input.answered) return 'answered_marked';
  if (input.marked) return 'marked';
  if (!input.visited) return 'not_visited';
  return input.answered ? 'answered' : 'not_answered';
}

export const STATUS_LABEL: Record<QuestionStatus, string> = {
  answered: 'Answered',
  not_answered: 'Not Answered',
  not_visited: 'Not Visited',
  marked: 'Marked for Review',
  answered_marked: 'Answered & Marked for Review'
};

/**
 * Exam colours: green answered, red not answered, yellow marked for review, grey not visited.
 * The shapes follow the official GATE screen, so the states stay readable without colour.
 */
export const TILE_STYLE: Record<QuestionStatus, string> = {
  answered: 'border-green-500 bg-green-600 text-white rounded-t-[14px] rounded-b-[4px]',
  not_answered: 'border-red-500 bg-red-600 text-white rounded-b-[14px] rounded-t-[4px]',
  not_visited: 'border-neutral-400/60 bg-neutral-200 text-neutral-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-100 rounded-[5px]',
  marked: 'border-yellow-300 bg-yellow-400 text-black rounded-full',
  answered_marked: 'border-yellow-300 bg-yellow-400 text-black rounded-full'
};

const LEGEND_ORDER: QuestionStatus[] = ['answered', 'not_answered', 'not_visited', 'marked', 'answered_marked'];

/** Green tick badge that tells "answered and marked" apart from "marked". */
export function AnsweredBadge({ className }: { className?: string }) {
  return (
    <span className={cn('absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full bg-green-600 text-white ring-1 ring-white', className)}>
      <svg viewBox="0 0 12 12" className="h-full w-full p-px" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
        <path d="M2.5 6.2 5 8.6 9.6 3.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function StatusSwatch({ status, size = 'sm' }: { status: QuestionStatus; size?: 'sm' | 'md' }) {
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center border',
        size === 'sm' ? 'h-4 w-4' : 'h-5 w-5',
        TILE_STYLE[status]
      )}
      aria-hidden
    >
      {status === 'answered_marked' ? <AnsweredBadge className={size === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5'} /> : null}
    </span>
  );
}

export function countStatuses(
  questions: MockQuestion[],
  answers: Record<string, AnswerValue>,
  marked: Record<string, boolean>,
  visited: Record<string, boolean>,
  currentId?: string
): Record<QuestionStatus, number> {
  const counts: Record<QuestionStatus, number> = {
    answered: 0,
    not_answered: 0,
    not_visited: 0,
    marked: 0,
    answered_marked: 0
  };
  for (const question of questions) {
    const status = getQuestionStatus({
      answered: !isAnswerEmpty(answers[question.id] ?? null),
      marked: Boolean(marked[question.id]),
      visited: Boolean(visited[question.id]) || question.id === currentId
    });
    counts[status] += 1;
  }
  return counts;
}

export function QuestionPalette({
  questions,
  answers,
  marked,
  visited,
  currentId,
  onSelect,
  className
}: {
  questions: MockQuestion[];
  answers: Record<string, AnswerValue>;
  marked: Record<string, boolean>;
  visited: Record<string, boolean>;
  currentId?: string;
  onSelect: (index: number) => void;
  className?: string;
}) {
  const counts = useMemo(
    () => countStatuses(questions, answers, marked, visited, currentId),
    [questions, answers, marked, visited, currentId]
  );

  const groups = useMemo(() => {
    const map = new Map<string, Array<{ question: MockQuestion; index: number }>>();
    questions.forEach((question, index) => {
      const key = question.section || 'Questions';
      const list = map.get(key) ?? [];
      list.push({ question, index });
      map.set(key, list);
    });
    return Array.from(map.entries());
  }, [questions]);

  return (
    <div className={cn('space-y-3', className)}>
      {/* Legend with live counts, GATE-style */}
      <div className="rounded-xl border border-border bg-surface/50 p-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Legend</p>
          <p className="text-[10.5px] text-muted-foreground">
            {questions.length} question{questions.length === 1 ? '' : 's'}
          </p>
        </div>
        <ul className="grid grid-cols-1 gap-x-4 gap-y-1.5 min-[420px]:grid-cols-2 lg:grid-cols-1">
          {LEGEND_ORDER.map((status) => (
            <li key={status} className="flex items-center gap-2 text-[11.5px] leading-4 text-foreground">
              <StatusSwatch status={status} />
              <span className="min-w-0 flex-1 truncate">
                {STATUS_LABEL[status]}
                {status === 'answered_marked' ? <span className="text-muted-foreground"> (evaluated)</span> : null}
              </span>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">{counts[status]}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Palette grid grouped by section */}
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Question Palette</p>
          <p className="text-[10.5px] tabular-nums text-muted-foreground">
            {counts.answered + counts.answered_marked}/{questions.length} answered
          </p>
        </div>
        <div className="max-h-[46vh] space-y-3 overflow-y-auto pr-1 lg:max-h-[calc(100vh-330px)]">
          {groups.map(([section, items]) => (
            <div key={section}>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">{section}</p>
              <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
                {items.map(({ question, index }) => {
                  const status = getQuestionStatus({
                    answered: !isAnswerEmpty(answers[question.id] ?? null),
                    marked: Boolean(marked[question.id]),
                    visited: Boolean(visited[question.id]) || question.id === currentId
                  });
                  const isCurrent = question.id === currentId;
                  return (
                    <button
                      key={question.id}
                      type="button"
                      onClick={() => onSelect(index)}
                      title={`Question ${index + 1} · ${STATUS_LABEL[status]}`}
                      aria-label={`Go to question ${index + 1}, ${STATUS_LABEL[status]}`}
                      aria-current={isCurrent ? 'true' : undefined}
                      data-palette-index={index + 1}
                      data-status={status}
                      className={cn(
                        'relative flex h-9 items-center justify-center border text-[12px] font-bold tabular-nums transition-all hover:brightness-110',
                        TILE_STYLE[status],
                        isCurrent && 'z-10 ring-2 ring-foreground ring-offset-2 ring-offset-card'
                      )}
                    >
                      {index + 1}
                      {status === 'answered_marked' ? <AnsweredBadge className="h-3 w-3" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
