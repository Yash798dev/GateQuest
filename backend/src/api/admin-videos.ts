/** Mounted under /api/admin, so every handler here is already behind authenticate + requireAdmin. */
import { Response, Router } from 'express';
import { Prisma, VideoMappingStatus } from '@prisma/client';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { now } from '../services/clock';
import { inDepartment, isDepartmentCode } from '../services/department';
import { autoEnabled, lastAutoStep } from '../services/videos/auto';
import { discover, runMaintenance, saveVideo, searchesUsed, searchLimit } from '../services/videos/library';
import { invalidateRecommendations } from '../services/videos/recommend';
import {
  CATEGORIES, Category, CHECKS, judge, mentions, parseScores, REVIEW_VALID_MS, sameLecture, SCORE_MAX,
  screen, Screening, TECHNICAL_MAX, thresholds
} from '../services/videos/rules';
import { fetchVideos, parseVideoId, YouTubeError, youtubeKey } from '../services/videos/youtube';

const PAGE_SIZE = 20;
const STATUSES: VideoMappingStatus[] = ['PENDING', 'AUTO_EVALUATED', 'HUMAN_REVIEWED', 'VERIFIED', 'REJECTED', 'NEEDS_REVERIFICATION'];
const AWAITING: VideoMappingStatus[] = ['PENDING', 'AUTO_EVALUATED', 'HUMAN_REVIEWED', 'NEEDS_REVERIFICATION'];

class Refused extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const YOUTUBE_STATUS = { NOT_CONFIGURED: 503, QUOTA: 429, UNREACHABLE: 502, REJECTED: 409 } as const;

const handle = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof Refused) return res.status(error.status).json({ error: error.message });
    if (error instanceof YouTubeError) return res.status(YOUTUBE_STATUS[error.kind]).json({ error: error.message, code: error.kind });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return res.status(409).json({ error: 'That already exists' });
    }
    console.error('Video admin request failed', (error as Error).message);
    return res.status(500).json({ error: 'The request failed. Please try again.' });
  }
  return undefined;
};

const text = (value: unknown, max = 1000) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const termList = (value: unknown) =>
  Array.isArray(value) ? [...new Set(value.map(v => text(v, 80)).filter(Boolean))].slice(0, 30) : [];

const router = Router();

router.get('/summary', handle(async (_req, res) => {
  const [byStatus, flagged, unavailable, used] = await Promise.all([
    prisma.videoMapping.groupBy({ by: ['status'], _count: true }),
    prisma.videoFeedback.groupBy({ by: ['videoId'], where: { resolvedAt: null, kind: { not: 'HELPFUL' } } }),
    prisma.video.count({ where: { availability: 'UNAVAILABLE' } }),
    searchesUsed()
  ]);
  res.json({
    counts: Object.fromEntries(byStatus.map(r => [r.status, r._count])),
    reported: flagged.length,
    unavailable,
    youtube: { configured: Boolean(youtubeKey()), searchesUsed: used, searchLimit: searchLimit() },
    auto: { enabled: autoEnabled(), last: await lastAutoStep() },
    rules: { ...thresholds(), scoreMax: SCORE_MAX, technicalMax: TECHNICAL_MAX, checks: CHECKS, categories: CATEGORIES }
  });
}));

router.get('/topics', handle(async (req, res) => {
  const department = req.query.department;
  if (!isDepartmentCode(department)) throw new Refused(400, 'Choose a department');
  const topics = await prisma.topic.findMany({
    where: { questions: { some: inDepartment(department) } },
    select: { id: true, topicName: true, subject: { select: { subjectName: true } } },
    orderBy: [{ subject: { subjectName: 'asc' } }, { topicName: 'asc' }]
  });
  res.json({ topics: topics.map(t => ({ id: t.id, name: t.topicName, subject: t.subject.subjectName })) });
}));

router.get('/concepts', handle(async (req, res) => {
  const department = isDepartmentCode(req.query.department) ? req.query.department : 'CS';
  const concepts = await prisma.videoConcept.findMany({
    where: { departmentCode: department },
    include: {
      topic: { select: { topicName: true, subject: { select: { subjectName: true } } } },
      _count: { select: { questions: true, mappings: { where: { status: 'VERIFIED' } } } }
    },
    orderBy: { name: 'asc' }
  });
  res.json({
    concepts: concepts.map(c => ({
      id: c.id, name: c.name, terms: c.terms, excludeTerms: c.excludeTerms, topicId: c.topicId,
      topic: c.topic?.topicName ?? null, subject: c.topic?.subject.subjectName ?? null,
      questions: c._count.questions, verified: c._count.mappings
    }))
  });
}));

router.post('/concepts', handle(async (req, res) => {
  const { departmentCode, topicId } = req.body ?? {};
  const name = text(req.body?.name, 80);
  if (!isDepartmentCode(departmentCode) || !name || typeof topicId !== 'string') throw new Refused(400, 'Give a department, topic and name');
  if (!(await prisma.question.findFirst({ where: { topicId, ...inDepartment(departmentCode) }, select: { id: true } }))) {
    throw new Refused(400, 'That topic has no questions in this department');
  }
  const concept = await prisma.videoConcept.create({
    data: { departmentCode, topicId, name, terms: termList(req.body.terms), excludeTerms: termList(req.body.excludeTerms) }
  });
  res.status(201).json(concept);
}));

/** The topic's questions, marking those already tagged and those whose text names the concept. */
router.get('/concepts/:id/questions', handle(async (req, res) => {
  const concept = await prisma.videoConcept.findUnique({ where: { id: req.params.id } });
  if (!concept) throw new Refused(404, 'Concept not found');
  const department = concept.departmentCode as 'CS' | 'EC';
  const questions = await prisma.question.findMany({
    where: {
      ...inDepartment(department),
      OR: [...(concept.topicId ? [{ topicId: concept.topicId }] : []), { videoConcepts: { some: { conceptId: concept.id } } }]
    },
    select: {
      id: true, questionText: true, questionNumber: true,
      videoConcepts: { where: { conceptId: concept.id }, select: { conceptId: true } },
      session: { select: { sessionNumber: true, paper: { select: { paperCode: true, exam: { select: { year: true } } } } } }
    },
    orderBy: [{ session: { paper: { exam: { year: 'desc' } } } }, { questionNumber: 'asc' }],
    take: 1000
  });
  res.json({
    questions: questions.map(q => ({
      id: q.id,
      label: `GATE ${q.session.paper.exam.year} ${q.session.paper.paperCode} Q${q.questionNumber}`,
      text: q.questionText.slice(0, 220),
      tagged: q.videoConcepts.length > 0,
      suggested: [concept.name, ...concept.terms].some(t => mentions(q.questionText, t))
    }))
  });
}));

router.put('/concepts/:id/questions', handle(async (req, res) => {
  const ids = req.body?.questionIds;
  if (!Array.isArray(ids) || ids.length > 1000 || ids.some(id => typeof id !== 'string')) throw new Refused(400, 'Send the question ids');
  const concept = await prisma.videoConcept.findUnique({ where: { id: req.params.id } });
  if (!concept) throw new Refused(404, 'Concept not found');
  const valid = await prisma.question.findMany({
    where: { id: { in: ids }, ...inDepartment(concept.departmentCode as 'CS' | 'EC') },
    select: { id: true }
  });
  if (valid.length !== new Set(ids).size) throw new Refused(400, 'Some questions do not belong to this department');
  await prisma.$transaction([
    prisma.questionVideoConcept.deleteMany({ where: { conceptId: concept.id } }),
    prisma.questionVideoConcept.createMany({ data: valid.map(q => ({ questionId: q.id, conceptId: concept.id })) })
  ]);
  invalidateRecommendations();
  res.json({ tagged: valid.length });
}));

router.post('/discover', handle(async (req, res) => {
  const result = await discover(String(req.body?.conceptId ?? ''), req.userId!);
  if (!result) throw new Refused(404, 'Concept not found');
  res.json(result);
}));

/** Queue a video the reviewer already knows, for a concept or for one question. Costs 1 quota unit, no search. */
router.post('/add', handle(async (req, res) => {
  const { conceptId, questionId, category } = req.body ?? {};
  const youtubeId = parseVideoId(String(req.body?.url ?? ''));
  if (!youtubeId) throw new Refused(400, 'That is not a YouTube video link');
  if (!CATEGORIES.includes(category)) throw new Refused(400, 'Choose a category');
  if (Boolean(conceptId) === Boolean(questionId)) throw new Refused(400, 'Choose one concept or one question');

  const concept = conceptId ? await prisma.videoConcept.findUnique({ where: { id: String(conceptId) } }) : null;
  if (conceptId && !concept) throw new Refused(404, 'Concept not found');
  if (questionId && !(await prisma.question.findUnique({ where: { id: String(questionId) }, select: { id: true } }))) {
    throw new Refused(404, 'Question not found');
  }
  const [found] = await fetchVideos([youtubeId]);
  if (!found) throw new Refused(404, 'YouTube has no public video with that link');
  const video = await saveVideo(found, 'manual');
  const mapping = await prisma.videoMapping.create({
    data: {
      videoId: video.id, conceptId: concept?.id, questionId: concept ? null : String(questionId), category: category as Category,
      status: 'AUTO_EVALUATED', screening: screen(found, concept) as unknown as Prisma.InputJsonValue
    }
  });
  await prisma.videoReviewLog.create({ data: { videoId: video.id, mappingId: mapping.id, action: 'ADDED', status: 'AUTO_EVALUATED', actorId: req.userId } });
  res.status(201).json({ id: mapping.id });
}));

const target = {
  concept: { select: { id: true, name: true, departmentCode: true } },
  question: { select: { id: true, questionNumber: true, questionText: true } }
};

router.get('/queue', handle(async (req, res) => {
  const filter = String(req.query.status ?? 'awaiting');
  const search = text(req.query.search, 100);
  const page = Math.max(0, Math.trunc(Number(req.query.page)) || 0);
  const and: Prisma.VideoMappingWhereInput[] = [];
  if (STATUSES.includes(filter as VideoMappingStatus)) and.push({ status: filter as VideoMappingStatus });
  else if (filter === 'awaiting') and.push({ status: { in: AWAITING }, video: { blockedAt: null } });
  else if (filter === 'reported') and.push({ video: { feedback: { some: { resolvedAt: null, kind: { not: 'HELPFUL' } } } } });
  else if (filter === 'unavailable') and.push({ video: { availability: 'UNAVAILABLE' } });
  else if (filter === 'due') and.push({ status: 'VERIFIED', reviewDueAt: { lt: now() } });
  if (search) {
    const contains = { contains: search, mode: 'insensitive' as const };
    and.push({ OR: [{ video: { title: contains } }, { video: { channelName: contains } }, { concept: { name: contains } }] });
  }
  const where = { AND: and };
  const [rows, total] = await Promise.all([
    prisma.videoMapping.findMany({ where, include: { video: true, ...target }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: page * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.videoMapping.count({ where })
  ]);
  res.json({ mappings: rows, total, pageSize: PAGE_SIZE });
}));

const load = async (id: string) => {
  const mapping = await prisma.videoMapping.findUnique({ where: { id }, include: { video: true, concept: true, question: target.question } });
  if (!mapping) throw new Refused(404, 'Recommendation not found');
  return mapping;
};
type Loaded = Awaited<ReturnType<typeof load>>;

router.get('/mappings/:id', handle(async (req, res) => {
  const mapping = await load(req.params.id);
  const [history, feedback] = await Promise.all([
    prisma.videoReviewLog.findMany({ where: { videoId: mapping.videoId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.videoFeedback.findMany({
      where: { videoId: mapping.videoId, resolvedAt: null },
      select: { id: true, kind: true, note: true, questionId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100
    })
  ]);
  const actorIds = [...new Set(history.map(h => h.actorId).filter((id): id is string => Boolean(id)))];
  const actors = new Map((await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } })).map(u => [u.id, u.email]));
  res.json({ mapping, feedback, history: history.map(h => ({ ...h, actor: h.actorId ? actors.get(h.actorId) ?? 'Removed account' : 'System' })) });
}));

/** Refuses a second copy of the same lecture for the same concept or question. */
async function refuseDuplicate(mapping: Loaded) {
  const others = await prisma.videoMapping.findMany({
    where: { id: { not: mapping.id }, status: 'VERIFIED', conceptId: mapping.conceptId, questionId: mapping.questionId },
    include: { video: { select: { title: true, durationSeconds: true } } }
  });
  if (others.some(o => sameLecture(o.video, mapping.video))) throw new Refused(409, 'The same lecture is already published here');
}

async function record(mapping: Loaded, actorId: string, action: string, data: Prisma.VideoMappingUncheckedUpdateInput & { status: VideoMappingStatus }, note: string, evidence?: object) {
  const [updated] = await prisma.$transaction([
    prisma.videoMapping.update({ where: { id: mapping.id }, data }),
    prisma.videoReviewLog.create({
      data: { videoId: mapping.videoId, mappingId: mapping.id, action, status: data.status, note: note || null, actorId, evidence: evidence as Prisma.InputJsonValue | undefined }
    })
  ]);
  invalidateRecommendations();
  return updated;
}

router.post('/mappings/:id/review', handle(async (req, res) => {
  const mapping = await load(req.params.id);
  const note = text(req.body?.note);
  if (req.body?.decision === 'reject') {
    if (!note) throw new Refused(400, 'Say why it is rejected');
    res.json(await record(mapping, req.userId!, 'REJECTED', { status: 'REJECTED', reviewNote: note, reviewedById: req.userId, reviewedAt: now() }, note));
    return;
  }
  if (req.body?.decision !== 'approve') throw new Refused(400, 'Choose approve or reject');
  const scores = parseScores(req.body.scores);
  if (!scores) throw new Refused(400, 'Give every score within its range');
  if (mapping.video.blockedAt) throw new Refused(409, 'This video is blocked');
  if (mapping.video.availability !== 'AVAILABLE') throw new Refused(409, 'This video is currently unavailable');
  const category = CATEGORIES.includes(req.body.category) ? (req.body.category as Category) : mapping.category;

  // Screen against the metadata as it is now, not as it was when the video was found.
  const screening: Screening = screen({ ...mapping.video, unplayableReason: null, isLive: false }, mapping.concept);
  const verdict = judge(scores, req.body.checks ?? {}, screening, mapping.video.durationSeconds);
  if (verdict.status === 'VERIFIED') await refuseDuplicate(mapping);
  const reason = verdict.status === 'REJECTED' ? verdict.reason : '';
  const updated = await record(
    mapping, req.userId!, 'REVIEWED',
    {
      status: verdict.status, category, totalScore: verdict.total, scores, screening: screening as unknown as Prisma.InputJsonValue,
      reviewNote: reason || note || null, reviewedById: req.userId, reviewedAt: now(),
      reviewDueAt: verdict.status === 'VERIFIED' ? new Date(now().getTime() + REVIEW_VALID_MS) : null
    },
    reason || note,
    { scores, checks: req.body.checks, screening, total: verdict.total, title: mapping.video.title }
  );
  res.json({ ...updated, reason });
}));

/** The additional review for scores between the two thresholds. */
router.post('/mappings/:id/confirm', handle(async (req, res) => {
  const mapping = await load(req.params.id);
  const note = text(req.body?.note);
  if (mapping.status !== 'HUMAN_REVIEWED') throw new Refused(409, 'Only a reviewed, unpublished video can be confirmed');
  if (!note) throw new Refused(400, 'Record why it is good enough to publish');
  if (thresholds().secondReviewer && mapping.reviewedById === req.userId) throw new Refused(409, 'A different administrator must confirm it');
  if (mapping.video.blockedAt || mapping.video.availability !== 'AVAILABLE') throw new Refused(409, 'This video cannot be published');
  await refuseDuplicate(mapping);
  res.json(await record(mapping, req.userId!, 'CONFIRMED', { status: 'VERIFIED', reviewNote: note, reviewDueAt: new Date(now().getTime() + REVIEW_VALID_MS) }, note));
}));

router.patch('/mappings/:id', handle(async (req, res) => {
  const mapping = await load(req.params.id);
  const { priority, category, reverify } = req.body ?? {};
  if (priority !== undefined && !(Number.isInteger(priority) && priority >= 0 && priority <= 100)) throw new Refused(400, 'Priority is 0 to 100');
  if (category !== undefined && !CATEGORIES.includes(category)) throw new Refused(400, 'Unknown category');
  const status: VideoMappingStatus = reverify ? 'NEEDS_REVERIFICATION' : mapping.status;
  res.json(await record(mapping, req.userId!, reverify ? 'MARKED_FOR_REVERIFICATION' : 'EDITED', { status, priority, category }, '', { priority, category }));
}));

/** Removes a video everywhere, for every concept, or lifts that. */
router.post('/videos/:id/block', handle(async (req, res) => {
  const blocked = req.body?.blocked !== false;
  const note = text(req.body?.note);
  if (blocked && !note) throw new Refused(400, 'Say why it is removed');
  const video = await prisma.video.findUnique({ where: { id: req.params.id } });
  if (!video) throw new Refused(404, 'Video not found');
  await prisma.$transaction([
    prisma.video.update({ where: { id: video.id }, data: { blockedAt: blocked ? now() : null, blockReason: blocked ? note : null } }),
    prisma.videoReviewLog.create({ data: { videoId: video.id, action: blocked ? 'BLOCKED' : 'UNBLOCKED', note: note || null, actorId: req.userId } })
  ]);
  invalidateRecommendations();
  res.json({ success: true });
}));

router.post('/videos/:id/feedback/resolve', handle(async (req, res) => {
  const { count } = await prisma.videoFeedback.updateMany({ where: { videoId: req.params.id, resolvedAt: null }, data: { resolvedAt: now() } });
  await prisma.videoReviewLog.create({ data: { videoId: req.params.id, action: 'REPORTS_RESOLVED', note: `${count} resolved`, actorId: req.userId } });
  res.json({ resolved: count });
}));

router.post('/maintenance', handle(async (_req, res) => {
  res.json(await runMaintenance());
}));

export default router;
