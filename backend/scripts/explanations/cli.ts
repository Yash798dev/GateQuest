/**
 * Pre-written explanation tooling (no AI calls anywhere).
 *   npx ts-node scripts/explanations/cli.ts validate --dataset ../Data/gate_2016_cs_dataset.json --dir content/explanations/gate_2016_cs
 *   npx ts-node scripts/explanations/cli.ts import   --dataset ... --dir ...     (writes to DATABASE_URL)
 *   npx ts-node scripts/explanations/cli.ts progress --dataset ... --dir ...
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { PrismaClient, ExplanationStatus } from '@prisma/client';
import { AuthoredEntry, DatasetQuestion, datasetKey, entryKey, keyMatches, parseAuthoredFile, toContent, validateEntry } from '../../src/services/explanations/format';

import { loadDatasetFile } from '../import/load-dataset';
import { normalizePaperCode } from '../import/schema-adapters';

dotenv.config();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function loadDataset(file: string): DatasetQuestion[] {
  return loadDatasetFile(file);
}

function loadEntries(dir: string): { entries: AuthoredEntry[]; files: Map<string, string> } {
  const entries: AuthoredEntry[] = [];
  const files = new Map<string, string>();
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.exp.txt')).sort()) {
    for (const e of parseAuthoredFile(fs.readFileSync(path.join(dir, f), 'utf8'), f)) {
      entries.push(e);
      files.set(entryKey(e), f);
    }
  }
  return { entries, files };
}

function check(dataset: DatasetQuestion[], entries: AuthoredEntry[]) {
  const dsMap = new Map(dataset.map(q => [datasetKey(q), q]));
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const k = entryKey(e);
    if (seen.has(k)) problems.push(`[${k}] written twice`);
    seen.add(k);
    problems.push(...validateEntry(e, dsMap.get(k)));
  }
  const missing = dataset.filter(q => !seen.has(datasetKey(q)));
  return { problems, missing, dsMap };
}

async function main() {
  const cmd = process.argv[2];
  const datasetFile = arg('dataset');
  const dir = arg('dir');
  if (!cmd || !datasetFile || !dir) {
    console.error('usage: cli.ts <validate|import|progress> --dataset <file.json> --dir <folder>');
    process.exit(1);
  }
  const dataset = loadDataset(datasetFile);
  const { entries, files } = loadEntries(dir);
  const { problems, missing, dsMap } = check(dataset, entries);

  if (cmd === 'validate') {
    problems.forEach(p => console.log('PROBLEM', p));
    const by = (s: string) => entries.filter(e => e.status === s).length;
    console.log(`dataset=${dataset.length} written=${entries.length} verified=${by('verified')} review=${by('review')} prepared=${by('prepared')} missing=${missing.length} problems=${problems.length}`);
    if (missing.length && arg('show-missing')) missing.forEach(q => console.log('  missing', datasetKey(q)));
    process.exit(problems.length ? 1 : 0);
  }

  const prisma = new PrismaClient({ log: ['error'] });
  try {
    if (cmd === 'import') {
      if (problems.length) {
        problems.forEach(p => console.log('PROBLEM', p));
        console.error(`Refusing to import: ${problems.length} validation problem(s). Fix them first.`);
        process.exit(1);
      }
      let stored = 0, notInDb = 0;
      const absent: string[] = [];
      for (const e of entries) {
        const q = dsMap.get(entryKey(e))!;
        const row = await prisma.question.findFirst({
          where: { questionNumber: e.number, section: e.section, session: { sessionNumber: e.session, paper: { paperCode: normalizePaperCode(e.paper, e.year), exam: { year: e.year } } } },
          include: { answerKeys: true }
        });
        // Identity guard: the stored statement must be the dataset statement, never a different question.
        if (!row || row.questionText.trim() !== q.question.trim()) {
          notInDb++;
          absent.push(entryKey(e));
          continue;
        }
        const dbKeys = row.answerKeys.filter(k => !k.isAlternate).map(k => k.answer);
        const matches = keyMatches(e, { ...q, correct_answer: q.type === 'NAT' ? null : dbKeys, accepted_min: q.accepted_min, accepted_max: q.accepted_max });
        const status: ExplanationStatus = e.status === 'verified' && matches ? 'VERIFIED' : e.status === 'review' || !matches ? 'NEEDS_REVIEW' : 'PREPARED';
        await prisma.questionExplanation.upsert({
          where: { questionId: row.id },
          create: { questionId: row.id, status, content: toContent(e) as object, derivedAnswer: e.derived, keyMatches: matches, reviewNote: e.note, sourceBatch: files.get(entryKey(e)), verifiedAt: status === 'VERIFIED' ? new Date() : null },
          update: { status, content: toContent(e) as object, derivedAnswer: e.derived, keyMatches: matches, reviewNote: e.note, sourceBatch: files.get(entryKey(e)), verifiedAt: status === 'VERIFIED' ? new Date() : null, contentVersion: { increment: 1 } }
        });
        stored++;
      }
      console.log(`stored=${stored} not_in_database=${notInDb}`);
      absent.forEach(k => console.log('  not in database (explanation kept in files):', k));
      return;
    }

    if (cmd === 'progress') {
      const rows = await prisma.questionExplanation.groupBy({ by: ['status'], _count: { _all: true } });
      const inDb = await prisma.question.count({ where: { session: { paper: { exam: { year: dataset[0].year } } } } });
      console.log(JSON.stringify({
        datasetQuestions: dataset.length,
        questionsInDatabaseForYear: inDb,
        explanationsWritten: entries.length,
        remainingToWrite: missing.length,
        validationProblems: problems.length,
        storedInDatabaseByStatus: Object.fromEntries(rows.map(r => [r.status, r._count._all]))
      }, null, 2));
      return;
    }
    console.error('unknown command');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
