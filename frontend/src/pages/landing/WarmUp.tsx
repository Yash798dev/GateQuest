import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'framer-motion';
import { ArrowRight, Check, RotateCcw, X, Zap } from 'lucide-react';
import { cn } from '../../utils/cn';

/** Short practice questions written for this page. They are not from any GATE paper. */
const QUESTIONS = {
  CS: [
    { q: 'Breadth-first search picks the next vertex to visit using which data structure?', options: ['Stack', 'Queue', 'Max-heap', 'Hash table'], answer: 1, why: 'A queue serves vertices first-in, first-out, so nearer levels are finished first.' },
    { q: 'At most how many comparisons does binary search need on 1,000 sorted keys?', options: ['10', '32', '500', '1,000'], answer: 0, why: 'Each comparison halves the range, and 2¹⁰ = 1,024 ≥ 1,000.' }
  ],
  ECE: [
    { q: 'A signal is band-limited to 4 kHz. What is its Nyquist sampling rate?', options: ['2 kHz', '4 kHz', '8 kHz', '16 kHz'], answer: 2, why: 'The Nyquist rate is twice the highest frequency present.' },
    { q: 'In an ideal op-amp with negative feedback, the voltage between the two inputs is', options: ['the supply voltage', 'zero', 'equal to the output', 'infinite'], answer: 1, why: 'Infinite open-loop gain forces the inputs to the same potential (virtual short).' }
  ]
} as const;

type Branch = keyof typeof QUESTIONS;

export function WarmUp({ signedIn }: { signedIn: boolean }) {
  const [branch, setBranch] = useState<Branch>('CS');
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  // The card leans toward the pointer.
  const rotateX = useSpring(useMotionValue(0), { stiffness: 160, damping: 18 });
  const rotateY = useSpring(useMotionValue(0), { stiffness: 160, damping: 18 });

  const item = QUESTIONS[branch][index];
  const right = picked === item.answer;

  const reset = (nextBranch: Branch, nextIndex: number) => {
    setBranch(nextBranch);
    setIndex(nextIndex);
    setPicked(null);
  };

  return (
    <div style={{ perspective: 1100 }}>
      <motion.div
        style={{ rotateX, rotateY, transformStyle: 'preserve-3d' }}
        onPointerMove={(e) => {
          if (e.pointerType !== 'mouse') return;
          const box = e.currentTarget.getBoundingClientRect();
          rotateY.set(((e.clientX - box.left) / box.width - 0.5) * 7);
          rotateX.set(-((e.clientY - box.top) / box.height - 0.5) * 7);
        }}
        onPointerLeave={() => {
          rotateX.set(0);
          rotateY.set(0);
        }}
        className="glow-border relative rounded-[28px] p-[1.5px]"
        data-testid="warm-up"
      >
        <div className="rounded-[27px] bg-card p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.18em] text-brand dark:text-primary">
              <Zap className="h-4 w-4" /> Warm-up · try it now
            </p>
            <div className="flex rounded-full border border-border p-0.5" role="group" aria-label="Branch">
              {(Object.keys(QUESTIONS) as Branch[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={branch === key}
                  onClick={() => reset(key, 0)}
                  className={cn('rounded-full px-3 py-1 text-[12px] font-semibold transition-colors', branch === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div key={`${branch}-${index}`} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }}>
              <p className="mt-4 min-h-[3.5rem] font-display text-xl font-semibold leading-snug text-foreground sm:text-[1.4rem]">{item.q}</p>
              <div className="mt-4 space-y-2.5">
                {item.options.map((option, i) => {
                  const isAnswer = picked !== null && i === item.answer;
                  const isWrong = picked === i && !right;
                  return (
                    <button
                      key={option}
                      type="button"
                      disabled={picked !== null}
                      onClick={() => setPicked(i)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left text-[14.5px] font-medium transition-all',
                        picked === null && 'border-border hover:translate-x-1 hover:border-primary/70 hover:bg-primary/5',
                        picked !== null && !isAnswer && !isWrong && 'border-border opacity-50',
                        isAnswer && 'anim-right border-success bg-success/15',
                        isWrong && 'anim-wrong border-destructive bg-destructive/15'
                      )}
                    >
                      <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[12px] font-bold', isAnswer ? 'border-success bg-success text-success-foreground' : isWrong ? 'border-destructive bg-destructive text-destructive-foreground' : 'border-border')}>
                        {isAnswer ? <Check className="h-4 w-4" /> : isWrong ? <X className="h-4 w-4" /> : String.fromCharCode(65 + i)}
                      </span>
                      {option}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </AnimatePresence>

          <div className="mt-4 min-h-[5.5rem]" aria-live="polite">
            {picked === null ? (
              <p className="text-[13px] text-muted-foreground">Pick an option. No account needed.</p>
            ) : (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                <p className="text-[13.5px] leading-6 text-muted-foreground">
                  <b className={right ? 'text-success' : 'text-destructive'}>{right ? 'Correct! ' : 'Not quite. '}</b>
                  {item.why}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <button type="button" onClick={() => reset(branch, (index + 1) % QUESTIONS[branch].length)} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground hover:underline">
                    <RotateCcw className="h-3.5 w-3.5" /> Another one
                  </button>
                  <Link to={signedIn ? '/app/practice' : '/register'} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand hover:underline dark:text-primary">
                    Solve real past papers <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </motion.div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
