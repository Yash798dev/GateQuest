import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../utils/cn';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand' | 'violet';

const TONES: Record<BadgeTone, string> = {
  neutral: 'border-border bg-secondary/70 text-muted-foreground',
  success: 'border-success/25 bg-success/12 text-success',
  warning: 'border-warning/30 bg-warning/12 text-warning',
  danger: 'border-destructive/30 bg-destructive/12 text-destructive',
  info: 'border-info/30 bg-info/12 text-info',
  brand: 'border-primary/30 bg-primary/12 text-brand dark:text-primary',
  violet: 'border-violet/30 bg-violet/12 text-violet'
};

export function Badge({
  tone = 'neutral',
  className,
  children,
  icon
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-display text-2xs font-semibold leading-5',
        TONES[tone],
        className
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export function Dot({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn('inline-block h-1.5 w-1.5 rounded-full bg-current', className)} {...props} />;
}
