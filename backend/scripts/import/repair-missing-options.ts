/**
 * Restores option rows (and official answer keys) that are MISSING for questions already in the database.
 * Insert-only: it never edits or deletes anything, and only touches a question when the stored statement is
 * identical to the dataset statement (so it can never attach options to a different question).
 *
 *   npx ts-node scripts/import/repair-missing-options.ts --file ../Data/gate_2016_cs_dataset.json          (report only)
 *   npx ts-node scripts/import/repair-missing-options.ts --file ../Data/gate_2016_cs_dataset.json --apply  (writes)
 */
import fs from 'fs';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { getAdapter } from './schema-adapters';
import { loadDatasetFile } from './load-dataset';

dotenv.config();
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : undefined; };
const files = process.argv.flatMap((a, i, all) => (a === '--file' ? [all[i + 1]] : []));
const apply = process.argv.includes('--apply');

async function main() {
  if (files.length === 0) { console.error('usage: repair-missing-options.ts --file <dataset.json> [--file ...] [--apply]'); process.exit(1); }
  const prisma = new PrismaClient({ log: ['error'] });
  const totals = { checked: 0, mcqMissingOptions: 0, optionsRestored: 0, missingAnswerKeys: 0, keysRestored: 0, notInDatabase: 0, textMismatch: 0 };
  try {
    for (const file of files) {
      const rows: any[] = loadDatasetFile(file);
      for (const raw of rows) {
        const n = getAdapter(raw).normalize(raw);
        totals.checked++;
        const q = await prisma.question.findFirst({
          where: { questionNumber: n.questionNumber, section: n.section, session: { sessionNumber: n.session, paper: { paperCode: n.paperCode, exam: { year: n.year } } } },
          include: { options: true, answerKeys: true }
        });
        if (!q) { totals.notInDatabase++; continue; }
        if (q.questionText.trim() !== n.questionText.trim()) { totals.textMismatch++; console.log(`  SKIP (statement differs) ${n.year} ${n.paperCode} ${n.section} Q${n.questionNumber}`); continue; }

        if (n.type !== 'NAT' && n.options && q.options.length === 0) {
          totals.mcqMissingOptions++;
          console.log(`  ${apply ? 'RESTORE' : 'WOULD RESTORE'} options ${Object.keys(n.options).join('')} -> ${n.year} ${n.paperCode} ${n.section} Q${n.questionNumber}`);
          if (apply) {
            await prisma.option.createMany({ data: Object.entries(n.options).map(([optionLabel, optionText]) => ({ questionId: q.id, optionLabel, optionText })) });
            totals.optionsRestored += Object.keys(n.options).length;
          }
        }
        if (q.answerKeys.length === 0 && n.correctAnswers && n.correctAnswers.length > 0) {
          totals.missingAnswerKeys++;
          console.log(`  ${apply ? 'RESTORE' : 'WOULD RESTORE'} answer key ${n.correctAnswers.join(',')} -> ${n.year} ${n.paperCode} ${n.section} Q${n.questionNumber}`);
          if (apply) {
            await prisma.answerKey.createMany({
              data: [
                ...n.correctAnswers.map(answer => ({ questionId: q.id, answer, isAlternate: false, verificationStatus: n.verification })),
                ...(n.alternateAnswers ?? []).map(answer => ({ questionId: q.id, answer, isAlternate: true, verificationStatus: n.verification }))
              ]
            });
            totals.keysRestored += n.correctAnswers.length;
          }
        }
      }
    }
    console.log(JSON.stringify({ mode: apply ? 'APPLIED' : 'REPORT ONLY (nothing written; add --apply)', ...totals }, null, 1));
  } finally {
    await prisma.$disconnect();
  }
}
main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
