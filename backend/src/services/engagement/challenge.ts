import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import { DepartmentCode, inDepartment } from '../department';
import { addDaysToKey, dayDiffKeys, istDayKey } from '../../utils/dates';
import { now } from '../clock';

/** Keys an administrator or importer has flagged are never used for a challenge or a teaser. */
const DOUBTFUL = ['mta', 'needs_review', 'conflict', 'requires_visual'];

/** Single-answer MCQ with options, an undisputed key, an explanation and no figure to reproduce. */
export function verifiedQuestionWhere(department: DepartmentCode): Prisma.QuestionWhereInput {
  return {
    AND: [
      inDepartment(department),
      { type: 'MCQ', diagram: null, options: { some: {} } },
      { answerKeys: { some: { isAlternate: false }, none: { OR: DOUBTFUL.map(word => ({ verificationStatus: { contains: word, mode: 'insensitive' as const } })) } } },
      { OR: [{ explanation: { isNot: null } }, { richExplanation: { status: 'VERIFIED' } }] },
      { OR: [{ richExplanation: null }, { richExplanation: { status: { notIn: ['NEEDS_REVIEW', 'FAILED'] } } }] }
    ]
  };
}

const rank = (seed: string) => crypto.createHash('sha1').update(seed).digest('hex');
const LEVEL = { Easy: 0, Medium: 1, Hard: 2 } as const;

/** Text that reads properly in a notification or an email: short, and without typeset maths or code blocks. */
export const readableAsText = (text: string) => text.length <= 420 && !/[$\\`|]/.test(text);

/**
 * Deterministic and explainable: never repeat a question, rotate subjects (the one used longest ago),
 * prefer readable and easy questions, then the one the fewest students have already tried.
 */
export async function pickChallengeQuestion(department: DepartmentCode, day: string): Promise<string | null> {
  const [candidates, past] = await Promise.all([
    prisma.question.findMany({
      where: verifiedQuestionWhere(department),
      select: { id: true, subjectId: true, difficulty: true, questionText: true, section: true, options: { select: { optionText: true } } }
    }),
    prisma.dailyChallenge.findMany({
      where: { departmentCode: department },
      orderBy: { day: 'desc' },
      select: { questionId: true, question: { select: { subjectId: true } } }
    })
  ]);
  if (!candidates.length) return null;

  const used = new Set(past.map(p => p.questionId));
  const fresh = candidates.filter(c => !used.has(c.id));
  const pool = fresh.length ? fresh : candidates;

  // General Aptitude is a small part of the syllabus: it competes only when nothing else is left.
  const technical = pool.filter(c => c.section !== 'GA');
  const base = technical.length ? technical : pool;

  const lastUsed = new Map<string, number>();
  past.forEach((p, index) => {
    if (!lastUsed.has(p.question.subjectId)) lastUsed.set(p.question.subjectId, index);
  });
  const subjects = Array.from(new Set(base.map(c => c.subjectId)));
  subjects.sort((a, b) => (lastUsed.get(b) ?? 1e9) - (lastUsed.get(a) ?? 1e9) || rank(`${day}|${a}`).localeCompare(rank(`${day}|${b}`)));
  const inSubject = base.filter(c => c.subjectId === subjects[0]);

  const tried = await prisma.userQuestionAttempt.groupBy({
    by: ['questionId'],
    where: { questionId: { in: inSubject.map(c => c.id) }, isSkipped: false },
    _count: { _all: true }
  });
  const attempts = new Map(tried.map(t => [t.questionId, t._count._all]));
  const readable = (c: (typeof inSubject)[number]) => (readableAsText(c.questionText) && c.options.every(o => readableAsText(o.optionText)) ? 0 : 1);

  inSubject.sort(
    (a, b) =>
      readable(a) - readable(b) ||
      LEVEL[a.difficulty] - LEVEL[b.difficulty] ||
      (attempts.get(a.id) ?? 0) - (attempts.get(b.id) ?? 0) ||
      rank(`${day}|${a.id}`).localeCompare(rank(`${day}|${b.id}`))
  );
  return inSubject[0].id;
}

/** Returns the day's challenge for a department, choosing one if nobody has scheduled it. */
export async function ensureChallenge(day: string, department: DepartmentCode) {
  const existing = await prisma.dailyChallenge.findUnique({ where: { day_departmentCode: { day, departmentCode: department } } });
  if (existing) return existing;
  const questionId = await pickChallengeQuestion(department, day);
  if (!questionId) return null;
  await prisma.dailyChallenge.createMany({ data: [{ day, departmentCode: department, questionId }], skipDuplicates: true });
  return prisma.dailyChallenge.findUnique({ where: { day_departmentCode: { day, departmentCode: department } } });
}

/** A gentle first question: easy, verified, not yet attempted by this learner. */
export async function recommendQuestion(userId: string, department: DepartmentCode, subjectCode?: string): Promise<string | null> {
  const base: Prisma.QuestionWhereInput[] = [
    verifiedQuestionWhere(department),
    { userQuestionAttempts: { none: { userId, isSkipped: false } } },
    ...(subjectCode ? [{ subject: { subjectCode } }] : [])
  ];
  // Today's challenge stays unspoiled.
  base.push({ dailyChallenges: { none: { day: istDayKey(now()) } } });
  for (const extra of [{ difficulty: 'Easy' as const, section: { not: 'GA' } }, { difficulty: 'Easy' as const }, {}]) {
    const rows = await prisma.question.findMany({ where: { AND: [...base, extra] }, select: { id: true, questionText: true }, take: 200, orderBy: { id: 'asc' } });
    if (!rows.length) continue;
    const readable = rows.filter(r => readableAsText(r.questionText));
    const pool = readable.length ? readable : rows;
    pool.sort((a, b) => rank(`${userId}|${a.id}`).localeCompare(rank(`${userId}|${b.id}`)));
    return pool[0].id;
  }
  return null;
}

/** Up to five unattempted questions: same topic first, then the rest of the subject. */
export async function relatedQuestions(userId: string, questionId: string, department: DepartmentCode, take = 5) {
  const source = await prisma.question.findUnique({ where: { id: questionId }, select: { topicId: true, subjectId: true } });
  if (!source) return [];
  const select = {
    id: true, questionNumber: true, type: true, marks: true, difficulty: true, questionText: true,
    topic: { select: { topicName: true } },
    session: { select: { paper: { select: { exam: { select: { year: true } } } } } }
  } satisfies Prisma.QuestionSelect;
  const found: Array<Prisma.QuestionGetPayload<{ select: typeof select }>> = [];
  for (const scope of [{ topicId: source.topicId }, { subjectId: source.subjectId }]) {
    if (found.length >= take) break;
    const rows = await prisma.question.findMany({
      where: {
        AND: [inDepartment(department), scope, { id: { notIn: [questionId, ...found.map(f => f.id)] } }, { userQuestionAttempts: { none: { userId, isSkipped: false } } }]
      },
      select,
      orderBy: [{ difficulty: 'asc' }, { id: 'asc' }],
      take: take - found.length
    });
    found.push(...rows);
  }
  return found.map(q => ({
    id: q.id, type: q.type, marks: q.marks, difficulty: q.difficulty, topicName: q.topic.topicName,
    year: q.session.paper.exam.year, preview: q.questionText.slice(0, 160)
  }));
}

/** Streaks are counted on challenge days (India time), so a learner's own timezone cannot break them. */
export function streakFromDays(days: string[], today: string) {
  const sorted = Array.from(new Set(days)).sort();
  let longest = 0;
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run = i > 0 && dayDiffKeys(sorted[i - 1], sorted[i]) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const last = sorted[sorted.length - 1];
  // Yesterday's streak is still alive until today ends.
  const current = last && (last === today || last === addDaysToKey(today, -1)) ? run : 0;
  return { current, longest };
}

export async function challengeStats(userId: string) {
  const rows = await prisma.challengeParticipation.findMany({
    where: { userId, submittedAt: { not: null } },
    select: { isCorrect: true, challenge: { select: { day: true } } }
  });
  const completed = rows.length;
  const correct = rows.filter(r => r.isCorrect).length;
  const streak = streakFromDays(rows.map(r => r.challenge.day), istDayKey(now()));
  return { currentStreak: streak.current, longestStreak: streak.longest, completed, correct, accuracy: completed ? Math.round((correct / completed) * 100) : 0 };
}
