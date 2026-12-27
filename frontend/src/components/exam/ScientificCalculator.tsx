import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { GripHorizontal, RotateCcw, X } from 'lucide-react';
import { CalcError, deleteLastToken, evaluateExpression, formatCalcNumber, type AngleMode } from '../../utils/calc';
import { cn } from '../../utils/cn';

type KeyKind = 'digit' | 'op' | 'func' | 'const' | 'paren' | 'postfix' | 'equals' | 'clear' | 'del' | 'sign' | 'memory';

interface CalcKey {
  label: string;
  kind: KeyKind;
  token?: string;
  title?: string;
  variant?: 'fn' | 'num' | 'op' | 'danger' | 'equals' | 'mem';
  wide?: boolean;
}

const KEYS: CalcKey[] = [
  { label: 'sin', token: 'sin(', kind: 'func', title: 'Sine' },
  { label: 'cos', token: 'cos(', kind: 'func', title: 'Cosine' },
  { label: 'tan', token: 'tan(', kind: 'func', title: 'Tangent' },
  { label: '(', token: '(', kind: 'paren', title: 'Open bracket' },
  { label: ')', token: ')', kind: 'paren', title: 'Close bracket' },

  { label: 'sin⁻¹', token: 'sin⁻¹(', kind: 'func', title: 'Inverse sine' },
  { label: 'cos⁻¹', token: 'cos⁻¹(', kind: 'func', title: 'Inverse cosine' },
  { label: 'tan⁻¹', token: 'tan⁻¹(', kind: 'func', title: 'Inverse tangent' },
  { label: 'π', token: 'π', kind: 'const', title: 'Pi' },
  { label: 'e', token: 'e', kind: 'const', title: "Euler's number" },

  { label: 'x²', token: '²', kind: 'postfix', title: 'Square' },
  { label: 'xʸ', token: '^', kind: 'op', title: 'Power' },
  { label: '√', token: '√(', kind: 'func', title: 'Square root' },
  { label: 'log', token: 'log(', kind: 'func', title: 'Logarithm base 10' },
  { label: 'ln', token: 'ln(', kind: 'func', title: 'Natural logarithm' },

  { label: 'n!', token: '!', kind: 'postfix', title: 'Factorial' },
  { label: '1/x', token: '⁻¹', kind: 'postfix', title: 'Reciprocal' },
  { label: '%', token: '%', kind: 'postfix', title: 'Percent' },
  { label: 'MC', kind: 'memory', token: 'mc', variant: 'mem', title: 'Memory clear' },
  { label: 'MR', kind: 'memory', token: 'mr', variant: 'mem', title: 'Memory recall' },

  { label: '7', token: '7', kind: 'digit', variant: 'num' },
  { label: '8', token: '8', kind: 'digit', variant: 'num' },
  { label: '9', token: '9', kind: 'digit', variant: 'num' },
  { label: '÷', token: '÷', kind: 'op', variant: 'op', title: 'Divide' },
  { label: 'M+', kind: 'memory', token: 'm+', variant: 'mem', title: 'Memory add' },

  { label: '4', token: '4', kind: 'digit', variant: 'num' },
  { label: '5', token: '5', kind: 'digit', variant: 'num' },
  { label: '6', token: '6', kind: 'digit', variant: 'num' },
  { label: '×', token: '×', kind: 'op', variant: 'op', title: 'Multiply' },
  { label: 'DEL', kind: 'del', variant: 'danger', title: 'Delete last entry' },

  { label: '1', token: '1', kind: 'digit', variant: 'num' },
  { label: '2', token: '2', kind: 'digit', variant: 'num' },
  { label: '3', token: '3', kind: 'digit', variant: 'num' },
  { label: '−', token: '-', kind: 'op', variant: 'op', title: 'Minus' },
  { label: 'AC', kind: 'clear', variant: 'danger', title: 'All clear' },

  { label: '0', token: '0', kind: 'digit', variant: 'num' },
  { label: '.', token: '.', kind: 'digit', variant: 'num', title: 'Decimal point' },
  { label: '+/−', kind: 'sign', variant: 'fn', title: 'Change sign' },
  { label: '+', token: '+', kind: 'op', variant: 'op', title: 'Plus' },
  { label: '=', kind: 'equals', variant: 'equals', title: 'Evaluate' }
];

const KEY_STYLES: Record<NonNullable<CalcKey['variant']> | 'default', string> = {
  default: 'bg-neutral-800 text-neutral-100 hover:bg-neutral-700',
  fn: 'bg-neutral-800 text-neutral-100 hover:bg-neutral-700 text-[11px]',
  num: 'bg-neutral-700 text-white hover:bg-neutral-600 text-[15px] font-semibold',
  op: 'bg-neutral-800 text-[#FFE45C] hover:bg-neutral-700 text-[17px] font-bold',
  mem: 'bg-neutral-900 text-neutral-300 hover:bg-neutral-800 text-[11px] ring-1 ring-inset ring-neutral-700',
  danger: 'bg-neutral-800 text-neutral-200 hover:bg-neutral-700 text-[11px] font-semibold',
  equals: 'bg-[#FFE45C] text-black hover:bg-[#FFEE8A] text-[18px] font-extrabold'
};

/**
 * Casio-style on-screen scientific calculator for the exam runner. Purely
 * client-side: nothing here talks to the network or changes exam answers.
 */
export function ScientificCalculator({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [expr, setExpr] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<AngleMode>('DEG');
  const [memory, setMemory] = useState(0);
  const [justEvaluated, setJustEvaluated] = useState(false);

  // ---- Moving: drag any part that is not a button, or double-click to pick it up and click to drop it.
  // `pos === null` means the default bottom-right dock. ----
  const panelRef = useRef<HTMLDivElement>(null);
  const dragOffset = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [following, setFollowing] = useState(false);

  /** Keeps the whole panel inside the visible window. */
  const clampToViewport = useCallback((x: number, y: number) => {
    const el = panelRef.current;
    const width = el?.offsetWidth ?? 340;
    const height = el?.offsetHeight ?? 480;
    return {
      x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - width)),
      y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - height))
    };
  }, []);

  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return; // keys keep working
    if (following) {
      // This click drops a picked-up calculator.
      setFollowing(false);
      dragOffset.current = null;
      return;
    }
    if (event.button !== 0) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragOffset.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
    setPos({ x: rect.left, y: rect.top });
    setDragging(true);
  };
  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const offset = dragOffset.current;
    if (!offset || following) return;
    setPos(clampToViewport(event.clientX - offset.dx, event.clientY - offset.dy));
  };
  const onDragEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOffset.current || following) return;
    dragOffset.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const pickUp = (event: ReactMouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    // Touch screens have no hovering pointer to follow: they drag instead.
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragOffset.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    setPos({ x: rect.left, y: rect.top });
    setFollowing(true);
  };

  useEffect(() => {
    if (!following) return;
    const onMove = (event: PointerEvent) => {
      const offset = dragOffset.current;
      if (offset) setPos(clampToViewport(event.clientX - offset.dx, event.clientY - offset.dy));
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [following, clampToViewport]);

  // Keep it on screen when the window is resized or the phone is rotated.
  useEffect(() => {
    if (!pos) return;
    const onResize = () => setPos((current) => (current ? clampToViewport(current.x, current.y) : current));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pos, clampToViewport]);

  // Fresh calculator each time it is opened.
  useEffect(() => {
    setFollowing(false);
    setDragging(false);
    dragOffset.current = null;
    if (open) {
      setExpr('');
      setResult(null);
      setError(null);
      setJustEvaluated(false);
      setMode('DEG');
      setMemory(0);
    }
  }, [open]);

  const preview = useMemo(() => {
    if (!expr.trim() || error) return null;
    try {
      return formatCalcNumber(evaluateExpression(expr, mode));
    } catch {
      return null;
    }
  }, [expr, mode, error]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      const k = event.key;
      const stop = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (k === 'Escape') {
        stop();
        if (following) {
          setFollowing(false);
          dragOffset.current = null;
          return;
        }
        onClose();
        return;
      }
      if (k === 'Enter' || k === '=') {
        stop();
        press('equals');
        return;
      }
      if (k === 'Backspace') {
        stop();
        press('del');
        return;
      }
      if (k === 'Delete') {
        stop();
        press('clear');
        return;
      }
      if (/^[0-9.]$/.test(k)) {
        stop();
        press('digit', k);
        return;
      }
      if (k === '+') {
        stop();
        press('op', '+');
        return;
      }
      if (k === '-') {
        stop();
        press('op', '-');
        return;
      }
      if (k === '*') {
        stop();
        press('op', '×');
        return;
      }
      if (k === '/') {
        stop();
        press('op', '÷');
        return;
      }
      if (k === '^') {
        stop();
        press('op', '^');
        return;
      }
      if (k === '(' || k === ')') {
        stop();
        press('paren', k);
        return;
      }
      if (k === '!') {
        stop();
        press('postfix', '!');
        return;
      }
      if (k === '%') {
        stop();
        press('postfix', '%');
        return;
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, expr, mode, justEvaluated, result, memory, following]);

  const press = (kind: KeyKind, token = '') => {
    if (kind === 'clear') {
      setExpr('');
      setResult(null);
      setError(null);
      setJustEvaluated(false);
      return;
    }
    if (kind === 'del') {
      if (justEvaluated) return;
      setExpr((current) => deleteLastToken(current));
      setResult(null);
      setError(null);
      return;
    }
    if (kind === 'sign') {
      setJustEvaluated(false);
      setResult(null);
      setError(null);
      setExpr((current) => (current.startsWith('-') ? current.slice(1) : `-${current}`));
      return;
    }
    if (kind === 'memory') {
      if (token === 'mc') {
        setMemory(0);
      } else if (token === 'mr') {
        setJustEvaluated(false);
        setResult(null);
        setError(null);
        const text = formatCalcNumber(memory);
        setExpr((current) => (justEvaluated ? text : current + text));
      } else if (token === 'm+') {
        const value = justEvaluated && result ? Number(result) : Number.NaN;
        let add = value;
        if (!Number.isFinite(add)) {
          try {
            add = evaluateExpression(expr, mode);
          } catch {
            add = Number.NaN;
          }
        }
        if (Number.isFinite(add)) {
          setMemory((current) => current + add);
        } else {
          setError('Syntax ERROR');
        }
      }
      return;
    }
    if (kind === 'equals') {
      if (!expr.trim()) return;
      try {
        const value = evaluateExpression(expr, mode);
        setResult(formatCalcNumber(value));
        setError(null);
        setJustEvaluated(true);
      } catch (err) {
        setError(err instanceof CalcError ? err.message : 'Syntax ERROR');
        setResult(null);
        setJustEvaluated(false);
      }
      return;
    }

    // Any other key starts a fresh entry after "=" unless it is an operator/postfix.
    setError(null);
    setResult(null);
    if (kind === 'op') {
      if (justEvaluated) {
        const base = result ?? '0';
        setExpr(token === '-' ? `-${base}` : `${base}${token}`);
        setJustEvaluated(false);
        return;
      }
      setExpr((current) => {
        if (!current && token === '-') return '-';
        return current + token;
      });
      return;
    }
    if (kind === 'postfix') {
      if (justEvaluated) {
        setExpr(`${result ?? '0'}${token}`);
        setJustEvaluated(false);
        return;
      }
      setExpr((current) => current + token);
      return;
    }
    if (justEvaluated) {
      setExpr(token);
      setJustEvaluated(false);
      return;
    }
    setExpr((current) => current + token);
  };

  if (!open) return null;

  const display = error ?? (justEvaluated ? result ?? '' : preview ?? '');

  return (
    <div
      ref={panelRef}
      style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}
      className={cn(
        'fixed bottom-4 right-4 z-[75] w-[min(94vw,340px)] select-none overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-950 text-neutral-100 shadow-2xl shadow-black/70 sm:bottom-20',
        dragging ? 'cursor-grabbing' : following ? 'cursor-move' : 'cursor-grab',
        (dragging || following) && 'ring-2 ring-[#FFE45C]/70'
      )}
      onPointerDown={onDragStart}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
      onPointerCancel={onDragEnd}
      onDoubleClick={pickUp}
      role="dialog"
      aria-label="Scientific calculator"
      data-testid="scientific-calculator"
    >
      {/* Header strip. Dragging works anywhere outside the buttons. */}
      <div
        className="flex touch-none items-center justify-between border-b border-neutral-800 bg-neutral-900 px-3 py-2"
        title="Drag to move · double-click to pick up, click to drop"
        data-testid="calculator-drag-handle"
      >
        <div className="flex items-center gap-2">
          <GripHorizontal className="h-4 w-4 text-neutral-500" aria-hidden="true" />
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#FFE45C]">Scientific Calculator</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'DEG' ? 'RAD' : 'DEG'))}
            className="rounded-md bg-neutral-800 px-2 py-1 font-mono text-[10px] font-bold text-[#FFE45C] ring-1 ring-inset ring-neutral-700 hover:bg-neutral-700"
            title="Toggle degrees / radians"
            data-calc-key="mode"
          >
            {mode}
          </button>
          {pos ? (
            <button
              type="button"
              onClick={() => { setFollowing(false); dragOffset.current = null; setPos(null); }}
              className="rounded-md p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
              aria-label="Put the calculator back"
              title="Put back in the corner"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-neutral-400 hover:bg-neutral-800 hover:text-white"
            aria-label="Close calculator"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* LCD */}
      <div className="mx-3 mt-3 touch-none rounded-lg border-2 border-neutral-600 bg-[#e8e6da] px-3 py-2 font-mono text-neutral-900 shadow-inner">
        <div className="flex items-center justify-between text-[9px] font-bold tracking-wider text-neutral-600">
          <span>{mode}</span>
          <span>{memory !== 0 ? 'M' : ''}</span>
        </div>
        <div className="min-h-[18px] break-all text-right text-[12px] leading-5 text-neutral-700" aria-label="Calculator expression">
          {expr || '\u00a0'}
          {justEvaluated && result ? ' =' : ''}
        </div>
        <div
          className={cn(
            'truncate text-right text-[24px] font-bold leading-8 tabular-nums',
            error ? 'text-[#8a1c1c] text-[16px]' : 'text-neutral-950'
          )}
          aria-live="polite"
          data-testid="calc-display"
        >
          {display || '0'}
        </div>
      </div>

      {/* Keys */}
      <div className="grid grid-cols-5 gap-1.5 p-3">
        {KEYS.map((key) => (
          <button
            key={key.label}
            type="button"
            title={key.title ?? key.label}
            data-calc-key={key.label}
            onClick={() => press(key.kind, key.token)}
            className={cn(
              'flex h-9 items-center justify-center rounded-lg transition-colors active:scale-[0.97]',
              KEY_STYLES[key.variant ?? 'default']
            )}
          >
            {key.label}
          </button>
        ))}
      </div>
      <p className="border-t border-neutral-800 px-3 py-1.5 text-center text-[9.5px] text-neutral-500">
        {following ? 'Move the mouse, then click to drop' : 'Drag or double-click to move · type with your keyboard · Esc closes'}
      </p>
    </div>
  );
}
