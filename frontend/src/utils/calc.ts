/**
 * Small, dependency-free scientific calculator engine for the GATE-style exam
 * runner. It only understands the tokens the on-screen calculator can insert,
 * evaluates them with a recursive-descent parser (no eval), and reports
 * "Math ERROR" / "Syntax ERROR" separately so the LCD can mirror a real Casio.
 */

export type AngleMode = 'DEG' | 'RAD';

export class CalcError extends Error {
  code: 'syntax' | 'math';
  constructor(code: 'syntax' | 'math', message?: string) {
    super(message ?? (code === 'math' ? 'Math ERROR' : 'Syntax ERROR'));
    this.code = code;
  }
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'const'; name: 'π' | 'e' }
  | { type: 'func'; name: 'sin' | 'cos' | 'tan' | 'asin' | 'acos' | 'atan' | 'log' | 'ln' | 'sqrt' }
  | { type: 'op'; value: '+' | '-' | '×' | '÷' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'postfix'; value: '!' | '%' | '²' | '⁻¹' };

const FUNC_NAMES: Array<[string, Extract<Token, { type: 'func' }>['name']]> = [
  ['sin⁻¹', 'asin'],
  ['cos⁻¹', 'acos'],
  ['tan⁻¹', 'atan'],
  ['sin', 'sin'],
  ['cos', 'cos'],
  ['tan', 'tan'],
  ['log', 'log'],
  ['ln', 'ln'],
  ['√', 'sqrt'],
  ['asin', 'asin'],
  ['acos', 'acos'],
  ['atan', 'atan'],
  ['sqrt', 'sqrt']
];

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const rest = input.slice(i);
    const ch = input[i];

    if (ch === ' ' || ch === ',') {
      i += 1;
      continue;
    }

    // Functions (longest names first). The opening bracket stays a normal token
    // so nested brackets are balanced correctly by the parser.
    const fn = FUNC_NAMES.find(([text]) => rest.startsWith(text));
    if (fn) {
      tokens.push({ type: 'func', name: fn[1] });
      i += fn[0].length;
      continue;
    }

    // Numbers: digits with optional decimal point (also ".5").
    if (/[0-9.]/.test(ch)) {
      const match = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
      if (!match) throw new CalcError('syntax');
      const value = Number(match[0]);
      if (!Number.isFinite(value)) throw new CalcError('syntax');
      tokens.push({ type: 'num', value });
      i += match[0].length;
      continue;
    }

    if (ch === 'π' || ch === 'e') {
      tokens.push({ type: 'const', name: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '×' || ch === '*') {
      tokens.push({ type: 'op', value: '×' });
      i += 1;
      continue;
    }
    if (ch === '÷' || ch === '/') {
      tokens.push({ type: 'op', value: '÷' });
      i += 1;
      continue;
    }
    if (ch === '!') {
      tokens.push({ type: 'postfix', value: '!' });
      i += 1;
      continue;
    }
    if (ch === '%') {
      tokens.push({ type: 'postfix', value: '%' });
      i += 1;
      continue;
    }
    if (rest.startsWith('²')) {
      tokens.push({ type: 'postfix', value: '²' });
      i += 1;
      continue;
    }
    if (rest.startsWith('⁻¹')) {
      tokens.push({ type: 'postfix', value: '⁻¹' });
      i += 2;
      continue;
    }
    throw new CalcError('syntax');
  }
  return tokens;
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) throw new CalcError('math');
  let out = 1;
  for (let k = 2; k <= n; k += 1) out *= k;
  return out;
}

/** Append the closing brackets the user left implicit (e.g. "sin(30" → "sin(30)"). */
export function balanceExpression(input: string): string {
  let depth = 0;
  for (const ch of input) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
  }
  return input + ')'.repeat(depth);
}

function normalizeZero(value: number): number {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

/**
 * Evaluate a calculator expression. Throws CalcError with code 'syntax' or
 * 'math' when the input is malformed or outside the real-number domain.
 */
export function evaluateExpression(raw: string, mode: AngleMode = 'DEG'): number {
  const input = balanceExpression(raw.trim());
  if (!input) throw new CalcError('syntax');
  const tokens = tokenize(input);
  if (tokens.length === 0) throw new CalcError('syntax');

  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const next = (): Token | undefined => tokens[pos++];
  const toRad = (v: number) => (mode === 'DEG' ? (v * Math.PI) / 180 : v);
  const fromRad = (v: number) => (mode === 'DEG' ? (v * 180) / Math.PI : v);
  const startsPrimary = (t: Token | undefined): boolean =>
    Boolean(t && (t.type === 'num' || t.type === 'const' || t.type === 'func' || t.type === 'lparen'));

  const applyFunction = (name: Extract<Token, { type: 'func' }>['name'], arg: number): number => {
    switch (name) {
      case 'sin': {
        if (mode === 'DEG' && Math.abs(arg % 360) === 180) return 0;
        return normalizeZero(Math.sin(toRad(arg)));
      }
      case 'cos': {
        if (mode === 'DEG') {
          const mod = Math.abs(arg % 360);
          if (mod === 90 || mod === 270) return 0;
        }
        return normalizeZero(Math.cos(toRad(arg)));
      }
      case 'tan': {
        if (mode === 'DEG') {
          const mod = Math.abs(arg % 180);
          if (Math.abs(mod - 90) < 1e-9) throw new CalcError('math');
        } else if (Math.abs(Math.cos(arg)) < 1e-12) {
          throw new CalcError('math');
        }
        return normalizeZero(Math.tan(toRad(arg)));
      }
      case 'asin':
        if (arg < -1 || arg > 1) throw new CalcError('math');
        return fromRad(Math.asin(arg));
      case 'acos':
        if (arg < -1 || arg > 1) throw new CalcError('math');
        return fromRad(Math.acos(arg));
      case 'atan':
        return fromRad(Math.atan(arg));
      case 'log':
        if (arg <= 0) throw new CalcError('math');
        return normalizeZero(Math.log10(arg));
      case 'ln':
        if (arg <= 0) throw new CalcError('math');
        return normalizeZero(Math.log(arg));
      case 'sqrt':
        if (arg < 0) throw new CalcError('math');
        return Math.sqrt(arg);
    }
  };

  const parseExpression = (): number => {
    let value = parseTerm();
    for (;;) {
      const t = peek();
      if (t && t.type === 'op' && (t.value === '+' || t.value === '-')) {
        pos += 1;
        const rhs = parseTerm();
        value = t.value === '+' ? value + rhs : value - rhs;
      } else {
        return value;
      }
    }
  };

  const parseTerm = (): number => {
    let value = parseUnary();
    for (;;) {
      const t = peek();
      if (t && t.type === 'op' && (t.value === '×' || t.value === '÷')) {
        pos += 1;
        const rhs = parseUnary();
        if (t.value === '×') value *= rhs;
        else {
          if (rhs === 0) throw new CalcError('math');
          value /= rhs;
        }
      } else if (startsPrimary(t)) {
        // Implicit multiplication: 2π, 3(4+1), 2sin(30)
        const rhs = parseUnary();
        value *= rhs;
      } else {
        return value;
      }
    }
  };

  const parseUnary = (): number => {
    const t = peek();
    if (t && t.type === 'op' && (t.value === '+' || t.value === '-')) {
      pos += 1;
      const operand = parseUnary();
      return t.value === '-' ? -operand : operand;
    }
    return parsePower();
  };

  const parsePower = (): number => {
    const base = parsePostfix();
    const t = peek();
    if (t && t.type === 'op' && t.value === '^') {
      pos += 1;
      const exponent = parseUnary();
      const out = Math.pow(base, exponent);
      if (Number.isNaN(out)) throw new CalcError('math');
      return out;
    }
    return base;
  };

  const parsePostfix = (): number => {
    let value = parsePrimary();
    for (;;) {
      const t = peek();
      if (t && t.type === 'postfix') {
        pos += 1;
        if (t.value === '!') value = factorial(value);
        else if (t.value === '%') value /= 100;
        else if (t.value === '²') value *= value;
        else if (t.value === '⁻¹') {
          if (value === 0) throw new CalcError('math');
          value = 1 / value;
        }
      } else {
        return value;
      }
    }
  };

  const parsePrimary = (): number => {
    const t = next();
    if (!t) throw new CalcError('syntax');
    if (t.type === 'num') return t.value;
    if (t.type === 'const') return t.name === 'π' ? Math.PI : Math.E;
    if (t.type === 'lparen') {
      const value = parseExpression();
      const close = next();
      if (!close || close.type !== 'rparen') throw new CalcError('syntax');
      return value;
    }
    if (t.type === 'func') {
      let arg: number;
      if (peek()?.type === 'lparen') {
        pos += 1;
        arg = parseExpression();
        const close = next();
        if (!close || close.type !== 'rparen') throw new CalcError('syntax');
      } else {
        // e.g. "sin30" or "√9"
        arg = parseUnary();
      }
      return applyFunction(t.name, arg);
    }
    throw new CalcError('syntax');
  };

  const result = parseExpression();
  if (pos !== tokens.length) throw new CalcError('syntax');
  if (!Number.isFinite(result)) throw new CalcError('math');
  return normalizeZero(result);
}

/** Format a result the way a calculator LCD would: up to 12 significant digits, no floating-point noise. */
export function formatCalcNumber(value: number): string {
  if (!Number.isFinite(value)) return 'Math ERROR';
  const cleaned = Number(value.toPrecision(12));
  const abs = Math.abs(cleaned);
  if (cleaned === 0) return '0';
  if (abs >= 1e12 || abs < 1e-9) {
    return cleaned
      .toExponential(8)
      .replace(/(\.\d*?)0+e/, '$1e')
      .replace(/\.e/, 'e');
  }
  return String(cleaned);
}

/** Remove the last inserted calculator token (handles multi-character keys). */
export function deleteLastToken(expr: string): string {
  const suffixes = ['sin⁻¹(', 'cos⁻¹(', 'tan⁻¹(', 'sin(', 'cos(', 'tan(', 'log(', 'ln(', '√(', '⁻¹'];
  for (const suffix of suffixes) {
    if (expr.endsWith(suffix)) return expr.slice(0, -suffix.length);
  }
  return expr.slice(0, -1);
}
