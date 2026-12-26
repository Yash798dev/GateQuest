// Evaluation engine - server-side answer grading for MCQ, MSQ and NAT.
// Kept separate from API handlers so it can be unit-tested in isolation.
//
// Marking scheme (GATE CS 2021-2026):
//  - MCQ: +marks when correct; -1/3 (1 mark) or -2/3 (2 marks) when incorrect.
//  - MSQ: +marks when the selected set exactly matches an accepted key set; no negative marking.
//  - NAT: +marks when the numeric answer lies in an accepted value/range; no negative marking.
//  - MTA (Marks To All): every non-empty attempt is awarded full marks.
//  - Unattempted answers always score 0.

export type QuestionType = 'MCQ' | 'MSQ' | 'NAT';
export type EvalStatus = 'correct' | 'incorrect' | 'unattempted';

export interface EvalResult {
  isCorrect: boolean;
  status: EvalStatus;
  marksObtained: number;
  correctAnswers: string[];
  mta: boolean;
  verificationNote: string | null;
}

interface DecimalValue {
  negative: boolean;
  digits: bigint;
  scale: number;
}

function parseDecimal(raw: string): DecimalValue | null {
  const s = raw.trim();
  const match = s.match(/^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/);
  if (!match) return null;
  const negative = match[1] === '-';
  const mantissa = match[2];
  const exponent = match[3] ? parseInt(match[3], 10) : 0;
  const [intPart, fracPart = ''] = mantissa.split('.');
  let scale = fracPart.length - exponent;
  let digitsStr = (intPart || '0') + fracPart;
  if (scale < 0) {
    digitsStr += '0'.repeat(-scale);
    scale = 0;
  }
  const digits = BigInt(digitsStr.replace(/^0+(?=\d)/, '') || '0');
  return { negative: digits === BigInt(0) ? false : negative, digits, scale };
}

function compareDecimal(a: DecimalValue, b: DecimalValue): number {
  const scale = Math.max(a.scale, b.scale);
  const av = (a.negative ? -BigInt(1) : BigInt(1)) * a.digits * BigInt(10) ** BigInt(scale - a.scale);
  const bv = (b.negative ? -BigInt(1) : BigInt(1)) * b.digits * BigInt(10) ** BigInt(scale - b.scale);
  if (av < bv) return -1;
  if (av > bv) return 1;
  return 0;
}

function parseRange(candidate: string): { min: DecimalValue; max: DecimalValue } | null {
  const s = candidate.trim();
  // Values may be negative, e.g. "-7.75--7.75" or "-0.5-0.2".
  const match = s.match(
    /^(-?(?:\d+(?:\.\d+)?)(?:[eE][+-]?\d+)?)\s*-\s*(-?(?:\d+(?:\.\d+)?)(?:[eE][+-]?\d+)?)$/
  );
  if (!match) return null;
  const a = parseDecimal(match[1]);
  const b = parseDecimal(match[2]);
  if (!a || !b) return null;
  return compareDecimal(a, b) <= 0 ? { min: a, max: b } : { min: b, max: a };
}

export function isEmptyAnswer(answer: unknown): boolean {
  if (answer === null || answer === undefined) return true;
  if (Array.isArray(answer)) {
    return answer.length === 0 || answer.every(a => a === null || a === undefined || String(a).trim() === '');
  }
  return String(answer).trim() === '';
}

function toAnswerList(answer: unknown): string[] {
  if (Array.isArray(answer)) return answer.map(a => String(a).trim().toUpperCase()).filter(a => a !== '');
  if (answer === null || answer === undefined) return [];
  const s = String(answer).trim();
  return s === '' ? [] : [s.toUpperCase()];
}

function evaluateNAT(userAnswers: string[], accepted: string[]): boolean {
  for (const userRaw of userAnswers) {
    const userNum = parseDecimal(userRaw);
    if (!userNum) continue;

    for (const keyRaw of accepted) {
      const key = keyRaw.trim();
      if (!key) continue;
      const range = parseRange(key);
      if (range) {
        if (compareDecimal(userNum, range.min) >= 0 && compareDecimal(userNum, range.max) <= 0) return true;
        continue;
      }
      const keyNum = parseDecimal(key);
      if (keyNum && compareDecimal(userNum, keyNum) === 0) return true;
    }
  }
  return false;
}

function sameSet(user: string[], key: string[]): boolean {
  const userSet = new Set(user);
  const keySet = new Set(key);
  if (keySet.size === 0 || userSet.size !== keySet.size) return false;
  for (const a of keySet) if (!userSet.has(a)) return false;
  return true;
}

function verificationMessage(status?: string): string | null {
  if (!status) return null;
  if (status.includes('conflict')) {
    return 'Data-integrity flag: the source answer key conflicts with an independent calculation. Grading follows the official key pending review.';
  }
  if (status.includes('requires_visual_or_specialist_review')) {
    return 'The source explanation is flagged as requiring visual or specialist review.';
  }
  if (status.includes('mta')) {
    return 'Official key note: Marks To All (MTA) for this question.';
  }
  return null;
}

export function evaluateAnswer(params: {
  type: QuestionType | string;
  marks: number;
  answer: unknown;
  correctAnswers: string[];
  alternateAnswers?: string[];
  verificationStatus?: string;
}): EvalResult {
  const { type, marks, answer, correctAnswers, alternateAnswers = [], verificationStatus } = params;
  const primary = correctAnswers.map(a => a.trim());
  const alternates = alternateAnswers.map(a => a.trim()).filter(Boolean);
  const mta = primary.some(a => a.toUpperCase() === 'MTA');
  const verificationNote = verificationMessage(verificationStatus);

  if (isEmptyAnswer(answer)) {
    return { isCorrect: false, status: 'unattempted', marksObtained: 0, correctAnswers: primary, mta, verificationNote };
  }

  if (mta) {
    return { isCorrect: true, status: 'correct', marksObtained: marks, correctAnswers: primary, mta: true, verificationNote };
  }

  const userAnswers = toAnswerList(answer);
  let isCorrect = false;

  if (type === 'NAT') {
    isCorrect = evaluateNAT(userAnswers.map(a => a), [...primary, ...alternates]);
  } else if (type === 'MSQ') {
    isCorrect =
      sameSet(userAnswers, primary) || (alternates.length > 0 && sameSet(userAnswers, alternates));
  } else {
    // MCQ: exactly one selection, matching the official key or an alternate accepted key.
    const accepted = new Set([...primary, ...alternates].map(a => a.toUpperCase()));
    isCorrect = userAnswers.length === 1 && accepted.has(userAnswers[0]);
  }

  let marksObtained = 0;
  if (isCorrect) {
    marksObtained = marks;
  } else if (type === 'MCQ') {
    marksObtained = -Math.round((marks / 3) * 1000) / 1000;
  }

  return {
    isCorrect,
    status: isCorrect ? 'correct' : 'incorrect',
    marksObtained,
    correctAnswers: primary,
    mta: false,
    verificationNote,
  };
}

/** Gives the UI a readable list of accepted answers (primary + alternates). */
export function acceptedAnswerList(primary: string[], alternates: string[] = []): string[] {
  return Array.from(new Set([...primary, ...alternates]));
}
