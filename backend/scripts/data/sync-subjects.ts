/**
 * Brings the questions that are already in the database in line with the subject and topic written in the
 * dataset files (the ten syllabus subjects and their syllabus topics, see classify-topics.ts). The importer is
 * insert-only, so this script does the re-linking.
 *
 *   npx ts-node -T scripts/data/sync-subjects.ts                       # dry run, all files in Data/
 *   npx ts-node -T scripts/data/sync-subjects.ts --apply               # re-link questions
 *   npx ts-node -T scripts/data/sync-subjects.ts --apply --prune       # ... and delete subject/topic rows nothing uses
 *   npx ts-node -T scripts/data/sync-subjects.ts --file ../Data/x.json
 *
 * Changes only `questions.subject_id` / `questions.topic_id` (creating the subject/topic rows when missing).
 * No statement, option, key, id or user data is touched. --prune additionally deletes topic rows that no question
 * uses and have no child topics, then subject rows that no question uses and that have no topics or child
 * subjects; anything still referenced is never deleted. Old rows stay in place without --prune.
 * The re-linking and the pruning run in one transaction: either all of it happens or none of it.
 */
import fs from 'fs';
import path from 'path';
import { Command } from 'commander';
import prisma from '../../src/config/database';
import { getAdapter } from '../import/schema-adapters';
import { loadDatasetFile } from '../import/load-dataset';

const keyOf = (year: number, paper: string, session: number, section: string, no: number) => `${year}|${paper}|${session}|${section}|${no}`;

async function main() {
  const program = new Command()
    .option('--apply', 'write the changes')
    .option('--prune', 'also delete subject/topic rows that nothing uses any more')
    .option('--file <path>', 'a single dataset file');
  program.parse();
  const opts = program.opts<{ apply?: boolean; prune?: boolean; file?: string }>();
  const dir = path.join(__dirname, '..', '..', '..', 'Data');
  const files = opts.file ? [opts.file] : fs.readdirSync(dir).filter(f => /\.(json|txt)$/.test(f)).sort().map(f => path.join(dir, f));

  // what the datasets say every question should be
  const wanted = new Map<string, { subject: string; topic: string; file: string }>();
  for (const file of files) {
    for (const raw of loadDatasetFile(file) as any[]) {
      const q = getAdapter(raw).normalize(raw);
      wanted.set(keyOf(q.year, q.paperCode, q.session, q.section, q.questionNumber), { subject: q.subject, topic: q.topic, file: path.basename(file) });
    }
  }

  // what the database has (one query)
  const dbQuestions = await prisma.question.findMany({
    select: {
      id: true, questionNumber: true, section: true, subjectId: true, topicId: true,
      subject: { select: { subjectCode: true } }, topic: { select: { topicCode: true } },
      session: { select: { sessionNumber: true, paper: { select: { paperCode: true, exam: { select: { year: true } } } } } }
    }
  });
  console.log(`datasets: ${wanted.size} questions   database: ${dbQuestions.length} questions`);

  const subjectIds = new Map((await prisma.subject.findMany({ select: { id: true, subjectCode: true } })).map(s => [s.subjectCode, s.id]));
  const topicIds = new Map((await prisma.topic.findMany({ select: { id: true, subjectId: true, topicCode: true } })).map(t => [`${t.subjectId}|${t.topicCode}`, t.id]));

  const perFile = new Map<string, { relink: number; same: number }>();
  const moves: Array<{ id: string; subject: string; topic: string }> = [];
  const stillUsed = new Set<string>(); // subject / topic ids referenced after the sync
  let notInDatasets = 0, same = 0;
  const seen = new Set<string>();
  for (const dbq of dbQuestions) {
    const k = keyOf(dbq.session.paper.exam.year, dbq.session.paper.paperCode, dbq.session.sessionNumber, dbq.section, dbq.questionNumber);
    const want = wanted.get(k);
    if (!want) { notInDatasets++; stillUsed.add(`s:${dbq.subjectId}`); stillUsed.add(`t:${dbq.topicId}`); continue; }
    seen.add(k);
    const f = perFile.get(want.file) ?? { relink: 0, same: 0 };
    perFile.set(want.file, f);
    if (dbq.subject.subjectCode === want.subject && dbq.topic.topicCode === want.topic) { f.same++; same++; stillUsed.add(`s:${dbq.subjectId}`); stillUsed.add(`t:${dbq.topicId}`); continue; }
    f.relink++;
    moves.push({ id: dbq.id, subject: want.subject, topic: want.topic });
  }
  for (const [file, f] of [...perFile].sort()) console.log(`${file}: ${f.relink} to re-link, ${f.same} already correct`);
  console.log(`dataset questions missing from the database: ${wanted.size - seen.size}; database questions not in the datasets (left alone): ${notInDatasets}`);

  const newSubjects = new Set(moves.map(m => m.subject).filter(s => !subjectIds.has(s)));
  const newTopics = new Set(moves.map(m => `${m.subject}|${m.topic}`).filter(k => { const [s, t] = k.split('|'); const sid = subjectIds.get(s); return !sid || !topicIds.has(`${sid}|${t}`); }));
  console.log(`re-link ${moves.length} questions; create ${newSubjects.size} subjects and ${newTopics.size} topics`);

  if (opts.apply) {
    // creating rows is additive and safe to do before the transaction
    for (const m of moves) {
      let sid = subjectIds.get(m.subject);
      if (!sid) { sid = (await prisma.subject.create({ data: { subjectCode: m.subject, subjectName: m.subject } })).id; subjectIds.set(m.subject, sid); }
      if (!topicIds.has(`${sid}|${m.topic}`)) topicIds.set(`${sid}|${m.topic}`, (await prisma.topic.create({ data: { subjectId: sid, topicCode: m.topic, topicName: m.topic } })).id);
    }
  }
  const targetOf = (m: { subject: string; topic: string }) => {
    const sid = subjectIds.get(m.subject), tid = sid ? topicIds.get(`${sid}|${m.topic}`) : undefined;
    return { sid, tid };
  };
  for (const m of moves) { const { sid, tid } = targetOf(m); if (sid) stillUsed.add(`s:${sid}`); if (tid) stillUsed.add(`t:${tid}`); }

  // rows nothing will use after the sync
  const allTopics = await prisma.topic.findMany({ select: { id: true, topicCode: true, parentTopicId: true, subject: { select: { subjectCode: true } } } });
  const allSubjects = await prisma.subject.findMany({ select: { id: true, subjectCode: true, parentSubjectId: true } });
  const parentTopics = new Set(allTopics.map(t => t.parentTopicId).filter(Boolean) as string[]);
  const parentSubjects = new Set(allSubjects.map(s => s.parentSubjectId).filter(Boolean) as string[]);
  const deadTopics = allTopics.filter(t => !stillUsed.has(`t:${t.id}`) && !parentTopics.has(t.id));
  const deadTopicIds = new Set(deadTopics.map(t => t.id));
  const subjectsWithTopics = new Set(allTopics.filter(t => !deadTopicIds.has(t.id)).map(t => (allSubjects.find(s => s.subjectCode === t.subject.subjectCode))!.id));
  const deadSubjects = allSubjects.filter(s => !stillUsed.has(`s:${s.id}`) && !subjectsWithTopics.has(s.id) && !parentSubjects.has(s.id));
  console.log(`unused after the sync: ${deadTopics.length} topics, ${deadSubjects.length} subjects${opts.prune ? '' : ' (kept; pass --prune to delete them)'}`);
  if (deadSubjects.length) console.log(`   subjects: ${deadSubjects.map(s => s.subjectCode).sort().join(' | ')}`);

  if (!opts.apply) { console.log('dry run: nothing written'); await prisma.$disconnect(); return; }

  await prisma.$transaction([
    ...moves.map(m => { const { sid, tid } = targetOf(m); return prisma.question.update({ where: { id: m.id }, data: { subjectId: sid!, topicId: tid! } }); }),
    ...(opts.prune
      ? [prisma.topic.deleteMany({ where: { id: { in: deadTopics.map(t => t.id) } } }), prisma.subject.deleteMany({ where: { id: { in: deadSubjects.map(s => s.id) } } })]
      : [])
  ]);
  console.log(`applied: relinked=${moves.length} unchanged=${same}${opts.prune ? ` deleted_topics=${deadTopics.length} deleted_subjects=${deadSubjects.length}` : ''}`);
  await prisma.$disconnect();
}
main().catch(async e => { console.error(e); await prisma.$disconnect(); process.exit(1); });
