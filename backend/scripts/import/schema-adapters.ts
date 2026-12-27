import crypto from 'crypto';

export interface DiagramInfo {
  description: string | null;
  sourcePage: number | null;
  originalPdfPage: number | null;
  filePath?: string | null;
}

export interface NormalizedQuestion {
  year: number;
  department: string;
  paperCode: string;
  session: number;
  questionNumber: number;
  section: string;
  type: 'MCQ' | 'MSQ' | 'NAT';
  marks: number;
  questionText: string;
  options: Record<string, string> | null;
  correctAnswers: string[] | null;
  alternateAnswers: string[] | null;
  subject: string;
  topic: string;
  explanation: string;
  whyOthersAreWrong: Record<string, string>;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  diagram: DiagramInfo | null;
  sourcePage: number | null;
  verification: string;
  schemaVersion: string;
}

/** Paper code as stored in the database: "CS" becomes "CS-1" for the single-paper years 2018-2023. */
export function normalizePaperCode(paper: string, year: number): string {
  if (paper === 'CS' && year >= 2018 && year <= 2023) return 'CS-1';
  return paper;
}

interface SchemaAdapter {
  version: string;
  detect(json: any): boolean;
  normalize(json: any): NormalizedQuestion;
}

// Adapter for 2016-2023 datasets (diagram as string or null)
class SchemaAdapter2021_2023 implements SchemaAdapter {
  version = '2021-2023';

  detect(json: any): boolean {
    return json.year <= 2023;
  }

  normalize(json: any): NormalizedQuestion {
    return {
      year: json.year,
      department: json.department,
      paperCode: this.normalizePaperCode(json.paper, json.year),
      session: json.session,
      questionNumber: json.question_number,
      section: json.section,
      type: json.type,
      marks: json.marks,
      questionText: json.question,
      options: json.options,
      correctAnswers: json.type === 'NAT' ? natAnswers(json) : json.correct_answer,
      alternateAnswers: json.alternate_correct_answer || null,
      subject: json.subject,
      topic: json.topic,
      explanation: json.explanation,
      whyOthersAreWrong: json.why_others_are_wrong || {},
      difficulty: json.difficulty,
      diagram: normalizeDiagram(json.diagram),
      sourcePage: json.source_page ?? null,
      verification: json.verification,
      schemaVersion: this.version
    };
  }

  private normalizePaperCode(paper: string, year: number): string {
    return normalizePaperCode(paper, year);
  }
}

// Adapter for 2024-2026 datasets (diagram as object or null)
class SchemaAdapter2024_2026 implements SchemaAdapter {
  version = '2024-2026';

  detect(json: any): boolean {
    return json.year >= 2024;
  }

  normalize(json: any): NormalizedQuestion {
    return {
      year: json.year,
      department: json.department,
      paperCode: json.paper,
      session: json.session,
      questionNumber: json.question_number,
      section: json.section,
      type: json.type,
      marks: json.marks,
      questionText: json.question,
      options: json.options,
      correctAnswers: json.type === 'NAT' ? natAnswers(json) : json.correct_answer,
      alternateAnswers: json.alternate_correct_answer || null,
      subject: json.subject,
      topic: json.topic,
      explanation: json.explanation,
      whyOthersAreWrong: json.why_others_are_wrong || {},
      difficulty: json.difficulty,
      diagram: normalizeDiagram(json.diagram),
      sourcePage: json.source_page ?? null,
      verification: json.verification,
      schemaVersion: this.version
    };
  }
}

function normalizeDiagram(diagram: any): DiagramInfo | null {
  if (diagram == null) return null;
  if (typeof diagram === 'string') {
    return { description: diagram, sourcePage: null, originalPdfPage: null };
  }
  if (typeof diagram === 'object') {
    return {
      description: diagram.description || null,
      sourcePage: diagram.source_page || diagram.original_pdf_page || null,
      originalPdfPage: diagram.original_pdf_page || diagram.source_page || null,
      filePath: diagram.file_path || null
    };
  }
  return null;
}

function natAnswers(json: any): string[] | null {
  if (json.correct_answer != null) return json.correct_answer;
  if (json.accepted_min != null && json.accepted_max != null) {
    return json.accepted_min === json.accepted_max
      ? [String(json.accepted_min)]
      : [`${json.accepted_min}-${json.accepted_max}`];
  }
  return null;
}

const adapters: SchemaAdapter[] = [
  new SchemaAdapter2021_2023(),
  new SchemaAdapter2024_2026()
];

export function getAdapter(json: any): SchemaAdapter {
  const adapter = adapters.find(a => a.detect(json));
  if (!adapter) {
    throw new Error(`No adapter found for year ${json.year}`);
  }
  return adapter;
}

export function generateHash(data: any): string {
  return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export function getDepartmentName(code: string): string {
  const names: Record<string, string> = {
    'CS': 'Computer Science and Engineering',
    'EC': 'Electronics and Communication',
    'EE': 'Electrical Engineering',
    'ME': 'Mechanical Engineering',
    'CE': 'Civil Engineering'
  };
  return names[code] || code;
}

export function getPaperName(code: string): string {
  const names: Record<string, string> = {
    'CS': 'Computer Science',
    'CS-1': 'Computer Science Paper 1',
    'CS-2': 'Computer Science Paper 2',
    'EC': 'Electronics and Communication',
    'EC-1': 'Electronics and Communication Paper 1',
    'EC-2': 'Electronics and Communication Paper 2',
    'EC-3': 'Electronics and Communication Paper 3'
  };
  return names[code] || code;
}
