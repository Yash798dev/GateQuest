import { useEffect, useState } from 'react';
import { BadgeCheck, BookOpenCheck, CheckCircle2, ClipboardList, Eye, FlaskConical, Lightbulb, ListChecks, Loader2, Route, ShieldAlert, Sigma, Target, XCircle } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { Badge } from '../ui/Badge';
import { Markdown } from './Markdown';
import { PremiumLock } from '../premium/PremiumUI';
import { cn } from '../../utils/cn';

export interface ExplanationPayload {
  questionId: string;
  status: 'PREPARED' | 'VERIFIED' | 'NEEDS_REVIEW';
  verified: boolean;
  underReview: boolean;
  optionsLocked: boolean;
  content: {
    v: 1;
    sections: Array<{ key: string; title: string; body: string }>;
    options: Record<string, { verdict: 'correct' | 'incorrect'; body: string }>;
    finalAnswer: string;
  };
}

export type RichState = 'loading' | 'ok' | 'none' | 'locked' | 'error';

const ICONS: Record<string, typeof Lightbulb> = {
  concept: BookOpenCheck,
  theory: BookOpenCheck,
  formulas: Sigma,
  understanding: Eye,
  solution: Route,
  derivation: FlaskConical,
  visual: Eye,
  final: Target,
  mistakes: ShieldAlert,
  takeaways: Lightbulb,
  related: ListChecks
};

/**
 * Shows the pre-written solution stored in the database for one question (fetched by question id).
 * Nothing is generated here: the text, steps, option reasoning and diagrams were authored in advance.
 */
export function RichExplanation({ questionId, onState, className }: { questionId: string; onState?: (s: RichState) => void; className?: string }) {
  const [state, setState] = useState<RichState>('loading');
  const [data, setData] = useState<ExplanationPayload | null>(null);

  useEffect(() => {
    let alive = true;
    setState('loading');
    onState?.('loading');
    api
      .get<ExplanationPayload>(`/questions/${encodeURIComponent(questionId)}/explanation`)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setState('ok');
        onState?.('ok');
      })
      .catch((err) => {
        if (!alive) return;
        const code = err instanceof ApiError ? (err.data as { code?: string } | undefined)?.code : undefined;
        const next: RichState = code === 'EXPLANATION_NOT_FOUND' ? 'none' : code === 'PREMIUM_REQUIRED' ? 'locked' : 'error';
        setState(next);
        onState?.(next);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId]);

  if (state === 'loading') {
    return (
      <div className={cn('flex items-center gap-2 py-3 text-[13px] text-muted-foreground', className)} role="status">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the detailed solution…
      </div>
    );
  }
  if (state === 'locked') return <PremiumLock compact title="Detailed solutions are a Premium feature" className={className} />;
  if (state !== 'ok' || !data) return null;

  const { content } = data;
  const optionEntries = Object.entries(content.options ?? {}).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className={cn('space-y-3', className)} data-testid="rich-explanation">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-foreground">
          <ClipboardList className="h-4 w-4 text-brand dark:text-primary" /> Detailed solution
        </span>
        {data.verified ? (
          <Badge tone="success" icon={<BadgeCheck className="h-3 w-3" />}>Verified against the official key</Badge>
        ) : data.underReview ? (
          <Badge tone="warning" icon={<ShieldAlert className="h-3 w-3" />}>Under review</Badge>
        ) : (
          <Badge tone="neutral">Not yet verified</Badge>
        )}
      </div>

      {data.underReview ? (
        <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[12.5px] text-muted-foreground">
          This solution is being re-checked against the official key or the original paper. Treat it as a study aid until it is marked verified.
        </p>
      ) : null}

      {content.sections.map((s) => {
        const Icon = ICONS[s.key] ?? Lightbulb;
        const isFinal = s.key === 'final';
        return (
          <section key={s.key} className={cn('rounded-xl border px-4 py-3', isFinal ? 'border-success/30 bg-success/8' : 'border-border bg-card/60')}>
            <h3 className="mb-1.5 flex items-center gap-2 text-[13.5px] font-bold text-foreground">
              <Icon className={cn('h-4 w-4', isFinal ? 'text-success' : 'text-brand dark:text-primary')} /> {s.title}
            </h3>
            <Markdown text={s.body} />
          </section>
        );
      })}

      {optionEntries.length > 0 ? (
        <section className="rounded-xl border border-border bg-card/60 px-4 py-3">
          <h3 className="mb-2 flex items-center gap-2 text-[13.5px] font-bold text-foreground">
            <ListChecks className="h-4 w-4 text-brand dark:text-primary" /> Every option explained
          </h3>
          <ul className="space-y-2.5">
            {optionEntries.map(([label, o]) => (
              <li key={label} className={cn('rounded-lg border px-3 py-2.5', o.verdict === 'correct' ? 'border-success/35 bg-success/8' : 'border-border bg-surface/50')}>
                <div className="mb-1 flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-secondary font-mono text-[12px] font-bold">{label}</span>
                  {o.verdict === 'correct' ? (
                    <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-success"><CheckCircle2 className="h-4 w-4" /> Correct</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-destructive"><XCircle className="h-4 w-4" /> Incorrect</span>
                  )}
                </div>
                <Markdown text={o.body} />
              </li>
            ))}
          </ul>
        </section>
      ) : data.optionsLocked ? (
        <PremiumLock compact title="The reasoning for every option is a Premium feature" />
      ) : null}
    </div>
  );
}
