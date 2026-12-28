import { useState, type ReactNode } from 'react';
import { PremiumLock } from './premium/PremiumUI';
import { RichExplanation, type RichState } from './explanation/RichExplanation';
import { CheckCircle2, FileImage, Info, Lightbulb, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import type { Question } from '../lib/types';
import { DIFFICULTY_TONE, formatMarks, verificationLabel } from '../lib/format';
import { cn } from '../utils/cn';
import { Badge } from './ui/Badge';
import { RichText } from './MathText';
import { AnswerInput, type AnswerValue } from './AnswerInput';
import { BookmarkButton } from './BookmarkButton';

export function QuestionMeta({ question, index }: { question: Question; index?: number }) {
  const year = question.session?.paper?.exam?.year;
  const paper = question.session?.paper?.paperCode;
  const session = question.session?.sessionNumber;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-2xs font-medium text-muted-foreground">
      <span className="font-semibold text-foreground">
        {index !== undefined ? `Q${index}` : `Q${question.questionNumber}`}
      </span>
      {year ? <span>· {year}</span> : null}
      {paper ? <span>· {paper}</span> : null}
      {session ? <span>· Session {session}</span> : null}
      {question.section ? <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-2xs">{question.section}</span> : null}
      <Badge tone="info">{question.type}</Badge>
      <Badge tone="neutral">{question.marks} mark{question.marks === 1 ? '' : 's'}</Badge>
      <Badge tone={DIFFICULTY_TONE[question.difficulty] ?? 'neutral'}>{question.difficulty}</Badge>
    </div>
  );
}

export function DiagramCard({ question }: { question: Question }) {
  if (!question.diagram) return null;
  const { description, filePath, sourcePage } = question.diagram;
  if (!description && !filePath) return null;

  // With the real figure on screen the text description is only noise, so it
  // becomes the alt text. It is shown only when there is no image.
  return (
    <div className="rounded-xl border border-info/25 bg-info/6 px-3.5 py-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-info">
        <FileImage className="h-3.5 w-3.5" />
        {filePath ? 'Figure from the question paper' : 'Diagram description from source'}
      </div>
      {filePath ? (
        <img
          src={filePath}
          alt={description || 'Question diagram from the official paper'}
          className="h-auto max-h-[36rem] w-auto max-w-full rounded-lg border border-border bg-white object-contain"
        />
      ) : (
        <>
          <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{description}</p>
          {sourcePage ? <p className="mt-1.5 text-2xs text-muted-foreground">Source page {sourcePage}</p> : null}
        </>
      )}
    </div>
  );
}

export function VerificationNote({ statuses }: { statuses: string[] | string | null | undefined }) {
  const info = verificationLabel(statuses);
  if (info.tone === 'neutral') return null;
  const Icon = info.tone === 'success' ? ShieldCheck : info.tone === 'danger' ? ShieldAlert : Info;
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg border px-2.5 py-2 text-2xs leading-5',
        info.tone === 'success' && 'border-success/25 bg-success/8 text-success',
        info.tone === 'info' && 'border-info/25 bg-info/8 text-info',
        info.tone === 'warning' && 'border-warning/30 bg-warning/8 text-warning',
        info.tone === 'danger' && 'border-destructive/30 bg-destructive/8 text-destructive'
      )}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <div>
        <span className="font-semibold">{info.label}.</span> <span className="text-muted-foreground">{info.detail}</span>
      </div>
    </div>
  );
}

export function QuestionRenderer({
  question,
  index,
  value,
  onChange,
  readOnly,
  correctAnswers,
  revealResult,
  headerRight,
  footer,
  className,
  showBookmark = true,
  compact,
  hideOptions
}: {
  question: Question;
  index?: number;
  value?: AnswerValue;
  onChange?: (value: AnswerValue) => void;
  readOnly?: boolean;
  correctAnswers?: string[];
  revealResult?: boolean;
  headerRight?: ReactNode;
  footer?: ReactNode;
  className?: string;
  showBookmark?: boolean;
  compact?: boolean;
  hideOptions?: boolean;
}) {
  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <QuestionMeta question={question} index={index} />
        <div className="flex items-center gap-1.5">
          {headerRight}
          {showBookmark ? <BookmarkButton questionId={question.id} initialState={question.userState} size="sm" /> : null}
        </div>
      </div>

      <div className={cn('space-y-3', compact && 'space-y-2')}>
        <RichText text={question.questionText} />
        <DiagramCard question={question} />
      </div>

      {!hideOptions && !onChange && question.type !== 'NAT' && (question.options?.length ?? 0) > 0 ? (
        <div className="rounded-xl border border-border bg-surface/40 p-3">
          <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Options</p>
          <ol className="space-y-1.5">
            {(question.options ?? []).map((option) => (
              <li key={option.optionLabel} className="flex gap-2.5 text-base leading-[1.7]">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-secondary font-mono text-2xs font-bold text-muted-foreground">
                  {option.optionLabel}
                </span>
                <span className="min-w-0 whitespace-pre-wrap break-words">
                  <RichText text={option.optionText} className="text-base font-normal leading-[1.7]" />
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {onChange ? (
        <AnswerInput
          type={question.type}
          options={question.options}
          value={value ?? null}
          onChange={onChange}
          disabled={readOnly}
          correctAnswers={correctAnswers}
          revealResult={revealResult}
        />
      ) : null}

      {footer}
    </div>
  );
}

export function SolutionPanel({
  correctAnswers,
  acceptedAnswers,
  mta,
  verificationStatus,
  verificationNote,
  explanation,
  whyOthersAreWrong,
  optionExplanations,
  userAnswer,
  isCorrect,
  marksObtained,
  locked,
  questionId,
  className
}: {
  /** When given, the stored hand-written solution for this question is loaded from the database. */
  questionId?: string;
  /** Set by the server when premium solution content was withheld. */
  locked?: { explanation?: boolean; incorrectOptions?: boolean } | null;
  correctAnswers?: string[];
  acceptedAnswers?: string[];
  mta?: boolean;
  verificationStatus?: string[] | string | null;
  verificationNote?: string | null;
  explanation?: string | null;
  whyOthersAreWrong?: Record<string, string> | Array<{ optionLabel: string; explanationText: string }> | null;
  optionExplanations?: Array<{ optionLabel: string; explanationText: string }> | null;
  userAnswer?: string | string[] | null;
  isCorrect?: boolean | null;
  marksObtained?: number | null;
  className?: string;
}) {
  const [richState, setRichState] = useState<RichState>('loading');
  const wantRich = Boolean(questionId) && !locked?.explanation;
  const richShown = wantRich && richState === 'ok';
  const primary = (correctAnswers ?? []).filter(Boolean);
  const accepted = (acceptedAnswers ?? []).filter(Boolean);
  const extras = accepted.filter((a) => !primary.includes(a));

  const wrongEntries: Array<{ optionLabel: string; explanationText: string }> = Array.isArray(whyOthersAreWrong)
    ? whyOthersAreWrong
    : whyOthersAreWrong
      ? Object.entries(whyOthersAreWrong).map(([optionLabel, explanationText]) => ({ optionLabel, explanationText }))
      : [];

  return (
    <div className={cn('space-y-3 rounded-xl border border-border bg-surface/50 p-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-4 w-4 text-warning" />
          <h3 className="text-card font-bold text-foreground">Official solution</h3>
        </div>
        {typeof isCorrect === 'boolean' ? (
          <Badge tone={isCorrect ? 'success' : 'danger'} icon={isCorrect ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}>
            {isCorrect ? 'Correct' : 'Incorrect'}
            {typeof marksObtained === 'number' ? ` · ${formatMarks(marksObtained)} marks` : ''}
          </Badge>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Answer:</span>
        {mta ? (
          <Badge tone="warning">Marks to all (MTA)</Badge>
        ) : primary.length > 0 ? (
          <span className="font-mono text-sm font-semibold text-success">{primary.join(', ')}</span>
        ) : (
          <span className="text-muted-foreground">Not available</span>
        )}
        {extras.length > 0 ? (
          <span className="text-xs text-muted-foreground">
            Also accepted: <span className="font-mono font-medium text-foreground">{extras.join(', ')}</span>
          </span>
        ) : null}
        {userAnswer !== undefined && userAnswer !== null && String(userAnswer).length > 0 ? (
          <span className="text-xs text-muted-foreground">
            · Your answer: <span className="font-mono font-medium text-foreground">{Array.isArray(userAnswer) ? userAnswer.join(', ') : userAnswer}</span>
          </span>
        ) : null}
      </div>

      <VerificationNote statuses={verificationStatus} />
      {verificationNote ? (
        <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs leading-5 text-muted-foreground">
          <span className="font-semibold text-foreground">Verification note: </span>
          {verificationNote}
        </p>
      ) : null}

      {locked?.explanation || locked?.incorrectOptions ? (
        <PremiumLock
          compact
          title={locked.explanation ? 'Detailed explanation is a Premium feature' : 'Why the other options are wrong is a Premium feature'}
        />
      ) : null}

      {wantRich ? <RichExplanation questionId={questionId!} onState={setRichState} /> : null}

      {richShown ? null : explanation ? (
        <div>
          <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Explanation</p>
          <RichText text={explanation} className="text-base font-normal leading-[1.8]" />
        </div>
      ) : locked?.explanation ? null : (
        <p className="text-sm italic text-muted-foreground">
          No explanation was included in the source dataset for this question.
        </p>
      )}

      {!richShown && wrongEntries.length > 0 ? (
        <div>
          <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Why other options are wrong</p>
          <ul className="space-y-1.5">
            {wrongEntries.map((entry) => (
              <li key={entry.optionLabel} className="flex gap-2.5 text-base leading-[1.75]">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-secondary font-mono text-2xs font-bold text-muted-foreground">
                  {entry.optionLabel}
                </span>
                <span className="min-w-0 text-muted-foreground">
                  <RichText text={entry.explanationText} className="text-base font-normal leading-[1.75]" />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!richShown && optionExplanations && optionExplanations.length > 0 ? (
        <details className="group">
          <summary className="cursor-pointer text-2xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground">
            Option-by-option notes ({optionExplanations.length})
          </summary>
          <ul className="mt-2 space-y-1.5">
            {optionExplanations.map((entry) => (
              <li key={entry.optionLabel} className="flex gap-2.5 text-base leading-[1.75]">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-secondary font-mono text-2xs font-bold text-muted-foreground">
                  {entry.optionLabel}
                </span>
                <span className="min-w-0 text-muted-foreground">
                  <RichText text={entry.explanationText} className="text-base font-normal leading-[1.75]" />
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
