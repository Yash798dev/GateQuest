import type { ReactNode } from 'react';
import { cn } from '../../utils/cn';

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'brand',
  className,
  trend
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'violet';
  className?: string;
  trend?: ReactNode;
}) {
  const tones = {
    brand: 'bg-primary/12 text-brand dark:text-primary',
    success: 'bg-success/12 text-success',
    warning: 'bg-warning/12 text-warning',
    danger: 'bg-destructive/12 text-destructive',
    info: 'bg-info/12 text-info',
    violet: 'bg-violet/12 text-violet'
  } as const;

  return (
    <div className={cn('card card-hover group relative overflow-hidden p-4 sm:p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums leading-tight tracking-tight text-foreground">{value}</p>
          {hint ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{hint}</p> : null}
        </div>
        {icon ? (
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110', tones[tone])}>{icon}</span>
        ) : null}
      </div>
      {trend ? <div className="mt-3">{trend}</div> : null}
    </div>
  );
}
