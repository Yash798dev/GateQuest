import { useId, type ReactNode } from 'react';
import { Check, Delete, X } from 'lucide-react';
import type { MockQuestion, Question } from '../../lib/types';
import { DIFFICULTY_TONE } from '../../lib/format';
import { cn } from '../../utils/cn';
import { Badge } from '../ui/Badge';
import { MathText, RichText } from '../MathText';
import { DiagramCard } from '../QuestionRenderer';
import { normalizeAnswer, type AnswerValue } from '../AnswerInput';

const TYPE_HINT: Record<string, string> = {
  MCQ: 'Choose exactly one option.',
  MSQ: 'Choose one or more options. No negative marking, no partial marking.',
  NAT: 'Enter your numerical answer. No negative marking.'
};

function negativeMarksLabel(question: Pick<Question, 'type' | 'marks'>): string {
  if (question.type !== 'MCQ') return 'NIL';
  const value = Math.floor((question.marks / 3) * 100) / 100;
  return value.toFixed(2);
}

const KEYPAD_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', 'back', 'sign', 'clear'] as const;

/**
 * GATE-style question panel for the exam runner: keeps the original question
 * wording, options, marks and diagrams untouched while presenting them like
 * the real computer-based test.
 */
export function ExamQuestion({
  question,
  index,
  value,
  onChange,
  practice,
  readOnly,
  correctAnswers,
  revealResult,
  headerRight,
  footer,
  hideHeader
}: {
  question: Question | MockQuestion;
  index: number;
  value: AnswerValue;
  onChange: (value: AnswerValue) => void;
  /** Practice mode: adds source (year/paper/topic/difficulty) chips and result colouring. */
  practice?: boolean;
  readOnly?: boolean;
  correctAnswers?: string[];
  revealResult?: boolean;
  headerRight?: ReactNode;
  footer?: ReactNode;
  /** Hide the paper-strip header (the page supplies its own title row). */
  hideHeader?: boolean;
}) {
  const idPrefix = useId();
  const selected = normalizeAnswer(value);
  const options = question.options ?? [];
  const negative = negativeMarksLabel(question);
  const correct = new Set((correctAnswers ?? []).map((a) => a.trim().toUpperCase()));
  const year = question.session?.paper?.exam?.year;
  const paperCode = question.session?.paper?.paperCode;
  const sessionNumber = question.session?.sessionNumber;

  const onNatKey = (key: (typeof KEYPAD_KEYS)[number]) => {
    if (readOnly) return;
    const current = selected[0] ?? '';
    if (key === 'back') {
      onChange(current.slice(0, -1));
      return;
    }
    if (key === 'clear') {
      onChange('');
      return;
    }
    if (key === 'sign') {
      onChange(current.startsWith('-') ? current.slice(1) : current ? `-${current}` : '-');
      return;
    }
    if (key === '.') {
      if (current.includes('.')) return;
      onChange(`${current || '0'}.`);
      return;
    }
    onChange(`${current}${key}`);
  };

  return (
    <div className="space-y-4">
      {/* Question header, like the GATE exam paper strip */}
      {!hideHeader ? (
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-[16px] font-bold text-foreground">Question No. {index}</h2>
          {question.section ? (
            <span className="rounded-md border border-border bg-secondary/70 px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
              {question.section}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
          <span>
            Question Type: <strong className="font-semibold text-foreground">{question.type}</strong>
          </span>
          <span>
            Marks: <strong className="font-mono font-semibold text-foreground">+{question.marks}</strong>
          </span>
          <span>
            Negative Marks:{' '}
            <strong className={cn('font-mono font-semibold', negative === 'NIL' ? 'text-muted-foreground' : 'text-destructive')}>
              {negative === 'NIL' ? 'NIL' : `−${negative}`}
            </strong>
          </span>
          {headerRight}
        </div>
      </div>
      ) : null}

      {practice && !hideHeader ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {year ? (
            <Badge tone="brand">
              GATE {year}
              {paperCode ? ` · ${paperCode}` : ''}
              {sessionNumber ? ` · Session ${sessionNumber}` : ''}
            </Badge>
          ) : null}
          {question.subject?.subjectName ? <Badge tone="info">{question.subject.subjectName}</Badge> : null}
          {question.topic?.topicName ? <Badge tone="neutral">{question.topic.topicName}</Badge> : null}
          <Badge tone={DIFFICULTY_TONE[question.difficulty] ?? 'neutral'}>{question.difficulty}</Badge>
        </div>
      ) : null}

      {!hideHeader ? <p className="text-[11.5px] font-medium text-muted-foreground">{TYPE_HINT[question.type]}</p> : null}

      {/* Original question wording and diagram */}
      <div className="space-y-3">
        <RichText text={question.questionText} className="text-[15.5px] leading-7" />
        <DiagramCard question={question} />
      </div>

      {/* Answer area */}
      {question.type === 'NAT' ? (
        <div className="max-w-md space-y-2.5 pt-1">
          <label htmlFor={`${idPrefix}-nat`} className="label mb-0">
            Your answer
          </label>
          <input
            id={`${idPrefix}-nat`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={selected[0] ?? ''}
            onChange={(e) => onChange(e.target.value)}
            disabled={readOnly}
            placeholder="Enter a number, e.g. 11 or -7.75"
            className={cn(
              'input-base font-mono text-lg font-semibold',
              revealResult && correct.size > 0
                ? correct.has((selected[0] ?? '').trim().toUpperCase())
                  ? 'border-success/60'
                  : 'border-destructive/60'
                : ''
            )}
            data-testid="nat-input"
          />
          <div className={cn('grid w-[210px] grid-cols-3 gap-1.5', readOnly && 'pointer-events-none opacity-50')} role="group" aria-label="Numeric keypad">
            {KEYPAD_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onNatKey(key)}
                aria-label={
                  key === 'back' ? 'Backspace' : key === 'sign' ? 'Toggle sign' : key === 'clear' ? 'Clear answer' : key
                }
                className={cn(
                  'flex h-10 items-center justify-center rounded-lg border text-[14px] font-semibold transition-colors active:scale-[0.98]',
                  key === 'clear'
                    ? 'col-span-2 border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15'
                    : key === 'sign' || key === 'back'
                      ? 'border-border bg-secondary text-foreground hover:border-primary/50'
                      : 'border-border bg-card text-foreground hover:border-primary/60 hover:bg-secondary/60'
                )}
              >
                {key === 'back' ? <Delete className="h-4 w-4" /> : key === 'sign' ? '+/−' : key === 'clear' ? 'Clear' : key}
              </button>
            ))}
          </div>
          <p className="text-[11.5px] leading-5 text-muted-foreground">
            No negative marking. Ranges and equivalent forms are accepted where the official key allows them.
          </p>
        </div>
      ) : options.length === 0 ? (
        <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-[13px] text-muted-foreground">
          This question has no options in the imported source. It can still be reviewed, but it cannot be answered here.
        </p>
      ) : (
        <div className="space-y-2" role={question.type === 'MCQ' ? 'radiogroup' : 'group'} aria-label="Answer options">
          {options.map((option) => {
            const label = option.optionLabel;
            const active = selected.includes(label);
            const isCorrect = correct.has(label.toUpperCase());
            const showCorrect = Boolean(revealResult && isCorrect);
            const showWrong = Boolean(revealResult && active && !isCorrect);
            return (
              <button
                key={label}
                type="button"
                role={question.type === 'MCQ' ? 'radio' : 'checkbox'}
                aria-checked={active}
                disabled={readOnly}
                onClick={() => {
                  if (readOnly) return;
                  if (question.type === 'MCQ') {
                    onChange(label);
                    return;
                  }
                  const next = active ? selected.filter((item) => item !== label) : [...selected, label].sort();
                  onChange(next);
                }}
                className={cn(
                  'flex w-full items-start gap-3 rounded-xl border-2 px-3.5 py-3 text-left transition-colors',
                  active
                    ? 'border-primary bg-primary/10'
                    : 'border-border bg-card hover:border-primary/50 hover:bg-secondary/40',
                  showCorrect && 'anim-right border-success/70 bg-success/10',
                  showWrong && 'anim-wrong border-destructive/70 bg-destructive/10',
                  readOnly && 'cursor-default hover:border-border hover:bg-card'
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border-2 text-[12px] font-bold transition-colors',
                    question.type === 'MCQ' ? 'rounded-full' : 'rounded-md',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground',
                    showCorrect && 'border-success bg-success text-white',
                    showWrong && 'border-destructive bg-destructive text-white'
                  )}
                >
                  {label}
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words pt-0.5 text-[15px] leading-7 text-foreground">
                  <MathText text={option.optionText} />
                </span>
                {showCorrect ? (
                  <Check className="mt-1 h-4 w-4 shrink-0 text-success" aria-label="Correct option" />
                ) : showWrong ? (
                  <X className="mt-1 h-4 w-4 shrink-0 text-destructive" aria-label="Incorrect option" />
                ) : null}
              </button>
            );
          })}
        </div>
      )}

      {footer}
    </div>
  );
}
