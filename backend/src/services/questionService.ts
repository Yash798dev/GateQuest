import prisma from '../config/database';
import { DepartmentCode, inDepartment } from './department';

export const questionListInclude: any = {
  subject: true,
  topic: true,
  options: { orderBy: { optionLabel: 'asc' } },
  diagram: true,
  session: {
    include: {
      paper: {
        include: { exam: true }
      }
    }
  }
};

export const questionDetailInclude: any = {
  ...questionListInclude,
  explanation: true,
  optionExplanations: { orderBy: { optionLabel: 'asc' } }
};

/** Removes official answer keys before a question is sent to a learner. */
export function sanitizeQuestion<T extends Record<string, any>>(question: T, includeSolutions = false): T {
  const clone: any = { ...question };
  delete clone.answerKeys;
  delete clone.questionEmbedding;
  delete clone.explanationEmbedding;
  delete clone.verificationHistory;
  if (!includeSolutions) {
    delete clone.explanation;
    delete clone.optionExplanations;
  } else {
    // Solutions are provided through the answer grading response with provenance,
    // not by the read-only question endpoints.
    delete clone.explanation;
    delete clone.optionExplanations;
  }
  return clone;
}

export interface QuestionUserState {
  attempted: boolean;
  attempts: number;
  correctAttempts: number;
  lastIsCorrect: boolean | null;
  lastAttemptAt: string | null;
  bookmarked: boolean;
  bookmarkCollection: string | null;
  bookmarkedAt: string | null;
  bookmarkNote: string | null;
  inMistakeBook: boolean;
  mistakeWrongCount: number | null;
  mistakeRevisedAt: string | null;
  lastSkipped: boolean;
}

export async function getQuestionStates(userId: string | undefined, questionIds: string[]) {
  const states: Record<string, QuestionUserState> = {};
  if (!userId || questionIds.length === 0) return states;

  for (const id of questionIds) {
    states[id] = {
      attempted: false,
      attempts: 0,
      correctAttempts: 0,
      lastIsCorrect: null,
      lastAttemptAt: null,
      bookmarked: false,
      bookmarkCollection: null,
      bookmarkedAt: null,
      bookmarkNote: null,
      inMistakeBook: false,
      mistakeWrongCount: null,
      mistakeRevisedAt: null,
      lastSkipped: false
    };
  }

  const [attempts, bookmarks, mistakes] = await Promise.all([
    prisma.userQuestionAttempt.findMany({
      where: { userId, questionId: { in: questionIds } },
      orderBy: { attemptedAt: 'desc' },
      select: {
        questionId: true,
        isCorrect: true,
        isSkipped: true,
        attemptedAt: true
      }
    }),
    prisma.userBookmark.findMany({
      where: { userId, questionId: { in: questionIds } },
      select: { questionId: true, collection: true, bookmarkedAt: true, notes: true }
    }),
    prisma.userMistake.findMany({
      where: { userId, questionId: { in: questionIds } },
      select: { questionId: true, wrongCount: true, revisedAt: true }
    })
  ]);

  const seenAttempt = new Set<string>();
  for (const attempt of attempts) {
    const state = states[attempt.questionId];
    if (!state) continue;
    if (!seenAttempt.has(attempt.questionId)) {
      seenAttempt.add(attempt.questionId);
      state.lastIsCorrect = attempt.isSkipped ? null : attempt.isCorrect;
      state.lastAttemptAt = attempt.attemptedAt.toISOString();
      state.lastSkipped = attempt.isSkipped;
    }
    if (!attempt.isSkipped) {
      state.attempted = true;
      state.attempts += 1;
      if (attempt.isCorrect) state.correctAttempts += 1;
    }
  }

  for (const bookmark of bookmarks) {
    const state = states[bookmark.questionId];
    if (!state) continue;
    state.bookmarked = true;
    state.bookmarkCollection = bookmark.collection ?? 'Saved';
    state.bookmarkedAt = bookmark.bookmarkedAt.toISOString();
    state.bookmarkNote = bookmark.notes;
  }

  for (const mistake of mistakes) {
    const state = states[mistake.questionId];
    if (!state) continue;
    state.inMistakeBook = true;
    state.mistakeWrongCount = mistake.wrongCount;
    state.mistakeRevisedAt = mistake.revisedAt ? mistake.revisedAt.toISOString() : null;
  }

  return states;
}

/** Returns the most recent (non-skipped) attempt per question for a user. */
export async function getLatestAttemptsByQuestion(userId: string, department: DepartmentCode) {
  const attempts = await prisma.userQuestionAttempt.findMany({
    where: { userId, isSkipped: false, question: inDepartment(department) },
    orderBy: { attemptedAt: 'desc' },
    select: { questionId: true, isCorrect: true, attemptedAt: true, practiceMode: true, marksObtained: true }
  });
  const latest = new Map<string, (typeof attempts)[number]>();
  for (const attempt of attempts) {
    if (!latest.has(attempt.questionId)) latest.set(attempt.questionId, attempt);
  }
  return latest;
}

export function extractKeys(answerKeys: Array<{ answer: string; isAlternate: boolean; verificationStatus: string }>) {
  const primary = answerKeys.filter(k => !k.isAlternate);
  const alternates = answerKeys.filter(k => k.isAlternate);
  const statuses = Array.from(new Set(answerKeys.map(k => k.verificationStatus).filter(Boolean)));
  return {
    correctAnswers: primary.map(k => k.answer),
    alternateAnswers: alternates.map(k => k.answer),
    verificationStatus: statuses.join('; '),
    statuses
  };
}

export function buildQuestionFilters(filters: Record<string, any>, department: DepartmentCode) {
  const and: any[] = [inDepartment(department)];
  const asArray = (value: any): string[] => {
    if (Array.isArray(value)) return value.filter(v => v !== undefined && v !== null && v !== '');
    if (value === undefined || value === null || value === '') return [];
    return [String(value)];
  };

  const pushRelation = (value: any, relation: (vals: any[]) => any) => {
    const vals = asArray(value);
    if (vals.length === 1) and.push(relation(vals));
    else if (vals.length > 1) and.push(relation(vals));
  };

  pushRelation(filters.year, vals => ({ session: { paper: { exam: { year: { in: vals.map(Number) } } } } }));
  pushRelation(filters.paper, vals => ({ session: { paper: { paperCode: { in: vals.map(String) } } } }));
  pushRelation(filters.session, vals => ({ session: { sessionNumber: { in: vals.map(Number) } } }));
  pushRelation(filters.subject, vals => ({ subject: { subjectCode: { in: vals.map(String) } } }));
  pushRelation(filters.topic, vals => ({ topic: { topicCode: { in: vals.map(String) } } }));
  pushRelation(filters.type, vals => ({ type: { in: vals.map(String) as any } }));
  pushRelation(filters.difficulty, vals => ({ difficulty: { in: vals.map(String) as any } }));
  pushRelation(filters.marks, vals => ({ marks: { in: vals.map(Number) } }));
  pushRelation(filters.section, vals => ({ section: { in: vals.map(String) } }));
  pushRelation(filters.questionId, vals => ({ id: { in: vals.map(String) } }));

  if (filters.query && String(filters.query).trim()) {
    const q = String(filters.query).trim();
    const numeric = /^\d+$/.test(q) ? Number(q) : null;
    const or: any[] = [
      { questionText: { contains: q, mode: 'insensitive' } },
      { subject: { subjectName: { contains: q, mode: 'insensitive' } } },
      { topic: { topicName: { contains: q, mode: 'insensitive' } } }
    ];
    if (numeric !== null) or.push({ questionNumber: numeric });
    and.push({ OR: or });
  }

  return { AND: and };
}
