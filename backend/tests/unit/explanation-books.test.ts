import fs from 'fs';
import path from 'path';
import { DatasetQuestion, datasetKey, entryKey, keyMatches, parseAuthoredFile, validateEntry } from '../../src/services/explanations/format';
import { loadDatasetFile, parseDatasetText } from '../../scripts/import/load-dataset';
import { SYLLABUS, decide } from '../../scripts/data/normalize-subjects';

const root = path.join(__dirname, '..', '..');
const dataDir = path.join(root, '..', 'Data');

interface Book { name: string; data: string; dir: string; size: number; review: string[] }
const books: Book[] = [
  { name: 'GATE 2021 CS-1', data: 'GATE_2021_CS_dataset_enriched.json', dir: 'gate_2021_cs1', size: 65,
    review: ['2021|CS-1|5|GA|2', '2021|CS-1|5|GA|4', '2021|CS-1|5|CS-1|28', '2021|CS-1|5|CS-1|38'] },
  { name: 'GATE 2022 CS', data: 'GATE_2022_CS_dataset_enriched.json', dir: 'gate_2022_cs', size: 65,
    review: ['2022|CS|1|GA|5', '2022|CS|1|GA|10', '2022|CS|1|CS|12', '2022|CS|1|CS|19', '2022|CS|1|CS|22', '2022|CS|1|CS|50', '2022|CS|1|CS|56'] },
  { name: 'GATE 2023 CS', data: 'GATE_2023_CS_dataset_enriched (2).json', dir: 'gate_2023_cs', size: 65,
    review: ['2023|CS|1|GA|10', '2023|CS|1|CS|19', '2023|CS|1|CS|37', '2023|CS|1|CS|43'] },
  { name: 'GATE 2024 CS-1', data: 'GATE_2024_CS1_Session5_dataset_enriched.json', dir: 'gate_2024_cs1', size: 65,
    review: ['2024|CS-1|5|GA|10', '2024|CS-1|5|CS-1|20', '2024|CS-1|5|CS-1|48', '2024|CS-1|5|CS-1|50'] },
  { name: 'GATE 2024 CS-2', data: 'GATE_2024_CS2_dataset_enriched.json', dir: 'gate_2024_cs2', size: 65, review: ['2024|CS-2|6|CS-2|60'] },
  { name: 'GATE 2025 CS-1', data: 'GATE_2025_CS1_Session1_dataset_enriched.json', dir: 'gate_2025_cs1', size: 65,
    review: ['2025|CS-1|1|GA|5', '2025|CS-1|1|GA|9', '2025|CS-1|1|CS-1|40', '2025|CS-1|1|CS-1|50', '2025|CS-1|1|CS-1|55', '2025|CS-1|1|CS-1|60', '2025|CS-1|1|CS-1|62', '2025|CS-1|1|CS-1|64'] },
  { name: 'GATE 2025 CS-2', data: 'GATE_2025_CS2_Session2_dataset_enriched.json', dir: 'gate_2025_cs2', size: 65,
    review: ['2025|CS-2|2|GA|4', '2025|CS-2|2|GA|10', '2025|CS-2|2|CS-2|31', '2025|CS-2|2|CS-2|43', '2025|CS-2|2|CS-2|50', '2025|CS-2|2|CS-2|59'] },
  { name: 'GATE 2026 CS-1', data: 'GATE_2026_CS1_dataset_enriched.txt', dir: 'gate_2026_cs1', size: 65,
    review: ['2026|CS-1|3|CS-1|37', '2026|CS-1|3|CS-1|42', '2026|CS-1|3|CS-1|52', '2026|CS-1|3|CS-1|53', '2026|CS-1|3|GA|6', '2026|CS-1|3|GA|7', '2026|CS-1|3|GA|8'] },
  { name: 'GATE 2026 CS-2', data: 'GATE_2026_CS2_Session2_dataset_enriched.json', dir: 'gate_2026_cs2', size: 65, review: [] },
];

describe.each(books)('shipped solution book - $name', ({ data, dir, size, review }) => {
  const dataset = loadDatasetFile(path.join(dataDir, data)) as unknown as DatasetQuestion[];
  const folder = path.join(root, 'content', 'explanations', dir);
  const files = fs.readdirSync(folder).filter(f => f.endsWith('.exp.txt'));
  const texts = files.map(f => fs.readFileSync(path.join(folder, f), 'utf8'));
  const entries = texts.flatMap((t, i) => parseAuthoredFile(t, files[i]));
  const byKey = new Map(dataset.map(d => [datasetKey(d), d]));

  it(`covers all ${size} questions exactly once`, () => {
    expect(dataset).toHaveLength(size);
    expect(new Set(entries.map(entryKey)).size).toBe(entries.length);
    expect(entries.map(entryKey).sort()).toEqual(dataset.map(datasetKey).sort());
  });

  it('every explanation passes validation against the official key', () => {
    expect(entries.flatMap(e => validateEntry(e, byKey.get(entryKey(e))))).toEqual([]);
  });

  it('marks as review only the items whose figure or text is missing or inconsistent, each with a note', () => {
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

  it('contains no control characters, tabs or lone carriage returns (broken LaTeX escapes)', () => {
    for (const t of texts) {
      expect(/[\x00-\x08\x0b\x0c\x0e-\x1f\t]/.test(t)).toBe(false);
      expect(/\r(?!\n)/.test(t)).toBe(false);
    }
  });
});

describe('dataset subjects follow the official syllabus sections', () => {
  const files = fs.readdirSync(dataDir).filter(f => /\.(json|txt)$/.test(f));
  it('every non-GA question uses one of the ten syllabus sections and every GA question uses "General Aptitude"', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
    for (const f of files) {
      for (const q of loadDatasetFile(path.join(dataDir, f)) as any[]) {
        if (q.section === 'GA') expect(q.subject).toBe('General Aptitude');
        else expect(SYLLABUS as readonly string[]).toContain(q.subject);
      }
    }
  });

  it('the normaliser maps the old names and is idempotent', () => {
    const cases: Array<[string, string, string]> = [
      ['Discrete Mathematics', 'Graph Theory - Matchings', 'Engineering Mathematics'],
      ['Data Structures', 'Linked Lists', 'Programming and Data Structures'],
      ['Programming in C', 'Pointers', 'Programming and Data Structures'],
      ['Operating System', 'Scheduling', 'Operating Systems'],
      ['Database Management Systems', 'SQL', 'Databases'],
      ['Computer Science and Information Technology', 'Compiler Design - Symbol Table', 'Compiler Design'],
      ['Data Structures', 'Hashing - Chaining', 'Algorithms'],
      ['Computer Organization and Architecture', 'Floating Point Representation - IEEE 754', 'Digital Logic'],
    ];
    for (const [subject, topic, expected] of cases) {
      const d = decide({ section: 'CS', year: 2099, paper: 'X', session: 1, question_number: 1, subject, topic });
      expect(d?.to ?? subject).toBe(expected);
      expect(decide({ section: 'CS', year: 2099, paper: 'X', session: 1, question_number: 1, subject: expected, topic: d?.topicTo ?? topic })?.to ?? expected).toBe(expected);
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

  it('loads the concatenated CS-1 2026 file as 65 questions', () => {
    expect(loadDatasetFile(path.join(dataDir, 'GATE_2026_CS1_dataset_enriched.txt'))).toHaveLength(65);
  });
});
