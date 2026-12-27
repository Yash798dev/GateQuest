import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import prisma from '../../src/config/database';
import { getAdapter, generateHash, getDepartmentName, getPaperName, NormalizedQuestion } from './schema-adapters';
import { parseDatasetText } from './load-dataset';
import { validateFile, validateNormalized, validateQuestionType, validateAnswers } from './validator';

interface ImportResult {
  total: number;
  imported: number;
  skipped: number;
  errors: Array<{ questionNumber: number; error: string }>;
}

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
                paperCode: question.paperCode
              },
              sessionNumber: question.session
            },
            questionNumber: question.questionNumber
          }
        });

        if (existing) {
          result.skipped++;
          continue;
        }

        // Create or get exam
        const exam = await tx.exam.upsert({
          where: { year_departmentCode: { year: question.year, departmentCode: question.department } },
          update: {},
          create: {
            year: question.year,
            departmentCode: question.department,
            departmentName: getDepartmentName(question.department)
          }
        });

        // Create or get paper
        const paper = await tx.paper.upsert({
          where: { examId_paperCode: { examId: exam.id, paperCode: question.paperCode } },
          update: {},
          create: {
            examId: exam.id,
            paperCode: question.paperCode,
            paperName: getPaperName(question.paperCode),
            totalMarks: 100,
            durationMinutes: 180
          }
        });

        // Create or get session
        const session = await tx.session.upsert({
          where: { paperId_sessionNumber: { paperId: paper.id, sessionNumber: question.session } },
          update: {},
          create: {
            paperId: paper.id,
            sessionNumber: question.session
          }
        });

        // Create or get subject
        const subject = await tx.subject.upsert({
          where: { subjectCode: question.subject },
          update: {},
          create: {
            subjectCode: question.subject,
            subjectName: question.subject
          }
        });

        // Create or get topic
        const topic = await tx.topic.upsert({
          where: { subjectId_topicCode: { subjectId: subject.id, topicCode: question.topic } },
          update: {},
          create: {
            subjectId: subject.id,
            topicCode: question.topic,
            topicName: question.topic
          }
        });

        // Create question
        const createdQuestion = await tx.question.create({
          data: {
            sessionId: session.id,
            subjectId: subject.id,
            topicId: topic.id,
            questionNumber: question.questionNumber,
            section: question.section,
            type: question.type,
            marks: question.marks,
            questionText: question.questionText,
            difficulty: question.difficulty,
            sourcePage: question.sourcePage,
            schemaVersion: question.schemaVersion,
            originalJsonHash: generateHash(question)
          }
        });

        // Create options (if MCQ/MSQ)
        if (question.type !== 'NAT' && question.options) {
          for (const [label, text] of Object.entries(question.options)) {
            await tx.option.create({
              data: {
                questionId: createdQuestion.id,
                optionLabel: label,
                optionText: text
              }
            });
          }
        }

        // Create answer keys
        for (const answer of question.correctAnswers ?? []) {
          await tx.answerKey.create({
            data: {
              questionId: createdQuestion.id,
              answer: answer,
              isAlternate: false,
              verificationStatus: question.verification
            }
          });
        }

        // Create alternate answer keys
        if (question.alternateAnswers) {
          for (const answer of question.alternateAnswers) {
            await tx.answerKey.create({
              data: {
                questionId: createdQuestion.id,
                answer: answer,
                isAlternate: true,
                verificationStatus: question.verification
              }
            });
          }
        }

        // Create explanation
        await tx.explanation.create({
          data: {
            questionId: createdQuestion.id,
            explanationText: question.explanation
          }
        });

        // Create option explanations
        for (const [label, text] of Object.entries(question.whyOthersAreWrong)) {
          await tx.optionExplanation.create({
            data: {
              questionId: createdQuestion.id,
              optionLabel: label,
              explanationText: text
            }
          });
        }

        // Create diagram if exists
        if (question.diagram && (question.diagram.description || question.diagram.sourcePage || question.diagram.filePath)) {
          await tx.diagram.create({
            data: {
              questionId: createdQuestion.id,
              description: question.diagram.description,
              sourcePage: question.diagram.sourcePage || question.diagram.originalPdfPage,
              filePath: question.diagram.filePath ?? null,
              fileType: question.diagram.filePath ? 'image/png' : null
            }
          });
        }

        // Create verification history
        await tx.verificationHistory.create({
          data: {
            questionId: createdQuestion.id,
            verifiedBy: 'import_script',
            verificationStatus: question.verification,
            notes: 'Imported from enriched dataset'
          }
        });

        result.imported++;
      } catch (error: any) {
        result.errors.push({
          questionNumber: question.questionNumber,
          error: error.message
        });
      }
    }
  }, { maxWait: 30000, timeout: 600000 });

  return result;
}

async function normalizeDataset(json: any[]): Promise<NormalizedQuestion[]> {
  const normalized: NormalizedQuestion[] = [];

  for (const question of json) {
    const adapter = getAdapter(question);
    const normalizedQuestion = adapter.normalize(question);
    
    const validation = validateNormalized(normalizedQuestion);
    if (!validation.valid) {
      throw new Error(`Validation failed for question ${question.question_number}: ${validation.error}`);
    }

    const typeValidation = validateQuestionType(normalizedQuestion);
    if (!typeValidation.valid) {
      throw new Error(`Type validation failed for question ${question.question_number}: ${typeValidation.error}`);
    }

    const answerValidation = validateAnswers(normalizedQuestion);
    if (!answerValidation.valid) {
      throw new Error(`Answer validation failed for question ${question.question_number}: ${answerValidation.error}`);
    }

    normalized.push(normalizedQuestion);
  }

  return normalized;
}

async function importFile(filePath: string, options: any): Promise<void> {
  console.log(`Processing: ${filePath}`);

  // Step 1: Validate file
  const content = await fs.promises.readFile(filePath, 'utf-8');
  const json = parseDatasetText(content);

  const fileValidation = validateFile(json);
  if (!fileValidation.valid) {
    console.error(`File validation failed: ${fileValidation.error}`);
    return;
  }

  if (options.validateOnly) {
    console.log('File validation passed');
    return;
  }

  // Step 2: Normalize
  const normalized = await normalizeDataset(json);
  console.log(`Normalized ${normalized.length} questions`);

  if (options.dryRun) {
    console.log('Dry run complete - no database changes');
    return;
  }

  // Step 3: Import
  const result = await importDataset(normalized);

  // Step 4: Log
  console.log(`Import complete: ${result.imported} imported, ${result.skipped} skipped, ${result.errors.length} errors`);

  if (result.errors.length > 0) {
    console.error('Errors:');
    result.errors.forEach(err => {
      console.error(`  Question ${err.questionNumber}: ${err.error}`);
    });
  }
}

async function main(): Promise<void> {
  const program = new Command();

  program
    .option('--file <path>', 'Path to JSON file to import')
    .option('--all', 'Import all files in Data directory')
    .option('--dry-run', 'Validate without importing')
    .option('--validate-only', 'Only validate files')
    .parse(process.argv);

  const options = program.opts();

  if (options.all) {
    const dataDir = path.join(process.cwd(), '..', 'Data');
    const files = (await fs.promises.readdir(dataDir))
      .filter((f: string) => f.endsWith('.json') || /_dataset_enriched\.txt$/.test(f))
      .map((f: string) => path.join(dataDir, f));

    for (const file of files) {
      await importFile(file, options);
    }
  } else if (options.file) {
    await importFile(options.file, options);
  } else {
    console.error('Either --file or --all must be specified');
    process.exit(1);
  }

  await prisma.$disconnect();
}

main().catch(console.error);
