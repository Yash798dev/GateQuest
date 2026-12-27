import fs from 'fs';
import path from 'path';
import { DatasetQuestion, datasetKey, entryKey, keyMatches, parseAuthoredFile, validateEntry } from '../../src/services/explanations/format';
import { loadDatasetFile, parseDatasetText } from '../../scripts/import/load-dataset';

const root = path.join(__dirname, '..', '..');
const papers = [
  { name: 'CS-1 (session 3)', data: 'GATE_2026_CS1_dataset_enriched.txt', dir: 'gate_2026_cs1',
    review: ['2026|CS-1|3|CS-1|37', '2026|CS-1|3|CS-1|42', '2026|CS-1|3|CS-1|52', '2026|CS-1|3|CS-1|53', '2026|CS-1|3|GA|6', '2026|CS-1|3|GA|7', '2026|CS-1|3|GA|8'] },
  { name: 'CS-2 (session 4)', data: 'GATE_2026_CS2_Session2_dataset_enriched.json', dir: 'gate_2026_cs2', review: [] as string[] },
];

describe.each(papers)('shipped GATE 2026 solution book - $name', ({ data, dir, review }) => {
  const dataset = loadDatasetFile(path.join(root, '..', 'Data', data)) as unknown as DatasetQuestion[];
  const folder = path.join(root, 'content', 'explanations', dir);
  const entries = fs.readdirSync(folder).filter(f => f.endsWith('.exp.txt')).flatMap(f => parseAuthoredFile(fs.readFileSync(path.join(folder, f), 'utf8'), f));
  const byKey = new Map(dataset.map(d => [datasetKey(d), d]));

  it('covers all 65 questions exactly once', () => {
    expect(dataset).toHaveLength(65);
    expect(new Set(entries.map(entryKey)).size).toBe(entries.length);
    expect(entries.map(entryKey).sort()).toEqual(dataset.map(datasetKey).sort());
  });

  it('every explanation passes validation against the official key', () => {
    expect(entries.flatMap(e => validateEntry(e, byKey.get(entryKey(e))))).toEqual([]);
  });

  it('marks as review only the items whose figure or text is missing from the dataset', () => {
    expect(entries.filter(e => e.status === 'review').map(entryKey).sort()).toEqual([...review].sort());
    for (const e of entries.filter(x => x.status === 'review')) expect(e.note).toBeTruthy();
    for (const e of entries.filter(x => x.status === 'verified')) expect(keyMatches(e, byKey.get(entryKey(e))!)).toBe(true);
  });

  it('explains every option of every MCQ/MSQ individually', () => {
    for (const e of entries) {
      const d = byKey.get(entryKey(e))!;
      if (d.type === 'NAT') continue;
      expect(e.options.map(o => o.label).sort()).toEqual(Object.keys(d.options ?? {}).sort());
    }
  });
});

describe('tolerant dataset loader', () => {
  it('reads an ordinary JSON array unchanged', () => {
    expect(parseDatasetText('[{"a":1},{"a":2}]')).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it('flattens several concatenated arrays and ignores brackets inside strings', () => {
    const text = '[{"q":"a ] tricky [ string"}]\n[{"q":"b"},{"q":"c"}]\n[{"q":"d"}]';
    expect(parseDatasetText(text).map((x: any) => x.q)).toEqual(['a ] tricky [ string', 'b', 'c', 'd']);
  });

  it('loads the concatenated CS-1 file as 65 questions', () => {
    expect(loadDatasetFile(path.join(root, '..', 'Data', 'GATE_2026_CS1_dataset_enriched.txt'))).toHaveLength(65);
  });
});
