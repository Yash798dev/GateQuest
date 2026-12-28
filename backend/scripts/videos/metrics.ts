/** Quality measures from a sheet filled in by reviewers who did not approve the videos. Pure functions. */
export interface LabelledRow {
  question: string;
  position: number;
  videoId: string;
  /** yes = relevant and correct, no = not relevant, wrong = incorrect teaching. Blank = not judged. */
  reviewer1: string;
  reviewer2: string;
}

const COLUMNS = ['question', 'position', 'videoId', 'title', 'reviewer1', 'reviewer2'] as const;

const cell = (value: unknown) => {
  // A leading = + - @ would be run as a formula by spreadsheet programs.
  const text = String(value ?? '').replace(/^([=+\-@])/, "'$1");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = (rows: Array<Record<(typeof COLUMNS)[number], unknown>>) =>
  [COLUMNS.join(','), ...rows.map(r => COLUMNS.map(c => cell(r[c])).join(','))].join('\n') + '\n';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let value = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\n') {
      rows[rows.length - 1].push(value);
      value = '';
      if (ch === '\n') rows.push([]);
    } else if (ch !== '\r') value += ch;
  }
  if (value || rows[rows.length - 1].length) rows[rows.length - 1].push(value);
  return rows.filter(r => r.length);
}

export function readSheet(text: string): LabelledRow[] {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
  const at = (name: string) => header.indexOf(name);
  if (['question', 'position', 'videoId', 'reviewer1'].some(n => at(n) < 0)) throw new Error('The sheet is missing a column');
  const label = (v: string | undefined) => (v ?? '').trim().toLowerCase();
  return rows.map(r => ({
    question: r[at('question')], position: Number(r[at('position')]), videoId: r[at('videoId')],
    reviewer1: label(r[at('reviewer1')]), reviewer2: label(r[at('reviewer2')])
  }));
}

const ratio = (part: number, whole: number) => (whole ? Number((part / whole).toFixed(3)) : null);

export function measure(rows: LabelledRow[]) {
  const judged = rows.filter(r => ['yes', 'no', 'wrong'].includes(r.reviewer1));
  const top = judged.filter(r => r.videoId && r.position <= 3);
  const byQuestion = new Map<string, LabelledRow[]>();
  for (const r of top) byQuestion.set(r.question, [...(byQuestion.get(r.question) ?? []), r]);
  // Precision over what is actually shown: a question with one good video scores 1, not 1/3.
  const perQuestion = [...byQuestion.values()].map(list => list.filter(r => r.reviewer1 === 'yes').length / list.length);
  const shown = rows.filter(r => r.videoId);
  const duplicates = shown.length - new Set(shown.map(r => `${r.question}|${r.videoId}`)).size;
  const both = judged.filter(r => ['yes', 'no', 'wrong'].includes(r.reviewer2));
  return {
    rows: rows.length,
    judged: judged.length,
    precisionAt3: ratio(perQuestion.reduce((a, b) => a + b, 0), perQuestion.length),
    relevanceAcceptance: ratio(top.filter(r => r.reviewer1 === 'yes').length, top.length),
    incorrectRate: ratio(top.filter(r => r.reviewer1 === 'wrong').length, top.length),
    duplicateRate: ratio(duplicates, shown.length),
    questionsWithoutVideo: ratio(rows.filter(r => !r.videoId).length, new Set(rows.map(r => r.question)).size),
    reviewerAgreement: ratio(both.filter(r => r.reviewer1 === r.reviewer2).length, both.length)
  };
}
