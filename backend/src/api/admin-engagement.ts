import { Request, Response, Router } from 'express';
import { Prisma } from '@prisma/client';
import { z, ZodError } from 'zod';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { writeAudit } from '../services/security/events';
import { now } from '../services/clock';
import { DEPARTMENTS, DepartmentCode } from '../services/department';
import { addDaysToKey, istDayKey } from '../utils/dates';
import { extractKeys, sanitizeQuestion, questionListInclude } from '../services/questionService';
import { dailySeries, funnel, overview, performance, readRange } from '../services/engagement/analytics';
import { AUDIENCES, FactsFilter, SEGMENT_LABELS, countFacts, inactiveDays, queryFacts } from '../services/engagement/audience';
import { CATEGORIES, CHANNELS, audienceFor, compose, ensureCampaigns, previewRecipients, processQueue, queueAdminSend, queueCustom } from '../services/engagement/campaigns';
import { challengeStats, ensureChallenge, verifiedQuestionWhere } from '../services/engagement/challenge';
import { emailConfigured, sendEmail } from '../services/engagement/email';
import { cronSecret, frontendUrl, publicApiUrl, emailWebhookSecret, emailConfig } from '../services/engagement/env';
import { pushConfigured, sendPush } from '../services/engagement/push';
import { getEngagementSettings, saveEngagementSettings } from '../services/engagement/settings';
import { runTick } from '../services/engagement/jobs';

class Invalid extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Every handler reports validation problems as 4xx and everything else as a logged 500. */
const handle = (fn: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    await fn(req as AuthRequest, res);
    return undefined;
  } catch (error) {
    if (error instanceof Invalid) return res.status(error.status).json({ error: error.message });
    if (error instanceof ZodError) return res.status(400).json({ error: `${error.issues[0].path.join('.')}: ${error.issues[0].message}` });
    console.error('Engagement admin error:', (error as Error).message);
    return res.status(500).json({ error: 'The request could not be completed' });
  }
};

const audit = (req: AuthRequest, action: string, resourceType: string, resourceId?: string, metadata?: Record<string, unknown>) =>
  writeAudit({ actorUserId: req.userId, action, resourceType, resourceId, metadata });

const router = Router();

// ------------------------------------------------------------------ overview & analytics

router.get('/overview', handle(async (req, res) => {
  const range = readRange(req.query.from, req.query.to);
  res.json({ ...(await overview(range)), series: await dailySeries(range) });
}));

router.get('/analytics', handle(async (req, res) => {
  const range = readRange(req.query.from, req.query.to);
  const [campaigns, stages] = await Promise.all([performance(range), funnel(range)]);
  res.json({ range, campaigns, funnel: stages });
}));

router.get('/deliveries', handle(async (req, res) => {
  const page = Math.max(0, Number(req.query.page) || 0);
  const where: Prisma.DeliveryWhereInput = {};
  if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status;
  if (typeof req.query.channel === 'string' && req.query.channel) where.channel = req.query.channel;
  if (typeof req.query.userId === 'string' && req.query.userId) where.userId = req.query.userId;
  if (typeof req.query.campaignId === 'string' && req.query.campaignId) where.campaignId = req.query.campaignId;
  const [rows, total] = await Promise.all([
    prisma.delivery.findMany({ where, orderBy: { createdAt: 'desc' }, take: 25, skip: page * 25, include: { campaign: { select: { name: true } }, user: { select: { email: true, fullName: true } } } }),
    prisma.delivery.count({ where })
  ]);
  res.json({
    total,
    deliveries: rows.map(r => ({
      id: r.id, campaign: r.campaign.name, email: r.user.email, name: r.user.fullName, channel: r.channel, status: r.status, subject: r.subject, error: r.error,
      attempts: r.attempts, createdAt: r.createdAt, sentAt: r.sentAt, deliveredAt: r.deliveredAt, openedAt: r.openedAt, clickedAt: r.clickedAt
    }))
  });
}));

// ------------------------------------------------------------------ users

function userFilter(query: Request['query']): FactsFilter {
  const pick = <T extends string>(value: unknown, allowed: readonly T[]) => (allowed.includes(value as T) ? (value as T) : undefined);
  return {
    audience: pick(query.audience, AUDIENCES),
    registered: pick(query.registered, ['today', 'week', 'month'] as const),
    push: pick(query.push, ['enabled', 'disabled'] as const),
    email: pick(query.email, ['subscribed', 'unsubscribed'] as const),
    search: typeof query.search === 'string' && query.search.trim() ? query.search.trim().slice(0, 100) : undefined
  };
}

const userRow = (u: Awaited<ReturnType<typeof queryFacts>>[number]) => ({
  id: u.id, name: u.fullName, email: u.email, department: u.department, registeredAt: u.createdAt, lastLoginAt: u.lastLoginAt,
  lastActivityAt: u.lastVisitAt, totalAttempts: u.totalAttempts, lastAttemptAt: u.lastAttemptAt, inactiveDays: inactiveDays(u),
  pushPermission: u.pushPermission, pushSubscribed: u.hasPushDevice && u.pushEnabled, emailSubscribed: u.emailEnabled,
  segment: u.segment, segmentLabel: SEGMENT_LABELS[u.segment]
});

router.get('/users', handle(async (req, res) => {
  const filter = userFilter(req.query);
  const page = Math.max(0, Number(req.query.page) || 0);
  const [users, total] = await Promise.all([
    queryFacts(filter, { sort: String(req.query.sort ?? ''), dir: String(req.query.dir ?? ''), limit: 20, offset: page * 20 }),
    countFacts(filter)
  ]);
  res.json({ total, pageSize: 20, users: users.map(userRow) });
}));

/** Spreadsheet programs run cells that start with = + - @, so those are prefixed. */
const csvCell = (value: unknown) => {
  let text = value instanceof Date ? value.toISOString() : String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

router.get('/users.csv', handle(async (req, res) => {
  const users = (await queryFacts(userFilter(req.query), { limit: 20000 })).map(userRow);
  const columns = ['name', 'email', 'department', 'registeredAt', 'lastLoginAt', 'lastActivityAt', 'totalAttempts', 'lastAttemptAt', 'inactiveDays', 'pushPermission', 'pushSubscribed', 'emailSubscribed', 'segmentLabel'] as const;
  await audit(req, 'ENGAGEMENT_USERS_EXPORTED', 'user', undefined, { rows: users.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="gatequest-users.csv"');
  res.send([columns.join(','), ...users.map(u => columns.map(c => csvCell(u[c])).join(','))].join('\r\n'));
}));

router.get('/users/:id', handle(async (req, res) => {
  const [user] = await queryFacts({ userIds: [req.params.id] });
  if (!user) throw new Invalid('User not found', 404);
  const [deliveries, devices, challenge, engagement] = await Promise.all([
    prisma.delivery.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 15, include: { campaign: { select: { name: true } } } }),
    prisma.pushSubscription.findMany({ where: { userId: user.id }, orderBy: { lastSeenAt: 'desc' }, take: 5, select: { userAgent: true, lastSeenAt: true, revokedAt: true, revokedReason: true } }),
    challengeStats(user.id),
    prisma.userEngagement.findUnique({ where: { userId: user.id } })
  ]);
  res.json({
    ...userRow(user),
    loginSessions: user.loginSessions,
    correctAttempts: user.correctAttempts,
    challenge,
    exitPopup: { shown: engagement?.exitPopupShown ?? 0, clicked: engagement?.exitPopupClicked ?? 0 },
    devices,
    deliveries: deliveries.map(d => ({ id: d.id, campaign: d.campaign.name, channel: d.channel, status: d.status, createdAt: d.createdAt, clickedAt: d.clickedAt, error: d.error }))
  });
}));

// ------------------------------------------------------------------ campaigns

const campaignSchema = z.object({
  name: z.string().trim().min(2).max(80),
  segment: z.enum(AUDIENCES),
  userIds: z.array(z.string().uuid()).max(1000).default([]),
  channels: z.array(z.enum(CHANNELS)).min(1),
  category: z.enum(CATEGORIES),
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(2).max(500),
  emailBody: z.string().trim().max(4000).nullable().default(null),
  ctaLabel: z.string().trim().min(2).max(60),
  // Only in-app paths or the built-in smart destinations: campaigns can never link off-site.
  ctaPath: z.string().trim().max(300).regex(/^(\/app(?:[/?#][^\s]*)?|auto:(challenge|question|first_question|practice))$/, 'Choose a page inside the app'),
  subjects: z.array(z.string().trim().min(2).max(150)).max(10).default([]),
  sendHour: z.number().int().min(0).max(23).default(10),
  cooldownDays: z.number().int().min(1).max(60).default(1),
  maxPerUser: z.number().int().min(0).max(100).default(0),
  scheduledAt: z.coerce.date().nullable().default(null)
});

router.get('/campaigns', handle(async (_req, res) => {
  await ensureCampaigns();
  const [campaigns, stats] = await Promise.all([
    prisma.campaign.findMany({ orderBy: [{ createdAt: 'desc' }] }),
    prisma.delivery.groupBy({ by: ['campaignId', 'status'], _count: { _all: true } })
  ]);
  res.json({
    campaigns: campaigns.map(c => ({
      ...c,
      automated: c.type !== 'custom',
      stats: Object.fromEntries(stats.filter(s => s.campaignId === c.id).map(s => [s.status, s._count._all]))
    })),
    audiences: AUDIENCES,
    categories: CATEGORIES,
    channels: { push: pushConfigured(), email: emailConfigured(), inapp: true }
  });
}));

router.post('/campaigns', handle(async (req, res) => {
  const data = campaignSchema.parse(req.body);
  if (data.scheduledAt && data.scheduledAt.getTime() < now().getTime() - 60_000) throw new Invalid('Pick a time in the future');
  const campaign = await prisma.campaign.create({
    data: { ...data, type: 'custom', status: data.scheduledAt ? 'scheduled' : 'draft', createdById: req.userId }
  });
  await audit(req, 'CAMPAIGN_CREATED', 'campaign', campaign.id);
  res.status(201).json(campaign);
}));

async function campaignOr404(id: string) {
  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) throw new Invalid('Campaign not found', 404);
  return campaign;
}

router.patch('/campaigns/:id', handle(async (req, res) => {
  const campaign = await campaignOr404(req.params.id);
  const automated = campaign.type !== 'custom';
  const input = campaignSchema.partial().extend({ status: z.enum(['active', 'paused', 'draft', 'scheduled']).optional() }).parse(req.body);
  // `partial()` still applies defaults, so only keys the administrator actually sent are written.
  const data: Record<string, unknown> = {};
  for (const key of Object.keys(req.body ?? {})) if (key in input) data[key] = (input as Record<string, unknown>)[key];
  if (automated) {
    delete data.segment;
    delete data.userIds;
    delete data.scheduledAt;
    if (data.status && data.status !== 'active' && data.status !== 'paused') throw new Invalid('An automated campaign is either active or paused');
  } else {
    if (campaign.status === 'sent') throw new Invalid('A sent campaign cannot be changed. Create a new one.', 409);
    const scheduledAt = 'scheduledAt' in data ? (data.scheduledAt as Date | null) : campaign.scheduledAt;
    if (data.status === 'scheduled' && !scheduledAt) throw new Invalid('Choose a date and time first');
    if (!data.status && 'scheduledAt' in data) data.status = scheduledAt ? 'scheduled' : 'draft';
  }
  const updated = await prisma.campaign.update({ where: { id: campaign.id }, data });
  await audit(req, 'CAMPAIGN_UPDATED', 'campaign', campaign.id, { fields: Object.keys(data) });
  res.json(updated);
}));

router.delete('/campaigns/:id', handle(async (req, res) => {
  const campaign = await campaignOr404(req.params.id);
  if (campaign.type !== 'custom') throw new Invalid('Built-in campaigns can be paused, not deleted', 409);
  if (campaign.status === 'sent') throw new Invalid('Sent campaigns are kept as history', 409);
  await prisma.campaign.delete({ where: { id: campaign.id } });
  await audit(req, 'CAMPAIGN_DELETED', 'campaign', campaign.id);
  res.json({ success: true });
}));

async function sampleUser(req: AuthRequest, userId?: string) {
  if (userId) {
    const [user] = await queryFacts({ userIds: [userId] });
    if (user) return user;
  }
  const [first] = await queryFacts({}, { limit: 1 });
  if (first) return { ...first, email: req.user!.email };
  // No students yet: preview with the administrator's own name and empty activity.
  const admin = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! } });
  return {
    id: admin.id, email: admin.email, fullName: admin.fullName, department: admin.targetDepartment ?? 'CS', createdAt: admin.createdAt,
    lastLoginAt: admin.lastLoginAt, lastVisitAt: null, loginSessions: 1, totalAttempts: 0, correctAttempts: 0, firstAttemptAt: null,
    lastAttemptAt: null, activeDays7: 0, challenges7: 0, attemptedToday: false, pushPermission: 'unknown', hasPushDevice: false,
    pushEnabled: true, emailEnabled: true, dailyChallenge: true, practiceReminders: true, reminderHour: null, frequency: 'normal', segment: 'new' as const
  };
}

router.get('/campaigns/:id/preview', handle(async (req, res) => {
  const campaign = await campaignOr404(req.params.id);
  const user = await sampleUser(req, typeof req.query.userId === 'string' ? req.query.userId : undefined);
  const composed = await compose(campaign, user, 'preview', await getEngagementSettings());
  res.json({ push: { title: composed.title, body: composed.body }, link: composed.path, email: { subject: composed.email.subject, html: composed.email.html, text: composed.email.text } });
}));

/** Sends only to the administrator who is signed in, to check real delivery. */
router.post('/campaigns/:id/test', handle(async (req, res) => {
  const campaign = await campaignOr404(req.params.id);
  const channel = z.enum(['email', 'push', 'inapp']).parse(req.body?.channel);
  const sample = await sampleUser(req);
  const composed = await compose(campaign, { ...sample, id: req.userId!, email: req.user!.email }, 'test', await getEngagementSettings());
  if (channel === 'email') {
    if (!emailConfigured()) throw new Invalid('Email is not configured on the server', 409);
    const result = await sendEmail({ to: req.user!.email, ...composed.email, subject: `[Test] ${composed.email.subject}`, idempotencyKey: `test-${campaign.id}-${now().getTime()}` });
    if (!result.ok) throw new Invalid(`The email provider refused it: ${result.error}`, 502);
  } else if (channel === 'push') {
    if (!pushConfigured()) throw new Invalid('Firebase is not configured on the server', 409);
    const devices = await prisma.pushSubscription.findMany({ where: { userId: req.userId!, revokedAt: null } });
    if (!devices.length) throw new Invalid('Enable notifications in this browser first (Profile > Notifications)', 409);
    for (const device of devices) {
      const result = await sendPush(device.token, { title: composed.title, body: composed.body, url: composed.url, tag: 'test' });
      if (!result.ok) throw new Invalid(`Firebase refused it: ${result.error}`, 502);
    }
  } else {
    await prisma.notification.create({ data: { audience: 'USER', userId: req.userId!, type: 'TEST', category: campaign.category, title: composed.title, body: composed.body, link: composed.path } });
  }
  res.json({ success: true });
}));

router.get('/campaigns/:id/recipients', handle(async (req, res) => {
  const campaign = await campaignOr404(req.params.id);
  const plan = await previewRecipients(campaign, req.query.mode === 'send');
  const reaching = (channel: string) => plan.filter(p => p.channels[channel] === null).length;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const matching = search ? plan.filter(p => `${p.user.fullName} ${p.user.email}`.toLowerCase().includes(search)) : plan;
  const page = Math.max(0, Math.floor(Number(req.query.page)) || 0);
  res.json({
    // total is everyone in the audience; the send confirmation repeats it
    total: plan.length,
    // people who would get at least one message
    reaching: plan.filter(p => Object.values(p.channels).includes(null)).length,
    push: reaching('push'),
    email: reaching('email'),
    inapp: reaching('inapp'),
    matching: matching.length,
    users: matching.slice(page * 25, page * 25 + 25).map(p => ({ id: p.user.id, name: p.user.fullName, email: p.user.email, channels: p.channels }))
  });
}));

/** Bulk send. The caller must repeat the recipient count it showed the administrator. */
router.post('/campaigns/:id/send', handle(async (req, res) => {
  const campaign = await campaignOr404(req.params.id);
  const expected = z.number().int().min(0).parse(req.body?.confirmRecipients);
  if (campaign.type !== 'custom') {
    if (campaign.status !== 'active') throw new Invalid('Resume this campaign before sending it', 409);
    const reaching = (await previewRecipients(campaign, true)).filter(p => Object.values(p.channels).includes(null)).length;
    if (!reaching) throw new Invalid('Nobody can receive this right now', 409);
    if (expected !== reaching) throw new Invalid(`This would now reach ${reaching} users. Review and confirm again.`, 409);
    const queued = await queueAdminSend(campaign);
    await audit(req, 'CAMPAIGN_SENT', 'campaign', campaign.id, { recipients: reaching, queued, manual: true });
    res.json({ queued, dispatched: await processQueue(100) });
    return undefined;
  }
  const audience = await audienceFor(campaign);
  if (!audience.length) throw new Invalid('Nobody matches this audience', 409);
  if (expected !== audience.length) throw new Invalid(`The audience is now ${audience.length} users. Review and confirm again.`, 409);
  // Claim before queueing so a double click cannot send twice.
  const claim = await prisma.campaign.updateMany({ where: { id: campaign.id, status: { in: ['draft', 'scheduled'] } }, data: { status: 'sent' } });
  if (!claim.count) throw new Invalid('This campaign has already been sent or is paused', 409);
  const queued = await queueCustom(campaign);
  await audit(req, 'CAMPAIGN_SENT', 'campaign', campaign.id, { recipients: audience.length, queued });
  // Send the first batch now; the scheduler finishes anything larger.
  const dispatched = await processQueue(100);
  res.json({ queued, dispatched });
}));

// ------------------------------------------------------------------ daily challenge

const department = z.enum(Object.keys(DEPARTMENTS) as [DepartmentCode, ...DepartmentCode[]]);
const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

router.get('/challenges', handle(async (req, res) => {
  const code = department.parse(req.query.department ?? 'CS');
  const today = istDayKey(now());
  await ensureChallenge(today, code);
  const rows = await prisma.dailyChallenge.findMany({
    where: { departmentCode: code, day: { gte: addDaysToKey(today, -30), lte: addDaysToKey(today, 30) } },
    orderBy: { day: 'desc' },
    include: {
      question: { select: { questionText: true, difficulty: true, subject: { select: { subjectName: true } } } },
      participations: { select: { submittedAt: true, isCorrect: true, timeTakenSeconds: true } }
    }
  });
  res.json({
    today,
    challenges: rows.map(r => {
      const done = r.participations.filter(p => p.submittedAt);
      const correct = done.filter(p => p.isCorrect).length;
      const times = done.map(p => p.timeTakenSeconds ?? 0).filter(Boolean);
      return {
        id: r.id, day: r.day, enabled: r.enabled, source: r.source, questionId: r.questionId,
        preview: r.question.questionText.slice(0, 180), subject: r.question.subject.subjectName, difficulty: r.question.difficulty,
        opened: r.participations.length, submitted: done.length, correct, incorrect: done.length - correct,
        correctRate: done.length ? Math.round((correct / done.length) * 100) : null,
        averageSeconds: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null
      };
    })
  });
}));

router.get('/challenge-candidates', handle(async (req, res) => {
  const code = department.parse(req.query.department ?? 'CS');
  const page = Math.max(0, Number(req.query.page) || 0);
  const and: Prisma.QuestionWhereInput[] = [verifiedQuestionWhere(code)];
  if (typeof req.query.subject === 'string' && req.query.subject) and.push({ subject: { subjectCode: req.query.subject } });
  if (['Easy', 'Medium', 'Hard'].includes(String(req.query.difficulty))) and.push({ difficulty: String(req.query.difficulty) as 'Easy' });
  if (typeof req.query.search === 'string' && req.query.search.trim()) and.push({ questionText: { contains: req.query.search.trim(), mode: 'insensitive' } });
  const [rows, total, subjects] = await Promise.all([
    prisma.question.findMany({
      where: { AND: and }, take: 10, skip: page * 10, orderBy: [{ difficulty: 'asc' }, { id: 'asc' }],
      select: { id: true, questionText: true, difficulty: true, subject: { select: { subjectName: true } }, dailyChallenges: { select: { day: true } } }
    }),
    prisma.question.count({ where: { AND: and } }),
    prisma.subject.findMany({ where: { questions: { some: verifiedQuestionWhere(code) } }, select: { subjectCode: true, subjectName: true }, orderBy: { subjectName: 'asc' } })
  ]);
  res.json({
    total, subjects,
    questions: rows.map(r => ({ id: r.id, preview: r.questionText.slice(0, 220), difficulty: r.difficulty, subject: r.subject.subjectName, usedOn: r.dailyChallenges.map(c => c.day) }))
  });
}));

/** Full preview, including the answer, for the administrator only. */
router.get('/questions/:id', handle(async (req, res) => {
  const question = await prisma.question.findUnique({ where: { id: req.params.id }, include: { ...questionListInclude, answerKeys: true, explanation: true } });
  if (!question) throw new Invalid('Question not found', 404);
  const q = question as any;
  res.json({ question: sanitizeQuestion(q), correctAnswers: extractKeys(q.answerKeys).correctAnswers, explanation: q.explanation?.explanationText ?? null });
}));

async function assertUsable(code: DepartmentCode, questionId: string) {
  const found = await prisma.question.findFirst({ where: { AND: [{ id: questionId }, verifiedQuestionWhere(code)] }, select: { id: true } });
  if (!found) throw new Invalid('That question is not a verified multiple-choice question of this department');
}

async function assertNotAnswered(challengeId: string) {
  if (await prisma.challengeParticipation.count({ where: { challengeId, submittedAt: { not: null } } })) {
    throw new Invalid('Students have already answered this challenge, so its question cannot change', 409);
  }
}

router.post('/challenges', handle(async (req, res) => {
  const data = z.object({ day: dayKey, department, questionId: z.string().uuid() }).parse(req.body);
  if (data.day < istDayKey(now())) throw new Invalid('Schedule today or a future day');
  await assertUsable(data.department, data.questionId);
  const existing = await prisma.dailyChallenge.findUnique({ where: { day_departmentCode: { day: data.day, departmentCode: data.department } } });
  if (existing) {
    await assertNotAnswered(existing.id);
    // People who opened the old question must not be timed on, or reminded about, the new one.
    if (existing.questionId !== data.questionId) await prisma.challengeParticipation.deleteMany({ where: { challengeId: existing.id } });
  }
  const challenge = await prisma.dailyChallenge.upsert({
    where: { day_departmentCode: { day: data.day, departmentCode: data.department } },
    create: { day: data.day, departmentCode: data.department, questionId: data.questionId, source: 'manual' },
    update: { questionId: data.questionId, source: 'manual', enabled: true }
  });
  await audit(req, 'CHALLENGE_SCHEDULED', 'daily_challenge', challenge.id, { day: data.day, questionId: data.questionId });
  res.status(201).json(challenge);
}));

router.patch('/challenges/:id', handle(async (req, res) => {
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  const updated = await prisma.dailyChallenge.updateMany({ where: { id: req.params.id }, data: { enabled } });
  if (!updated.count) throw new Invalid('Challenge not found', 404);
  await audit(req, enabled ? 'CHALLENGE_ENABLED' : 'CHALLENGE_DISABLED', 'daily_challenge', req.params.id);
  res.json({ success: true });
}));

// ------------------------------------------------------------------ settings & system

router.get('/settings', handle(async (_req, res) => {
  res.json(await getEngagementSettings());
}));

router.put('/settings', handle(async (req, res) => {
  const settings = await saveEngagementSettings(req.body, req.userId!);
  await audit(req, 'ENGAGEMENT_SETTINGS_CHANGED', 'system_setting', 'engagement', { keys: Object.keys(req.body ?? {}) });
  res.json(settings);
}));

router.get('/status', handle(async (_req, res) => {
  const since = new Date(now().getTime() - 24 * 60 * 60 * 1000);
  const [jobs, queued, failed, devices] = await Promise.all([
    prisma.jobRun.findMany({ orderBy: { startedAt: 'desc' }, take: 20 }),
    prisma.delivery.count({ where: { status: 'queued' } }),
    prisma.delivery.count({ where: { status: 'failed', createdAt: { gte: since } } }),
    prisma.pushSubscription.count({ where: { revokedAt: null } })
  ]);
  res.json({
    configured: {
      push: pushConfigured(),
      email: emailConfigured(),
      emailProvider: emailConfig()?.provider ?? null,
      emailWebhook: Boolean(emailWebhookSecret()),
      cronSecret: cronSecret().length >= 16,
      publicApiUrl: publicApiUrl() || null,
      frontendUrl: frontendUrl()
    },
    queued, failedLastDay: failed, activeDevices: devices, jobs
  });
}));

router.post('/jobs/run', handle(async (req, res) => {
  await audit(req, 'ENGAGEMENT_JOBS_RUN', 'job');
  res.json(await runTick());
}));

export default router;
