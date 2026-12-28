import { useId } from 'react';
import { Check, CircleDot, X } from 'lucide-react';
import { cn } from '../utils/cn';
import type { QuestionOption, QuestionType } from '../lib/types';
import { MathText } from './MathText';

export type AnswerValue = string | string[] | null;

export function normalizeAnswer(value: AnswerValue): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  const trimmed = String(value).trim();
  return trimmed ? [trimmed] : [];
}

export function isAnswerEmpty(value: AnswerValue): boolean {
  return normalizeAnswer(value).length === 0;
}

/**
 * Option/answer input used by practice, PYQ self-testing and the mock runner.
 * Keeps the original option text untouched and supports MCQ, MSQ and NAT.
 */
export function AnswerInput({
  type,
  options,
  value,
  onChange,
  disabled,
  correctAnswers,
  revealResult,
  className
}: {
  type: QuestionType;
  options?: QuestionOption[] | null;
  value: AnswerValue;
  onChange: (value: AnswerValue) => void;
  disabled?: boolean;
  correctAnswers?: string[];
  revealResult?: boolean;
  className?: string;
}) {
  const groupId = useId();
  const selected = normalizeAnswer(value);
  const correct = new Set((correctAnswers ?? []).map((a) => a.trim().toUpperCase()));

  if (type === 'NAT') {
    const current = selected[0] ?? '';
    return (
      <div className={cn('space-y-2', className)}>
        <label htmlFor={groupId} className="label">
          Numerical answer
        </label>
        <input
          id={groupId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={current}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type a number, e.g. 11 or -7.75"
          className={cn(
            'input-base max-w-xs font-mono text-base',
            revealResult && correct.size > 0
              ? correct.has(current.trim().toUpperCase())
                ? 'border-success/60'
                : 'border-destructive/60'
              : ''
          )}
        />
        <p className="text-xs text-muted-foreground">
          Enter the exact numerical value. Ranges and scientific notation are accepted where the official key allows them.
        </p>
      </div>
    );
  }

  const list = options ?? [];

  if (list.length === 0) {
    return (
      <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-muted-foreground">
        This question has no options in the imported source. It can still be reviewed, but it cannot be answered here.
      </p>
    );
  }

  const toggle = (label: string) => {
    if (disabled) return;
    if (type === 'MCQ') {
      onChange(selected[0] === label ? null : label);
      return;
    }
    const next = selected.includes(label) ? selected.filter((l) => l !== label) : [...selected, label].sort();
    onChange(next);
  };

  return (
    <div className={cn('space-y-2', className)} role={type === 'MCQ' ? 'radiogroup' : 'group'}>
      <p className="label">
        {type === 'MCQ' ? 'Select one option' : 'Select one or more options'}
      </p>
      {list.map((option) => {
        const label = option.optionLabel;
        const active = selected.includes(label);
        const isCorrect = correct.has(label.toUpperCase());
        const showCorrect = Boolean(revealResult && isCorrect);
        const showWrong = Boolean(revealResult && active && !isCorrect);

        return (
          <button
            key={label}
            type="button"
            role={type === 'MCQ' ? 'radio' : 'checkbox'}
            aria-checked={active}
            disabled={disabled}
            onClick={() => toggle(label)}
            className={cn(
              'group flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-all',
              'border-border bg-surface/50 hover:border-primary/40 hover:bg-surface',
              active && 'border-primary/60 bg-primary/8 ring-1 ring-primary/30',
              showCorrect && 'border-success/60 bg-success/10',
              showWrong && 'border-destructive/60 bg-destructive/10',
              disabled && 'cursor-default opacity-95'
            )}
          >
            <span
              className={cn(
                'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center border text-2xs font-bold',
                type === 'MCQ' ? 'rounded-full' : 'rounded-md',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : showCorrect
                    ? 'border-success bg-success/15 text-success'
                    : 'border-border bg-card text-muted-foreground',
                showWrong && 'border-destructive bg-destructive/15 text-destructive'
              )}
            >
              {label}
            </span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words pt-0.5 font-sans text-base leading-[1.7] text-foreground">
              <MathText text={option.optionText} />
            </span>
            {showCorrect ? (
              <Check className="mt-1 h-4 w-4 shrink-0 text-success" aria-label="Correct option" />
            ) : showWrong ? (
              <X className="mt-1 h-4 w-4 shrink-0 text-destructive" aria-label="Incorrect option" />
            ) : active && type === 'MSQ' ? (
              <CircleDot className="mt-1 h-4 w-4 shrink-0 text-brand dark:text-primary" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
