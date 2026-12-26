import { Request, Response } from 'express';
import prisma from '../config/database';

// Returns the full content hierarchy: year -> department -> paper -> session,
// plus subject/topic question counts for browsing and coverage displays.
export const getCatalog = async (_req: Request, res: Response) => {
  try {
    const exams = await prisma.exam.findMany({
      orderBy: [{ year: 'desc' }, { departmentCode: 'asc' }],
      include: {
        papers: {
          orderBy: { paperCode: 'asc' },
          include: {
            sessions: {
              orderBy: { sessionNumber: 'asc' },
              include: { _count: { select: { questions: true } } }
            },
            _count: { select: { sessions: true } }
          }
        }
      }
    });

    const [subjectCounts, topicCounts] = await Promise.all([
      prisma.question.groupBy({
        by: ['subjectId'],
        _count: { _all: true }
      }),
      prisma.question.groupBy({
        by: ['topicId'],
        _count: { _all: true }
      })
    ]);

    const subjects = await prisma.subject.findMany({
      select: { id: true, subjectCode: true, subjectName: true }
    });
    const topics = await prisma.topic.findMany({
      select: { id: true, topicCode: true, topicName: true, subjectId: true }
    });

    const subjectCountMap = new Map(subjectCounts.map(s => [s.subjectId, s._count._all]));
    const topicCountMap = new Map(topicCounts.map(t => [t.topicId, t._count._all]));
    const subjectById = new Map(subjects.map(s => [s.id, s]));

    res.json({
      exams: exams.map(e => ({
        year: e.year,
        departmentCode: e.departmentCode,
        departmentName: e.departmentName,
        papers: e.papers.map(p => ({
          id: p.id,
          paperCode: p.paperCode,
          paperName: p.paperName,
          totalMarks: p.totalMarks,
          durationMinutes: p.durationMinutes,
          sessions: p.sessions.map(s => ({
            id: s.id,
            sessionNumber: s.sessionNumber,
            questionCount: s._count.questions
          }))
        }))
      })),
      subjects: subjects.map(s => ({
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        questionCount: subjectCountMap.get(s.id) ?? 0
      })),
      topics: topics.map(t => ({
        topicCode: t.topicCode,
        topicName: t.topicName,
        subjectCode: subjectById.get(t.subjectId)?.subjectCode ?? null,
        subjectName: subjectById.get(t.subjectId)?.subjectName ?? null,
        questionCount: topicCountMap.get(t.id) ?? 0
      }))
    });
  } catch (error) {
    console.error('Error fetching catalog:', error);
    res.status(500).json({ error: 'Failed to fetch catalog' });
  }
};
