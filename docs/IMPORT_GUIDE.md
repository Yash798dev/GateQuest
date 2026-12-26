# GATE QUEST - Data Import Guide

## Overview

This guide provides detailed instructions for importing GATE question paper datasets into the GATE QUEST platform database. The import process handles schema variations across different dataset versions while ensuring data immutability and integrity.

## Prerequisites

### Software Requirements
- Node.js 18+ 
- PostgreSQL 15+ with pgvector extension
- Python 3.8+ (for validation scripts)

### Database Setup
```bash
# Enable pgvector extension
psql -U postgres -d gate_quest -c "CREATE EXTENSION IF NOT EXISTS vector;"

# Run migrations
npx prisma migrate deploy
```

### Directory Structure
```
GATE_APP/
├── Data/                           # Source JSON datasets
│   ├── GATE_2021_CS_dataset_enriched.json
│   ├── GATE_2022_CS_dataset_enriched.json
│   └── ...
├── backend/
│   ├── scripts/
│   │   ├── import/
│   │   │   ├── schema-adapters.ts   # Schema adapters
│   │   │   ├── validator.ts         # Data validation
│   │   │   └── importer.ts          # Main import logic
│   │   └── utils/
│   │       └── logger.ts            # Logging utilities
└── docs/
    └── IMPORT_GUIDE.md
```

## Schema Adapters

Schema adapters normalize different JSON dataset versions to the unified database schema.

### Adapter Architecture

```typescript
interface SchemaAdapter {
  version: string;
  detect(json: any): boolean;
  normalize(json: any): NormalizedQuestion;
  validate(normalized: NormalizedQuestion): ValidationResult;
}

interface NormalizedQuestion {
  year: number;
  department: string;
  paper_code: string;
  session: number;
  question_number: number;
  section: string;
  type: 'MCQ' | 'MSQ' | 'NAT';
  marks: number;
  question_text: string;
  options: Record<string, string> | null;
  correct_answers: string[];
  alternate_answers: string[] | null;
  subject: string;
  topic: string;
  explanation: string;
  why_others_are_wrong: Record<string, string>;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  diagram: DiagramInfo | null;
  source_page: number;
  verification: string;
}

interface DiagramInfo {
  description: string | null;
  source_page: number | null;
  original_pdf_page: number | null;
}
```

### Adapter 1: 2021-2023 Schema

**Detection:**
```typescript
function detect2021_2023(json: any): boolean {
  return json.year >= 2021 && json.year <= 2023 &&
         typeof json.diagram === 'string' || json.diagram === null;
}
```

**Normalization:**
```typescript
function normalize2021_2023(json: any): NormalizedQuestion {
  return {
    ...json,
    paper_code: normalizePaperCode(json.paper, json.year),
    diagram: {
      description: json.diagram || null,
      source_page: null,
      original_pdf_page: null
    }
  };
}

function normalizePaperCode(paper: string, year: number): string {
  // Convert "CS" to "CS-1" for years 2022-2023
  if (paper === 'CS' && (year === 2022 || year === 2023)) {
    return 'CS-1';
  }
  return paper;
}
```

### Adapter 2: 2024-2026 Schema

**Detection:**
```typescript
function detect2024_2026(json: any): boolean {
  return json.year >= 2024 &&
         (json.diagram === null || typeof json.diagram === 'object');
}
```

**Normalization:**
```typescript
function normalize2024_2026(json: any): NormalizedQuestion {
  const diagram = json.diagram || { description: null, source_page: null, original_pdf_page: null };
  
  // Normalize diagram field names
  return {
    ...json,
    diagram: {
      description: diagram.description || null,
      source_page: diagram.source_page || diagram.original_pdf_page || null,
      original_pdf_page: diagram.original_pdf_page || diagram.source_page || null
    }
  };
}
```

### Adapter Registry

```typescript
const adapters: SchemaAdapter[] = [
  {
    version: '2021-2023',
    detect: detect2021_2023,
    normalize: normalize2021_2023,
    validate: validateNormalized
  },
  {
    version: '2024-2026',
    detect: detect2024_2026,
    normalize: normalize2024_2026,
    validate: validateNormalized
  }
];

function getAdapter(json: any): SchemaAdapter {
  const adapter = adapters.find(a => a.detect(json));
  if (!adapter) {
    throw new Error(`No adapter found for year ${json.year}`);
  }
  return adapter;
}
```

## Import Process

### Step 1: File Validation

Before import, validate the JSON file structure:

```typescript
async function validateFile(filePath: string): Promise<FileValidationResult> {
  const content = await fs.readFile(filePath, 'utf-8');
  const json = JSON.parse(content);
  
  // Check if array
  if (!Array.isArray(json)) {
    return { valid: false, error: 'File must contain an array of questions' };
  }
  
  // Check if empty
  if (json.length === 0) {
    return { valid: false, error: 'File contains no questions' };
  }
  
  // Check all questions have required fields
  for (const question of json) {
    const required = ['year', 'department', 'paper', 'session', 'question_number', 
                      'type', 'marks', 'question', 'options', 'correct_answer'];
    for (const field of required) {
      if (!(field in question)) {
        return { valid: false, error: `Question missing required field: ${field}` };
      }
    }
  }
  
  return { valid: true };
}
```

### Step 2: Schema Detection and Normalization

```typescript
async function normalizeDataset(json: any[]): Promise<NormalizedQuestion[]> {
  const normalized: NormalizedQuestion[] = [];
  
  for (const question of json) {
    const adapter = getAdapter(question);
    const normalizedQuestion = adapter.normalize(question);
    const validation = adapter.validate(normalizedQuestion);
    
    if (!validation.valid) {
      throw new Error(`Validation failed for question ${question.question_number}: ${validation.error}`);
    }
    
    normalized.push(normalizedQuestion);
  }
  
  return normalized;
}
```

### Step 3: Database Transaction

```typescript
async function importDataset(normalizedQuestions: NormalizedQuestion[]): Promise<ImportResult> {
  const result: ImportResult = {
    total: normalizedQuestions.length,
    imported: 0,
    skipped: 0,
    errors: []
  };
  
  await prisma.$transaction(async (tx) => {
    for (const question of normalizedQuestions) {
      try {
        // Check if already exists
        const existing = await tx.question.findFirst({
          where: {
            session: {
              paper: {
                exam: { year: question.year },
                paper_code: question.paper_code
              },
              session_number: question.session
            },
            question_number: question.question_number
          }
        });
        
        if (existing) {
          result.skipped++;
          continue;
        }
        
        // Create or get exam
        const exam = await tx.exam.upsert({
          where: { year_department: { year: question.year, department_code: question.department } },
          update: {},
          create: {
            year: question.year,
            department_code: question.department,
            department_name: getDepartmentName(question.department)
          }
        });
        
        // Create or get paper
        const paper = await tx.paper.upsert({
          where: { exam_paper_code: { exam_id: exam.id, paper_code: question.paper_code } },
          update: {},
          create: {
            exam_id: exam.id,
            paper_code: question.paper_code,
            paper_name: getPaperName(question.paper_code),
            total_marks: 100,
            duration_minutes: 180
          }
        });
        
        // Create or get session
        const session = await tx.session.upsert({
          where: { paper_session: { paper_id: paper.id, session_number: question.session } },
          update: {},
          create: {
            paper_id: paper.id,
            session_number: question.session
          }
        });
        
        // Create or get subject
        const subject = await tx.subject.upsert({
          where: { subject_code: question.subject },
          update: {},
          create: {
            subject_code: question.subject,
            subject_name: question.subject
          }
        });
        
        // Create or get topic
        const topic = await tx.topic.upsert({
          where: { subject_topic: { subject_id: subject.id, topic_code: question.topic } },
          update: {},
          create: {
            subject_id: subject.id,
            topic_code: question.topic,
            topic_name: question.topic
          }
        });
        
        // Create question
        const createdQuestion = await tx.question.create({
          data: {
            session_id: session.id,
            subject_id: subject.id,
            topic_id: topic.id,
            question_number: question.question_number,
            section: question.section,
            type: question.type,
            marks: question.marks,
            question_text: question.question,
            difficulty: question.difficulty,
            source_page: question.source_page,
            schema_version: getAdapter(question).version,
            original_json_hash: generateHash(question)
          }
        });
        
        // Create options (if MCQ/MSQ)
        if (question.type !== 'NAT' && question.options) {
          for (const [label, text] of Object.entries(question.options)) {
            await tx.option.create({
              data: {
                question_id: createdQuestion.id,
                option_label: label,
                option_text: text
              }
            });
          }
        }
        
        // Create answer keys
        for (const answer of question.correct_answers) {
          await tx.answer_key.create({
            data: {
              question_id: createdQuestion.id,
              answer: answer,
              is_alternate: false,
              verification_status: question.verification
            }
          });
        }
        
        // Create alternate answer keys
        if (question.alternate_answers) {
          for (const answer of question.alternate_answers) {
            await tx.answer_key.create({
              data: {
                question_id: createdQuestion.id,
                answer: answer,
                is_alternate: true,
                verification_status: question.verification
              }
            });
          }
        }
        
        // Create explanation
        await tx.explanation.create({
          data: {
            question_id: createdQuestion.id,
            explanation_text: question.explanation
          }
        });
        
        // Create option explanations
        for (const [label, text] of Object.entries(question.why_others_are_wrong)) {
          await tx.option_explanation.create({
            data: {
              question_id: createdQuestion.id,
              option_label: label,
              explanation_text: text
            }
          });
        }
        
        // Create diagram if exists
        if (question.diagram && (question.diagram.description || question.diagram.source_page)) {
          await tx.diagram.create({
            data: {
              question_id: createdQuestion.id,
              description: question.diagram.description,
              source_page: question.diagram.source_page || question.diagram.original_pdf_page
            }
          });
        }
        
        // Create verification history
        await tx.verification_history.create({
          data: {
            question_id: createdQuestion.id,
            verified_by: 'import_script',
            verification_status: question.verification,
            notes: 'Imported from enriched dataset'
          }
        });
        
        result.imported++;
      } catch (error) {
        result.errors.push({
          question_number: question.question_number,
          error: error.message
        });
      }
    }
  });
  
  return result;
}
```

### Step 4: Import Logging

```typescript
async function logImport(result: ImportResult, filePath: string): Promise<void> {
  const logEntry = {
    timestamp: new Date().toISOString(),
    file: filePath,
    result: result,
    status: result.errors.length === 0 ? 'success' : 'partial_failure'
  };
  
  await fs.appendFile(
    'backend/logs/import.log',
    JSON.stringify(logEntry) + '\n'
  );
}
```

## Running the Import

### Command Line Interface

```bash
# Import a single file
npm run import -- --file Data/GATE_2021_CS_dataset_enriched.json

# Import all files
npm run import -- --all

# Import with dry-run (no database changes)
npm run import -- --file Data/GATE_2021_CS_dataset_enriched.json --dry-run

# Import with validation only
npm run import -- --file Data/GATE_2021_CS_dataset_enriched.json --validate-only
```

### Import Script

```typescript
// backend/scripts/import/importer.ts
import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';

const program = new Command();

program
  .option('--file <path>', 'Path to JSON file to import')
  .option('--all', 'Import all files in Data directory')
  .option('--dry-run', 'Validate without importing')
  .option('--validate-only', 'Only validate files')
  .parse(process.argv);

const options = program.opts();

async function main() {
  if (options.all) {
    const dataDir = path.join(process.cwd(), 'Data');
    const files = fs.readdirSync(dataDir)
      .filter(f => f.endsWith('.json'))
      .map(f => path.join(dataDir, f));
    
    for (const file of files) {
      await importFile(file, options);
    }
  } else if (options.file) {
    await importFile(options.file, options);
  } else {
    console.error('Either --file or --all must be specified');
    process.exit(1);
  }
}

async function importFile(filePath: string, options: any): Promise<void> {
  console.log(`Processing: ${filePath}`);
  
  // Step 1: Validate file
  const fileValidation = await validateFile(filePath);
  if (!fileValidation.valid) {
    console.error(`File validation failed: ${fileValidation.error}`);
    return;
  }
  
  if (options.validateOnly) {
    console.log('File validation passed');
    return;
  }
  
  // Step 2: Read and parse
  const content = await fs.readFile(filePath, 'utf-8');
  const json = JSON.parse(content);
  
  // Step 3: Normalize
  const normalized = await normalizeDataset(json);
  console.log(`Normalized ${normalized.length} questions`);
  
  if (options.dryRun) {
    console.log('Dry run complete - no database changes');
    return;
  }
  
  // Step 4: Import
  const result = await importDataset(normalized);
  
  // Step 5: Log
  await logImport(result, filePath);
  
  console.log(`Import complete: ${result.imported} imported, ${result.skipped} skipped, ${result.errors.length} errors`);
  
  if (result.errors.length > 0) {
    console.error('Errors:');
    result.errors.forEach(err => {
      console.error(`  Question ${err.question_number}: ${err.error}`);
    });
  }
}

main().catch(console.error);
```

## Validation Rules

### Required Fields Check

```typescript
const REQUIRED_FIELDS = [
  'year', 'department', 'paper', 'session', 'question_number',
  'type', 'marks', 'question', 'options', 'correct_answer'
];

function validateRequiredFields(question: any): ValidationResult {
  for (const field of REQUIRED_FIELDS) {
    if (!(field in question)) {
      return { valid: false, error: `Missing required field: ${field}` };
    }
  }
  return { valid: true };
}
```

### Type Validation

```typescript
function validateTypes(question: any): ValidationResult {
  if (typeof question.year !== 'number') {
    return { valid: false, error: 'year must be a number' };
  }
  
  if (!['MCQ', 'MSQ', 'NAT'].includes(question.type)) {
    return { valid: false, error: `Invalid type: ${question.type}` };
  }
  
  if (![1, 2].includes(question.marks)) {
    return { valid: false, error: `Invalid marks: ${question.marks}` };
  }
  
  if (!['Easy', 'Medium', 'Hard'].includes(question.difficulty)) {
    return { valid: false, error: `Invalid difficulty: ${question.difficulty}` };
  }
  
  return { valid: true };
}
```

### Question Type Specific Validation

```typescript
function validateQuestionType(question: any): ValidationResult {
  if (question.type === 'NAT') {
    // NAT questions may have null options
    return { valid: true };
  }
  
  // MCQ and MSQ must have options
  if (!question.options || typeof question.options !== 'object') {
    return { valid: false, error: 'MCQ/MSQ must have options object' };
  }
  
  const requiredOptions = ['A', 'B', 'C', 'D'];
  for (const opt of requiredOptions) {
    if (!(opt in question.options)) {
      return { valid: false, error: `Missing option: ${opt}` };
    }
  }
  
  return { valid: true };
}
```

### Answer Validation

```typescript
function validateAnswers(question: any): ValidationResult {
  if (!Array.isArray(question.correct_answer)) {
    return { valid: false, error: 'correct_answer must be an array' };
  }
  
  if (question.correct_answer.length === 0) {
    return { valid: false, error: 'correct_answer cannot be empty' };
  }
  
  // For MCQ, should have exactly one answer
  if (question.type === 'MCQ' && question.correct_answer.length > 1) {
    return { valid: false, error: 'MCQ should have exactly one correct answer' };
  }
  
  // Validate answer labels
  for (const answer of question.correct_answer) {
    if (question.type !== 'NAT' && !['A', 'B', 'C', 'D', 'MTA'].includes(answer)) {
      return { valid: false, error: `Invalid answer label: ${answer}` };
    }
  }
  
  return { valid: true };
}
```

## Error Handling

### Common Errors and Solutions

| Error | Cause | Solution |
|-------|-------|----------|
| `No adapter found for year X` | Year not in supported range | Add new adapter for this year |
| `Missing required field: X` | JSON missing field | Check source JSON file |
| `Invalid type: X` | Question type not recognized | Ensure type is MCQ, MSQ, or NAT |
| `Missing option: X` | Options object incomplete | Ensure all A, B, C, D options present |
| `Question already exists` | Duplicate import | Use --skip-existing flag or delete first |
| `Foreign key constraint failed` | Referenced entity doesn't exist | Ensure exam/paper/session exists |

### Rollback Strategy

All imports run within a database transaction. If any error occurs during import, the entire transaction is rolled back, ensuring database consistency.

```typescript
try {
  await prisma.$transaction(async (tx) => {
    // Import logic
  });
} catch (error) {
  console.error('Import failed, transaction rolled back:', error);
  throw error;
}
```

## Post-Import Verification

### Verification Queries

```sql
-- Count questions by year
SELECT year, COUNT(*) as question_count
FROM exams
JOIN papers ON papers.exam_id = exams.id
JOIN sessions ON sessions.paper_id = papers.id
JOIN questions ON questions.session_id = sessions.id
GROUP BY year
ORDER BY year;

-- Check for missing explanations
SELECT q.id, q.question_number, q.question_text
FROM questions q
LEFT JOIN explanations e ON e.question_id = q.id
WHERE e.id IS NULL;

-- Check for missing diagrams (where expected)
SELECT q.id, q.question_number, q.question_text
FROM questions q
WHERE q.question_text LIKE '%diagram%' 
AND q.id NOT IN (SELECT question_id FROM diagrams);

-- Verify answer keys
SELECT q.id, q.question_number, q.type, COUNT(ak.id) as answer_count
FROM questions q
LEFT JOIN answer_keys ak ON ak.question_id = q.id
GROUP BY q.id, q.question_number, q.type
HAVING COUNT(ak.id) = 0;
```

### Data Integrity Check

```typescript
async function verifyImport(year: number): Promise<VerificationReport> {
  const questions = await prisma.question.findMany({
    where: {
      session: {
        paper: {
          exam: { year }
        }
      }
    },
    include: {
      options: true,
      answer_keys: true,
      explanations: true,
      diagrams: true
    }
  });
  
  const report: VerificationReport = {
    total: questions.length,
    withOptions: 0,
    withAnswerKeys: 0,
    withExplanations: 0,
    withDiagrams: 0,
    issues: []
  };
  
  for (const q of questions) {
    if (q.options.length > 0) report.withOptions++;
    if (q.answer_keys.length > 0) report.withAnswerKeys++;
    if (q.explanations.length > 0) report.withExplanations++;
    if (q.diagrams.length > 0) report.withDiagrams++;
    
    // Check for issues
    if (q.type !== 'NAT' && q.options.length === 0) {
      report.issues.push(`Question ${q.question_number} missing options`);
    }
    if (q.answer_keys.length === 0) {
      report.issues.push(`Question ${q.question_number} missing answer keys`);
    }
  }
  
  return report;
}
```

## Re-importing Data

### Safe Re-import Process

1. **Backup database:**
   ```bash
   pg_dump gate_quest > backup_$(date +%Y%m%d).sql
   ```

2. **Delete existing data (optional):**
   ```sql
   -- Delete in correct order (respecting foreign keys)
   DELETE FROM verification_history;
   DELETE FROM option_explanations;
   DELETE FROM diagrams;
   DELETE FROM explanations;
   DELETE FROM answer_keys;
   DELETE FROM options;
   DELETE FROM questions WHERE session_id IN (
     SELECT id FROM sessions WHERE paper_id IN (
       SELECT id FROM papers WHERE exam_id IN (
         SELECT id FROM exams WHERE year = 2021
       )
     )
   );
   ```

3. **Re-run import:**
   ```bash
   npm run import -- --file Data/GATE_2021_CS_dataset_enriched.json
   ```

## Performance Considerations

### Batch Processing

For large datasets, process questions in batches:

```typescript
const BATCH_SIZE = 100;

for (let i = 0; i < normalizedQuestions.length; i += BATCH_SIZE) {
  const batch = normalizedQuestions.slice(i, i + BATCH_SIZE);
  await importDataset(batch);
  console.log(`Imported batch ${Math.floor(i / BATCH_SIZE) + 1}`);
}
```

### Parallel Processing

For multiple files, import in parallel (with care):

```typescript
const files = ['file1.json', 'file2.json', 'file3.json'];
await Promise.all(files.map(f => importFile(f)));
```

**Note:** Ensure files are for different years to avoid conflicts.

## Troubleshooting

### Import Hangs

If import appears to hang:
1. Check database connection
2. Review PostgreSQL logs
3. Check for long-running queries
4. Verify transaction is not deadlocked

### Memory Issues

For very large datasets:
1. Use streaming JSON parser
2. Process in smaller batches
3. Increase Node.js memory limit: `NODE_OPTIONS=--max-old-space-size=4096`

### Duplicate Key Errors

If duplicate key errors occur:
1. Check if data already exists
2. Use upsert operations instead of create
3. Add --skip-existing flag to importer

## Summary

The import process:
1. Validates JSON file structure
2. Detects schema version
3. Normalizes to unified format
4. Validates normalized data
5. Imports in database transaction
6. Logs results
7. Verifies import success

All original data is preserved immutably. Schema adapters handle version differences transparently.
