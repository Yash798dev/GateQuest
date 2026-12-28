import { useId, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../utils/cn';

export interface TabItem<T extends string = string> {
  value: T;
  label: ReactNode;
  count?: number;
  icon?: ReactNode;
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
  size = 'md',
  fullWidth
}: {
  tabs: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}) {
  const pillId = useId();
  return (
    <div
      role="tablist"
      className={cn(
        'no-scrollbar flex items-center gap-1 overflow-x-auto rounded-xl border border-border bg-surface/70 p-1',
        fullWidth && 'w-full',
        className
      )}
    >
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={cn(
              'relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-display font-semibold transition-colors',
              size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
              fullWidth && 'flex-1',
              active ? 'text-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
            )}
          >
            {active ? (
              <motion.span
                layoutId={pillId}
                className="absolute inset-0 rounded-lg bg-card shadow-sm ring-1 ring-border"
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            ) : null}
            {tab.icon ? <span className="relative">{tab.icon}</span> : null}
            <span className="relative">{tab.label}</span>
            {typeof tab.count === 'number' ? (
              <span
                className={cn(
                  'relative rounded-full px-1.5 py-0.5 text-2xs font-semibold tabular-nums',
                  active ? 'bg-primary/15 text-brand dark:text-primary' : 'bg-secondary text-muted-foreground'
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
