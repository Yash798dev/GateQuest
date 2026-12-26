import type { CSSProperties, ReactNode } from 'react';
import { AlertTriangle, Inbox, Lock, RefreshCw, Sparkles } from 'lucide-react';
import { cn } from '../../utils/cn';
import { Button } from './Button';

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={cn('skeleton', className)} style={style} />;
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('space-y-2', className)}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={cn('h-3.5', i === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}

export function CardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn('card p-5', className)}>
      <Skeleton className="h-4 w-28" />
      <Skeleton className="mt-4 h-8 w-20" />
      <SkeletonText lines={2} className="mt-4" />
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-5">
      <div>
        <Skeleton className="h-7 w-52" />
        <Skeleton className="mt-2 h-4 w-80" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-5 h-56 w-full" />
        </div>
        <CardSkeleton />
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-secondary/60 text-muted-foreground">
        {icon ?? <Inbox className="h-6 w-6" />}
      </div>
      <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
      {description ? <p className="mt-1.5 max-w-sm text-[13px] leading-6 text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'Could not load this section',
  message,
  onRetry,
  className
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-destructive/25 bg-destructive/10 text-destructive">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[13px] leading-6 text-muted-foreground">
        {message || 'Something went wrong while talking to the server. Please try again.'}
      </p>
      {onRetry ? (
        <Button variant="outline" size="sm" className="mt-5" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function LockedState({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-secondary/60 text-muted-foreground">
        <Lock className="h-6 w-6" />
      </div>
      <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[13px] leading-6 text-muted-foreground">{description}</p>
    </div>
  );
}

export function InlineNotice({
  tone = 'info',
  title,
  children,
  icon
}: {
  tone?: 'info' | 'warning' | 'success' | 'danger' | 'brand';
  title?: string;
  children: ReactNode;
  icon?: ReactNode;
}) {
  const tones = {
    info: 'border-info/25 bg-info/8 text-info',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    success: 'border-success/25 bg-success/10 text-success',
    danger: 'border-destructive/25 bg-destructive/10 text-destructive',
    brand: 'border-primary/25 bg-primary/10 text-brand dark:text-primary'
  } as const;
  return (
    <div className={cn('flex gap-3 rounded-xl border px-3.5 py-3 text-[13px] leading-6', tones[tone])}>
      <span className="mt-0.5 shrink-0">{icon ?? <Sparkles className="h-4 w-4" />}</span>
      <div className="min-w-0">
        {title ? <p className="font-semibold text-foreground">{title}</p> : null}
        <div className="text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}
