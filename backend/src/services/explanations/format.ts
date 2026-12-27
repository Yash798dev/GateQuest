/**
 * Authoring format for the pre-written GATE solution book.
 *
 * Explanations are written by hand (never generated at runtime) in a plain-text format that needs no JSON
 * escaping, so LaTeX like $\frac{a}{b}$ can be typed naturally:
 *
 *   === 2016 | CS-1 | 1 | GA | 1          year | paper | session | section | question number (dataset values)
 *   status: verified                      verified | review | prepared
 *   derived: D                            my independently derived answer (letters for MCQ/MSQ, number for NAT)
 *   note: why it needs review             (required when status is review)
 *   @@ concept | Concept: ...             @@ <section-key> | <title>   followed by Markdown body
 *   @@ option A | incorrect               @@ option <label> | correct|incorrect   followed by Markdown body
 *
 * Body Markdown: paragraphs, **bold**, *italic*, `code`, lists, GFM tables, ``` code fences,
 * ```svg diagrams, and math in $...$ / $$...$$ (KaTeX).
 */

export const SECTION_ORDER = [
  'concept', 'theory', 'formulas', 'understanding', 'solution', 'derivation', 'visual', 'final', 'mistakes', 'takeaways', 'related'
] as const;
export type SectionKey = (typeof SECTION_ORDER)[number];

export type AuthoredStatus = 'verified' | 'review' | 'prepared';

export interface AuthoredSection { key: SectionKey; title: string; body: string }
export interface AuthoredOption { label: string; verdict: 'correct' | 'incorrect'; body: string }

export interface AuthoredEntry {
  year: number;
  paper: string;
  session: number;
  section: string;
  number: number;
  status: AuthoredStatus;
  derived: string;
  note: string | null;
  sections: AuthoredSection[];
  options: AuthoredOption[];
}

export interface ExplanationContent {
  v: 1;
  sections: AuthoredSection[];
  options: Record<string, { verdict: 'correct' | 'incorrect'; body: string }>;
  finalAnswer: string;
}

export const entryKey = (e: Pick<AuthoredEntry, 'year' | 'paper' | 'session' | 'section' | 'number'>) =>
  `${e.year}|${e.paper}|${e.session}|${e.section}|${e.number}`;

export class FormatError extends Error {}

export function parseAuthoredFile(text: string, fileName = 'input'): AuthoredEntry[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const entries: AuthoredEntry[] = [];
  let cur: AuthoredEntry | null = null;
  let target: { kind: 'section'; ref: AuthoredSection } | { kind: 'option'; ref: AuthoredOption } | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (target) target.ref.body = buffer.join('\n').replace(/^\n+|\s+$/g, '');
    buffer = [];
    target = null;
  };

  lines.forEach((raw, i) => {
    const where = `${fileName}:${i + 1}`;
    const line = raw;
    if (line.startsWith('=== ')) {
      flush();
      const parts = line.slice(4).split('|').map(p => p.trim());
      if (parts.length !== 5 || !Number.isInteger(Number(parts[0])) || !Number.isInteger(Number(parts[2])) || !Number.isInteger(Number(parts[4]))) {
        throw new FormatError(`${where}: header must be "=== year | paper | session | section | number"`);
      }
      cur = { year: Number(parts[0]), paper: parts[1], session: Number(parts[2]), section: parts[3], number: Number(parts[4]), status: 'prepared', derived: '', note: null, sections: [], options: [] };
      entries.push(cur);
      return;
    }
    if (!cur) {
      if (line.trim() === '' || line.startsWith('#')) return; // file-level comments
      throw new FormatError(`${where}: content before the first "=== " header`);
    }
    if (line.startsWith('@@ ')) {
      flush();
      const [head, ...titleParts] = line.slice(3).split('|');
      const words = head.trim().split(/\s+/);
      if (words[0] === 'option') {
        const verdict = titleParts.join('|').trim();
        if (!words[1] || (verdict !== 'correct' && verdict !== 'incorrect')) throw new FormatError(`${where}: use "@@ option A | correct|incorrect"`);
        const opt: AuthoredOption = { label: words[1], verdict, body: '' };
        cur.options.push(opt);
        target = { kind: 'option', ref: opt };
      } else {
        if (!(SECTION_ORDER as readonly string[]).includes(words[0])) throw new FormatError(`${where}: unknown section "${words[0]}"`);
        const sec: AuthoredSection = { key: words[0] as SectionKey, title: titleParts.join('|').trim() || words[0], body: '' };
        cur.sections.push(sec);
        target = { kind: 'section', ref: sec };
      }
      return;
    }
    if (!target) {
      const m = /^(status|derived|note):\s*(.*)$/.exec(line);
      if (m) {
        if (m[1] === 'status') {
          if (!['verified', 'review', 'prepared'].includes(m[2].trim())) throw new FormatError(`${where}: status must be verified | review | prepared`);
          cur.status = m[2].trim() as AuthoredStatus;
        } else if (m[1] === 'derived') cur.derived = m[2].trim();
        else cur.note = m[2].trim() || null;
        return;
      }
      if (line.trim() === '') return;
      throw new FormatError(`${where}: unexpected text before the first "@@" section`);
    }
    buffer.push(line);
  });
  flush();
  return entries;
}

export function toContent(entry: AuthoredEntry): ExplanationContent {
  const order = (k: string) => SECTION_ORDER.indexOf(k as SectionKey);
  const sections = [...entry.sections].sort((a, b) => order(a.key) - order(b.key));
  const options: ExplanationContent['options'] = {};
  for (const o of entry.options) options[o.label] = { verdict: o.verdict, body: o.body };
  return { v: 1, sections, options, finalAnswer: entry.derived };
}

// ---------------------------------------------------------------------------------------------
// Validation against the dataset question (answer-key agreement, completeness, quality, safety)
// ---------------------------------------------------------------------------------------------

export interface DatasetQuestion {
  year: number;
  paper: string;
  session: number;
  section: string;
  question_number: number;
  question: string;
  type: 'MCQ' | 'MSQ' | 'NAT';
  options: Record<string, string> | null;
  correct_answer: string[] | null;
  accepted_min?: number;
  accepted_max?: number;
  diagram?: unknown;
}

const GENERIC_PHRASES = [
  /does not satisfy the condition/i,
  /is incorrect because it is not correct/i,
  /this option is (in)?correct\.?$/i,
  /not the right answer\.?$/i,
  /does not match the (required|given) (condition|criteria)\.?$/i
];

export function datasetKey(q: DatasetQuestion): string {
  return entryKey({ year: q.year, paper: q.paper, session: q.session, section: q.section, number: q.question_number });
}

export function keyMatches(entry: AuthoredEntry, q: DatasetQuestion): boolean {
  if (q.type === 'NAT') {
    const v = Number(entry.derived);
    if (!Number.isFinite(v) || q.accepted_min === undefined || q.accepted_max === undefined) return false;
    return v >= q.accepted_min - 1e-9 && v <= q.accepted_max + 1e-9;
  }
  const got = entry.derived.split(/[,\s]+/).filter(Boolean).map(s => s.toUpperCase()).sort().join(',');
  const want = [...(q.correct_answer ?? [])].map(s => s.toUpperCase()).sort().join(',');
  return got === want && got !== '';
}

/** Returns a list of problems; an empty list means the entry is fit to store. */
export function validateEntry(entry: AuthoredEntry, q: DatasetQuestion | undefined): string[] {
  const p: string[] = [];
  const tag = `[${entryKey(entry)}]`;
  if (!q) return [`${tag} no matching question in the dataset`];

  const byKey = new Map<string, AuthoredSection>();
  for (const s of entry.sections) {
    if (byKey.has(s.key)) p.push(`${tag} duplicate section "${s.key}"`);
    byKey.set(s.key, s);
  }
  if (!byKey.has('concept') && !byKey.has('theory')) p.push(`${tag} needs a concept or theory section`);
  for (const [k, min] of [['understanding', 40], ['solution', 120], ['final', 3], ['takeaways', 30]] as const) {
    const s = byKey.get(k);
    if (!s) p.push(`${tag} missing "${k}" section`);
    else if (s.body.length < min) p.push(`${tag} "${k}" section is too short (${s.body.length} < ${min})`);
  }
  for (const s of entry.sections) {
    if (s.body.trim() === '') p.push(`${tag} section "${s.key}" is empty`);
    // `$` inside fenced code or inline code is literal text and must not count as a math delimiter.
    const mathOnly = s.body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]+`/g, '').replace(/\\\$/g, '');
    const dollars = (mathOnly.match(/\$/g) ?? []).length;
    if (dollars % 2 !== 0) p.push(`${tag} unbalanced $ math delimiters in "${s.key}"`);
    for (const m of s.body.matchAll(/```svg\n([\s\S]*?)```/g)) {
      const svg = m[1];
      if (!/^\s*<svg[\s>]/.test(svg) || !/<\/svg>\s*$/.test(svg)) p.push(`${tag} svg block must start with <svg and end with </svg>`);
      if (/<script|<foreignObject|\son[a-z]+\s*=|javascript:|<iframe|<image|xlink:href|href\s*=/i.test(svg)) p.push(`${tag} svg contains forbidden content`);
    }
  }

  if (!entry.derived) p.push(`${tag} missing "derived:" answer`);
  const matches = entry.derived ? keyMatches(entry, q) : false;
  if (entry.status === 'verified' && !matches) p.push(`${tag} status is verified but derived answer "${entry.derived}" does not match the official key`);
  if (entry.status === 'review' && !entry.note) p.push(`${tag} status review needs a "note:"`);

  if (q.type === 'NAT') {
    if (entry.options.length > 0) p.push(`${tag} NAT questions must not have option sections`);
    if (!Number.isFinite(Number(entry.derived))) p.push(`${tag} NAT derived answer must be a number`);
  } else {
    const labels = Object.keys(q.options ?? {});
    const correct = new Set((q.correct_answer ?? []).map(s => s.toUpperCase()));
    const seen = new Set<string>();
    for (const l of labels) {
      const o = entry.options.find(x => x.label === l);
      if (!o) { p.push(`${tag} missing explanation for option ${l}`); continue; }
      seen.add(l);
      if (o.body.length < 50) p.push(`${tag} option ${l} explanation is too short`);
      if (GENERIC_PHRASES.some(re => re.test(o.body.trim()))) p.push(`${tag} option ${l} uses a generic explanation`);
      if ((o.verdict === 'correct') !== correct.has(l)) p.push(`${tag} option ${l} verdict "${o.verdict}" contradicts the official key`);
    }
    for (const o of entry.options) if (!seen.has(o.label)) p.push(`${tag} option ${o.label} does not exist in the question`);
    const bodies = entry.options.map(o => o.body.trim());
    if (new Set(bodies).size !== bodies.length) p.push(`${tag} two options share identical text`);
  }
  return p;
}
