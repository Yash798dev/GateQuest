/**
 *   npm run videos:evaluate -- export sheet.csv   what students currently see for every tagged question
 *   npm run videos:evaluate -- score sheet.csv    measures, once reviewers have filled in yes / no / wrong
 */
import fs from 'fs';
import prisma from '../../src/config/database';
import { toDepartment } from '../../src/services/department';
import { recommendationsFor } from '../../src/services/videos/recommend';
import { measure, readSheet, toCsv } from './metrics';

async function main() {
  const [command, file] = process.argv.slice(2);
  if (!file || !['export', 'score'].includes(command)) throw new Error('Usage: export|score <file.csv>');

  if (command === 'score') {
    console.log(measure(readSheet(fs.readFileSync(file, 'utf8'))));
    const [videos, unavailable] = await Promise.all([prisma.video.count(), prisma.video.count({ where: { availability: 'UNAVAILABLE' } })]);
    console.log('videoAvailability', videos ? Number(((videos - unavailable) / videos).toFixed(3)) : null);
    return;
  }

  const questions = await prisma.question.findMany({
    where: { videoConcepts: { some: {} } },
    select: {
      id: true, questionNumber: true,
      session: { select: { paper: { select: { paperCode: true, exam: { select: { year: true, departmentCode: true } } } } } }
    }
  });
  const rows = [];
  for (const q of questions) {
    const { paper } = q.session;
    const label = `GATE ${paper.exam.year} ${paper.paperCode} Q${q.questionNumber} (${q.id})`;
    const result = await recommendationsFor(q.id, toDepartment(paper.exam.departmentCode));
    const top = result?.top ?? [];
    if (!top.length) rows.push({ question: label, position: 0, videoId: '', title: '', reviewer1: '', reviewer2: '' });
    top.forEach((v, i) => rows.push({ question: label, position: i + 1, videoId: v.youtubeVideoId, title: v.title, reviewer1: '', reviewer2: '' }));
  }
  fs.writeFileSync(file, toCsv(rows));
  console.log(`${rows.length} rows for ${questions.length} questions written to ${file}`);
}

main()
  .catch(e => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
