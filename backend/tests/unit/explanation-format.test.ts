import fs from 'fs';
import path from 'path';
import { DatasetQuestion, datasetKey, entryKey, keyMatches, parseAuthoredFile, toContent, validateEntry } from '../../src/services/explanations/format';

const good = (over = '') => `=== 2016 | CS-1 | 1 | CS-1 | 6
status: verified
derived: A
@@ concept | Concept
Some concept text that is long enough to count as a real introduction to the topic.
@@ understanding | Understanding
We need the Boolean expression equal to the operator described in the question.
@@ solution | Solution
${'Step by step reasoning that is deliberately long enough. '.repeat(4)}
@@ final | Final
Option A.
@@ option A | correct
This is XOR: it gives x when y is 0 and x' when y is 1, exactly as the properties require.
@@ option B | incorrect
x y' + x' y' simplifies to y', which gives 1 when y = 0 regardless of x, contradicting x # 0 = x.
${over}@@ takeaways | Takeaway
Build the truth table from the given identities and compare with each option.
`;

const q: DatasetQuestion = {
  year: 2016, paper: 'CS-1', session: 1, section: 'CS-1', question_number: 6, question: 'q', type: 'MCQ',
  options: { A: 'x y\' + x\' y', B: 'x y\' + x\' y\'' }, correct_answer: ['A']
};

describe('authoring format', () => {
  it('parses headers, metadata, sections and option verdicts', () => {
    const [e] = parseAuthoredFile(good());
    expect(entryKey(e)).toBe('2016|CS-1|1|CS-1|6');
    expect(e.status).toBe('verified');
    expect(e.derived).toBe('A');
    expect(e.sections.map(s => s.key)).toEqual(['concept', 'understanding', 'solution', 'final', 'takeaways']);
    expect(e.options.map(o => [o.label, o.verdict])).toEqual([['A', 'correct'], ['B', 'incorrect']]);
  });

  it('keeps LaTeX backslashes and dollar signs untouched', () => {
    const [e] = parseAuthoredFile('=== 2016 | CS-1 | 1 | CS-1 | 1\nderived: 1\n@@ solution | S\n$\\frac{a}{b} \\le \\sqrt{x}$ and `code`\n');
    expect(e.sections[0].body).toBe('$\\frac{a}{b} \\le \\sqrt{x}$ and `code`');
  });

  it('orders sections canonically in the stored content', () => {
    const [e] = parseAuthoredFile(good());
    const c = toContent(e);
    expect(c.sections.map(s => s.key)).toEqual(['concept', 'understanding', 'solution', 'final', 'takeaways']);
    expect(c.options.A.verdict).toBe('correct');
    expect(c.finalAnswer).toBe('A');
  });

  it('rejects malformed headers and unknown sections', () => {
    expect(() => parseAuthoredFile('=== 2016 | CS-1 | 1\n')).toThrow(/header/);
    expect(() => parseAuthoredFile('=== 2016 | CS-1 | 1 | CS-1 | 1\n@@ nonsense | x\n')).toThrow(/unknown section/);
    expect(() => parseAuthoredFile('stray text\n=== 2016 | CS-1 | 1 | CS-1 | 1\n')).toThrow(/before the first/);
  });
});

describe('validator', () => {
  const run = (text: string, question: DatasetQuestion | undefined = q) => validateEntry(parseAuthoredFile(text)[0], question);

  it('accepts a complete, consistent entry', () => {
    expect(run(good())).toEqual([]);
  });

  it('requires every option to be explained, with a verdict matching the official key', () => {
    expect(run(good().replace(/@@ option B[\s\S]*?(?=@@ takeaways)/, ''))).toEqual(expect.arrayContaining([expect.stringContaining('missing explanation for option B')]));
    expect(run(good().replace('@@ option B | incorrect', '@@ option B | correct'))).toEqual(expect.arrayContaining([expect.stringContaining('contradicts the official key')]));
  });

  it('refuses "verified" when the derived answer differs from the official key, and never rewrites the key', () => {
    const problems = run(good().replace('derived: A', 'derived: B'));
    expect(problems.join('\n')).toMatch(/verified but derived answer "B" does not match/);
    // a conflicting answer is allowed only as an explicit review item
    expect(run(good().replace('derived: A', 'derived: B').replace('status: verified', 'status: review\nnote: my derivation disagrees with the key'))
      .filter(p => /verified but/.test(p))).toEqual([]);
  });

  it('rejects generic, duplicated and too-short option explanations', () => {
    expect(run(good().replace(/This is XOR[^\n]*/, 'This option is incorrect because it does not satisfy the condition.'))).toEqual(
      expect.arrayContaining([expect.stringContaining('generic')])
    );
    expect(run(good().replace(/x y' \+ x' y' simplifies[^\n]*/, 'This is XOR: it gives x when y is 0 and x\' when y is 1, exactly as the properties require.'))).toEqual(
      expect.arrayContaining([expect.stringContaining('identical')])
    );
    expect(run(good().replace(/This is XOR[^\n]*/, 'Short.'))).toEqual(expect.arrayContaining([expect.stringContaining('too short')]));
  });

  it('flags missing required sections, unbalanced math and a missing derived answer', () => {
    expect(run(good().replace(/@@ solution[\s\S]*?(?=@@ final)/, ''))).toEqual(expect.arrayContaining([expect.stringContaining('missing "solution"')]));
    expect(run(good().replace('Option A.', 'Option $A.'))).toEqual(expect.arrayContaining([expect.stringContaining('unbalanced')]));
    expect(run(good().replace('derived: A\n', ''))).toEqual(expect.arrayContaining([expect.stringContaining('missing "derived:"')]));
  });

  it('only accepts safe, inert SVG', () => {
    const svg = (inner: string) => good(`@@ visual | V\n\`\`\`svg\n${inner}\n\`\`\`\n`);
    expect(run(svg('<svg viewBox="0 0 10 10"><circle r="3"/></svg>'))).toEqual([]);
    for (const evil of ['<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>', '<svg viewBox="0 0 1 1" onload="x()"></svg>', '<svg viewBox="0 0 1 1"><a href="javascript:x"/></svg>', '<svg viewBox="0 0 1 1"><image href="http://evil"/></svg>']) {
      expect(run(svg(evil)).join(' ')).toMatch(/forbidden content/);
    }
  });

  it('checks NAT answers against the accepted range', () => {
    const nat: DatasetQuestion = { ...q, type: 'NAT', options: null, correct_answer: null, accepted_min: 0.33, accepted_max: 0.34 };
    const e = parseAuthoredFile(good().replace(/@@ option[\s\S]*?(?=@@ takeaways)/, '').replace('derived: A', 'derived: 0.33'))[0];
    expect(validateEntry(e, nat)).toEqual([]);
    expect(keyMatches({ ...e, derived: '0.5' }, nat)).toBe(false);
    expect(keyMatches({ ...e, derived: '0.335' }, nat)).toBe(true);
  });

  it('reports entries that match no dataset question', () => {
    expect(validateEntry(parseAuthoredFile(good())[0], undefined)[0]).toMatch(/no matching question/);
  });
});

describe('shipped GATE 2016 solution book', () => {
  const dataset: DatasetQuestion[] = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'Data', 'gate_2016_cs_dataset.json'), 'utf8'));
  const dir = path.join(__dirname, '..', '..', 'content', 'explanations', 'gate_2016_cs');
  const entries = fs.readdirSync(dir).filter(f => f.endsWith('.exp.txt')).flatMap(f => parseAuthoredFile(fs.readFileSync(path.join(dir, f), 'utf8'), f));
  const byKey = new Map(dataset.map(d => [datasetKey(d), d]));

  it('covers every one of the 130 questions exactly once', () => {
    expect(dataset).toHaveLength(130);
    expect(new Set(entries.map(entryKey)).size).toBe(entries.length);
    expect(entries.map(entryKey).sort()).toEqual(dataset.map(datasetKey).sort());
  });

  it('every explanation passes validation (answers agree with the official keys)', () => {
    const problems = entries.flatMap(e => validateEntry(e, byKey.get(entryKey(e))));
    expect(problems).toEqual([]);
  });

  it('flags only the two questions whose source data is inconsistent, and never changes a key', () => {
    const review = entries.filter(e => e.status === 'review').map(entryKey).sort();
    expect(review).toEqual(['2016|CS-1|1|CS-1|11', '2016|CS-1|1|CS-1|36']);
    for (const e of entries.filter(x => x.status === 'verified')) expect(keyMatches(e, byKey.get(entryKey(e))!)).toBe(true);
  });

  it('explains every option of every MCQ individually', () => {
    for (const e of entries) {
      const d = byKey.get(entryKey(e))!;
      if (d.type === 'NAT') continue;
      expect(e.options.map(o => o.label).sort()).toEqual(Object.keys(d.options ?? {}).sort());
    }
  });
});
