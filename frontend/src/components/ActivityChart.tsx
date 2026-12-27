import { useState } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../utils/cn';

export interface ActivityDay {
  date: string;
  attempts: number;
  correct: number;
}

const dayOf = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** Questions solved per day, one bar each. Single series, so no legend. */
export function ActivityChart({ days }: { days: ActivityDay[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.attempts));
  const total = days.reduce((sum, d) => sum + d.attempts, 0);
  const shown = days[hover ?? days.length - 1];

  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2" aria-live="polite">
        <span className="text-[12.5px] text-muted-foreground">
          <span className="font-display text-2xl font-bold text-foreground">{total}</span> answers in {days.length} days
        </span>
        <span className="text-[11.5px] tabular-nums text-muted-foreground">
          {dayOf(shown.date, { day: 'numeric', month: 'short' })}: <span className="font-semibold text-foreground">{shown.attempts}</span> answered,{' '}
          {shown.correct} correct
        </span>
      </figcaption>

      <div className="mt-3 flex h-32 items-end gap-0.5 border-b border-border" onMouseLeave={() => setHover(null)}>
        {days.map((day, i) => (
          <button
            key={day.date}
            type="button"
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            aria-label={`${dayOf(day.date, { day: 'numeric', month: 'long' })}: ${day.attempts} answered, ${day.correct} correct`}
            className="flex h-full flex-1 items-end justify-center"
          >
            <motion.span
              initial={{ height: 0 }}
              animate={{ height: day.attempts ? `${Math.max(6, (day.attempts / max) * 100)}%` : '3px' }}
              transition={{ delay: i * 0.03, type: 'spring', stiffness: 140, damping: 18 }}
              className={cn(
                'block w-full max-w-[1.5rem] rounded-t',
                day.attempts ? 'bg-brand dark:bg-primary' : 'bg-secondary',
                hover !== null && hover !== i && 'opacity-45'
              )}
            />
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-0.5 text-center text-[9.5px] text-muted-foreground" aria-hidden>
        {days.map((day, i) => (
          <span key={day.date} className={cn('flex-1', i === days.length - 1 && 'font-bold text-foreground')}>
            {dayOf(day.date, { weekday: 'narrow' })}
          </span>
        ))}
      </div>
    </figure>
  );
}
