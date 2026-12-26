import type { ReactNode } from 'react';
import { cn } from '../../utils/cn';

export function ProgressBar({
  value,
  max = 100,
  className,
  barClassName,
  tone = 'brand',
  showLabel,
  label
}: {
  value: number;
  max?: number;
  className?: string;
  barClassName?: string;
  tone?: 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'violet';
  showLabel?: boolean;
  label?: ReactNode;
}) {
  const safeMax = max > 0 ? max : 1;
  const percent = Math.max(0, Math.min(100, (value / safeMax) * 100));
  const tones = {
    brand: 'bg-primary',
    success: 'bg-success',
    warning: 'bg-warning',
    danger: 'bg-destructive',
    info: 'bg-info',
    violet: 'bg-violet'
  } as const;
  return (
    <div className={cn('w-full', className)}>
      {showLabel || label ? (
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
          <span>{label}</span>
          {showLabel ? <span className="tabular-nums">{Math.round(percent)}%</span> : null}
        </div>
      ) : null}
      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
        <div
          className={cn('h-full rounded-full transition-[width] duration-500 ease-out', tones[tone], barClassName)}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export function Ring({
  value,
  max = 100,
  size = 96,
  stroke = 8,
  className,
  children,
  tone = 'brand'
}: {
  value: number;
  max?: number;
  size?: number;
  stroke?: number;
  className?: string;
  children?: ReactNode;
  tone?: 'brand' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const safeMax = max > 0 ? max : 1;
  const percent = Math.max(0, Math.min(1, value / safeMax));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const toneVar = {
    brand: 'var(--primary)',
    success: 'var(--success)',
    warning: 'var(--warning)',
    danger: 'var(--destructive)',
    info: 'var(--info)'
  }[tone];

  return (
    <div className={cn('relative inline-flex items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="hsl(var(--secondary))" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`hsl(${toneVar})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - percent)}
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.16,1,0.3,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}
