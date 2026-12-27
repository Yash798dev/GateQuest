/**
 * Normalises the `subject` of every non-General-Aptitude question in Data/*.json|txt to the ten section
 * names of the official GATE CS syllabus, and rewrites a leading old subject name inside `topic`.
 *
 *   npx ts-node -T scripts/data/normalize-subjects.ts audit            # report only (default)
 *   npx ts-node -T scripts/data/normalize-subjects.ts apply            # rewrite the files in place
 *   npx ts-node -T scripts/data/normalize-subjects.ts audit ../Data/x.json
 *
 * Only the string values of the `"subject"` and `"topic"` keys are replaced (text-level), so the formatting of
 * the files is untouched and the diff shows nothing else. Question text, options and answer keys are never read
 * for writing.
 */
import fs from 'fs';
import path from 'path';
import { loadDatasetFile } from '../import/load-dataset';

export const SYLLABUS = [
  'Engineering Mathematics',
  'Digital Logic',
  'Computer Organization and Architecture',
  'Programming and Data Structures',
  'Algorithms',
  'Theory of Computation',
  'Compiler Design',
  'Operating Systems',
  'Databases',
  'Computer Networks',
] as const;
type Section = (typeof SYLLABUS)[number];
const [EM, DL, COA, PDS, ALG, TOC, CD, OS, DB, CN] = SYLLABUS;

/** Names that appear as `subject` or as the first words of `topic` in the datasets. */
const ALIASES: Record<string, Section> = {
  'engineering mathematics': EM, 'discrete mathematics': EM, 'linear algebra': EM, calculus: EM, probability: EM,
  'probability and statistics': EM, statistics: EM, 'graph theory': EM, 'abstract algebra': EM, combinatorics: EM,
  'set theory': EM, 'mathematical logic': EM, 'propositional logic': EM, 'numerical methods': EM,
  'digital logic': DL, 'digital electronics': DL, 'digital': DL,
  'computer organization and architecture': COA, 'computer organization': COA, 'computer architecture': COA, coa: COA,
  'programming and data structures': PDS, 'programming in c': PDS, 'data structures': PDS, programming: PDS,
  algorithms: ALG, algorithm: ALG,
  'theory of computation': TOC, 'formal languages': TOC, automata: TOC, toc: TOC,
  'compiler design': CD, compilers: CD,
  'operating systems': OS, 'operating system': OS,
  databases: DB, 'database systems': DB, 'database management systems': DB, 'database management system': DB, dbms: DB,
  'computer networks': CN, networks: CN, networking: CN,
};

/** The syllabus lists these under a different section than the dataset author chose. */
const KEYWORD_RULES: Array<{ re: RegExp; to: Section; why: string }> = [
  { re: /\bhash(ing)?\b|double hashing|open addressing|chaining/i, to: ALG, why: 'syllabus: "Searching, sorting, hashing" is under Algorithms' },
  { re: /two.?s complement|1.?s complement|number representation|floating.?point|ieee ?754|sign.?magnitude|fixed.?point/i, to: DL, why: 'syllabus: "Number representation and arithmetic" is under Digital Logic' },
];

/** Per-question decisions that need a human read of the question. key = `${year}|${paper}|${session}|${number}` */
export const OVERRIDES: Record<string, Section> = {
  '2016|CS-1|1|34': PDS, // C function scanning an array with two indices (topic prefix said "Algorithms")
  '2019|CS|1|52': PDS, // C program whose loop uses float variables; it is about loop tracing, not number representation
  '2026|CS-1|3|61': PDS, // recursive C functions: the syllabus lists "Recursion" under Programming and Data Structures
};

/** Sub-areas named inside a section of the syllabus (they stay as topic prefixes; they are not renamed). */
const SUBAREA = new Set(['discrete mathematics', 'linear algebra', 'calculus', 'probability', 'probability and statistics', 'statistics', 'graph theory',
  'abstract algebra', 'combinatorics', 'set theory', 'mathematical logic', 'propositional logic', 'numerical methods', 'programming in c', 'c programming', 'data structures']);

const aliasOf = (s: string): Section | undefined => ALIASES[s.trim().toLowerCase()];
const topicPrefix = (t: string): string => t.split(/\s+\/\s+|\s+[-–—]\s+/)[0] ?? '';

export interface Decision { from: string; to: Section; topicTo: string; reason: string; flagged?: string }

export function decide(q: any): Decision | null {
  if (q.section === 'GA') {
    // every question of the General Aptitude section carries the subject "General Aptitude" (topic is left alone)
    return q.subject === 'General Aptitude' ? null : { from: String(q.subject), to: 'General Aptitude' as any, topicTo: String(q.topic ?? ''), reason: 'GA section' };
  }
  if (/aptitude/i.test(String(q.subject))) return null;
  const topic = String(q.topic ?? '');
  const key = `${q.year}|${q.paper}|${q.session}|${q.question_number}`;
  let to: Section | undefined = aliasOf(String(q.subject));
  let reason = 'alias';
  const first = topicPrefix(topic);
  const fromTopic = aliasOf(first);
  const sectionLevel = !!fromTopic && !SUBAREA.has(first.trim().toLowerCase());
  if (!to) { to = fromTopic; reason = 'topic prefix'; }
  else if (sectionLevel && fromTopic !== to) { to = fromTopic; reason = `topic names the section "${first}"`; }
  let flagged: string | undefined;
  if (to && fromTopic && fromTopic !== to) flagged = `topic says "${first}" (${fromTopic}), kept ${to}`;
  for (const r of KEYWORD_RULES) if (r.re.test(topic) && to !== r.to) { to = r.to; reason = r.why; flagged = undefined; }
  if (OVERRIDES[key]) { to = OVERRIDES[key]; reason = 'manual override'; flagged = undefined; }
  if (!to) throw new Error(`cannot classify ${key} (subject="${q.subject}", topic="${topic}")`);
  let topicTo = topic;
  if (first && fromTopic && topic.startsWith(first)) {
    const sub = SUBAREA.has(first.trim().toLowerCase());
    if ((!sub && first !== to) || (sub && fromTopic !== to)) topicTo = to + topic.slice(first.length);
  }
  return { from: String(q.subject), to, topicTo, reason, flagged };
}

const jsonString = (s: string) => JSON.stringify(s);

function processFile(file: string, write: boolean) {
  const text = fs.readFileSync(file, 'utf8');
  const qs: any[] = loadDatasetFile(file) as any;
  const subjRe = /("subject"\s*:\s*)"((?:[^"\\]|\\.)*)"/g;
  const topicRe = /("topic"\s*:\s*)"((?:[^"\\]|\\.)*)"/g;
  const nSubj = (text.match(subjRe) ?? []).length, nTopic = (text.match(topicRe) ?? []).length;
  if (nSubj !== qs.length || nTopic !== qs.length) throw new Error(`${file}: ${qs.length} questions but ${nSubj} subject / ${nTopic} topic keys`);
  const decisions = qs.map(decide);
  let i = 0, j = 0, changedSubject = 0, changedTopic = 0;
  let out = text.replace(subjRe, (m, pre) => { const d = decisions[i++]; if (!d || d.to === d.from) return m; changedSubject++; return pre + jsonString(d.to); });
  out = out.replace(topicRe, (m, pre) => { const d = decisions[j++]; if (!d || d.topicTo === qs[j - 1].topic) return m; changedTopic++; return pre + jsonString(d.topicTo); });
  const flagged = qs.map((q, k) => ({ q, d: decisions[k] })).filter(x => x.d && (x.d.flagged || x.d.reason.startsWith('syllabus') || x.d.reason.startsWith('topic names') || x.d.reason === 'manual override'));
  console.log(`${path.basename(file)}: ${qs.length} questions, ${changedSubject} subjects and ${changedTopic} topics ${write ? 'rewritten' : 'would change'}`);
  for (const { q, d } of flagged) console.log(`   Q${q.question_number} [${d!.from} -> ${d!.to}] ${q.topic}  (${d!.flagged ?? d!.reason})`);
  if (write && out !== text) fs.writeFileSync(file, out, 'utf8');
  // re-read to prove the structure is still valid and only the two keys moved
  if (write) {
    const after: any[] = loadDatasetFile(file) as any;
    if (after.length !== qs.length) throw new Error(`${file}: question count changed`);
    after.forEach((a, k) => {
      const b = { ...qs[k] };
      const d = decisions[k];
      if (d) { b.subject = d.to; b.topic = d.topicTo; }
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${file}: unexpected change in question ${qs[k].question_number}`);
    });
  }
}

if (require.main === module) {
  const [mode = 'audit', ...files] = process.argv.slice(2);
  const dir = path.join(__dirname, '..', '..', '..', 'Data');
  const list = files.length ? files : fs.readdirSync(dir).filter(f => /\.(json|txt)$/.test(f)).sort().map(f => path.join(dir, f));
  for (const f of list) processFile(f, mode === 'apply');
}
