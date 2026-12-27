/**
 * Re-links questions that are already in the database to the (normalised) subject and topic written in the
 * dataset files. The importer is insert-only, so after Data/*.json subjects were normalised to the ten
 * syllabus sections this script brings existing rows in line.
 *
 *   npx ts-node -T scripts/data/sync-subjects.ts                       # dry run, all files in Data/
 *   npx ts-node -T scripts/data/sync-subjects.ts --apply               # perform the changes
 *   npx ts-node -T scripts/data/sync-subjects.ts --file ../Data/x.json
 *
 * It only changes `questions.subject_id` / `questions.topic_id` (creating the subject/topic rows when missing).
 * Nothing is deleted, no statement, option, key or id is touched. Old subject/topic rows are left in place.
 */
import fs from 'fs';
import path from 'path';
import { Command } from 'commander';
import prisma from '../../src/config/database';
import { getAdapter } from '../import/schema-adapters';
import { loadDatasetFile } from '../import/load-dataset';

async function main() {
  const program = new Command().option('--apply', 'write the changes').option('--file <path>', 'a single dataset file');
  program.parse();
  const opts = program.opts<{ apply?: boolean; file?: string }>();
  const dir = path.join(__dirname, '..', '..', '..', 'Data');
  const files = opts.file ? [opts.file] : fs.readdirSync(dir).filter(f => /\.(json|txt)$/.test(f)).sort().map(f => path.join(dir, f));
  let changed = 0, same = 0, missing = 0;

  for (const file of files) {
    const rows: any[] = loadDatasetFile(file) as any;
    let fileChanged = 0, fileMissing = 0;
    for (const raw of rows) {
      const q = getAdapter(raw).normalize(raw);
      const dbq = await prisma.question.findFirst({
        where: {
          questionNumber: q.questionNumber, section: q.section,
          session: { sessionNumber: q.session, paper: { paperCode: q.paperCode, exam: { year: q.year } } }
        },
        include: { subject: true, topic: true }
      });
      if (!dbq) { fileMissing++; continue; }
      if (dbq.subject.subjectCode === q.subject && dbq.topic.topicCode === q.topic) { same++; continue; }
      fileChanged++;
      if (!opts.apply) continue;
      const subject = await prisma.subject.upsert({ where: { subjectCode: q.subject }, update: {}, create: { subjectCode: q.subject, subjectName: q.subject } });
      const topic = await prisma.topic.upsert({
        where: { subjectId_topicCode: { subjectId: subject.id, topicCode: q.topic } }, update: {},
        create: { subjectId: subject.id, topicCode: q.topic, topicName: q.topic }
      });
      await prisma.question.update({ where: { id: dbq.id }, data: { subjectId: subject.id, topicId: topic.id } });
    }
    changed += fileChanged; missing += fileMissing;
    console.log(`${path.basename(file)}: ${fileChanged} to re-link, ${fileMissing} not in database`);
  }
  console.log(`${opts.apply ? 'applied' : 'dry run'}: relinked=${opts.apply ? changed : 0} would_relink=${opts.apply ? 0 : changed} unchanged=${same} not_in_database=${missing}`);
  await prisma.$disconnect();
}
main().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
