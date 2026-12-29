import { Request, Response } from 'express';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { departmentOf, inDepartment, toDepartment } from '../services/department';
import { now } from '../services/clock';
import { istDayKey } from '../utils/dates';
import { evaluateAnswer, isEmptyAnswer } from '../services/evaluation';
import { extractKeys, sanitizeQuestion, questionListInclude } from '../services/questionService';
import { recordAttempt } from '../services/attempts';
import { getLevelForXP } from '../services/gamification';
import { awardDailyQuests, syncAchievements } from '../services/userStats';
import { markQuestionViewed } from '../services/engagement/activity';
import { challengeStats, ensureChallenge, recommendQuestion, relatedQuestions } from '../services/engagement/challenge';
import { getEngagementSettings } from '../services/engagement/settings';
import { firebaseWebConfig } from '../services/engagement/env';
import { pushConfigured } from '../services/engagement/push';
import { readUnsubscribeToken } from '../services/engagement/tokens';
import { teaser } from '../services/engagement/content';

const fail = (res: Response, label: string, error: unknown) => {
  console.error(label, (error as Error).message);
  return res.status(500).json({ error: label });
};

// ------------------------------------------------------------------ state, popups, clicks

/** Everything the app shell needs to decide what to show this learner. */
export const getEngagementState = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const department = departmentOf(req);
    const [settings, attempts, engagement, unread] = await Promise.all([
      getEngagementSettings(),
      prisma.userQuestionAttempt.count({ where: { userId, isSkipped: false } }),
      prisma.userEngagement.findUnique({ where: { userId } }),
      prisma.notification.count({ where: { audience: 'USER', userId, readAt: null, dismissedAt: null } })
    ]);
    const hasAttempted = attempts > 0;
    const isAdmin = req.user!.isAdmin;

    const firstQuestionId = hasAttempted ? null : await recommendQuestion(userId, department);
    const challenge = settings.challengeEnabled ? await ensureChallenge(istDayKey(now()), department) : null;
    const participation = challenge
      ? await prisma.challengeParticipation.findUnique({ where: { challengeId_userId: { challengeId: challenge.id, userId } } })
      : null;

    return res.json({
      hasAttempted,
      totalAttempts: attempts,
      firstQuestionId,
      unread,
      notificationCentre: settings.notificationCentreEnabled,
      inactiveDashboard: settings.inactiveDashboardEnabled && !hasAttempted && !isAdmin ? { headline: settings.inactiveHeadline } : null,
      exitPopup: settings.exitPopup.enabled && !hasAttempted && !isAdmin ? settings.exitPopup : null,
      push: {
        available: pushConfigured() && Boolean(firebaseWebConfig()),
        askPermission: settings.permissionPromptEnabled,
        promptedAt: engagement?.permissionPromptedAt ?? null,
        config: firebaseWebConfig()
      },
      challenge: challenge?.enabled
        ? { id: challenge.id, completed: Boolean(participation?.submittedAt), stats: await challengeStats(userId) }
        : null
    });
  } catch (error) {
    return fail(res, 'Failed to load engagement state', error);
  }
};

const PERMISSIONS = ['default', 'granted', 'denied', 'unsupported'];

export const recordPermission = async (req: AuthRequest, res: Response) => {
  const status = String(req.body?.status ?? '');
  if (!PERMISSIONS.includes(status)) return res.status(400).json({ error: 'Unknown permission status' });
  const prompted = req.body?.prompted ? { permissionPromptedAt: now() } : {};
  await prisma.userEngagement.upsert({
    where: { userId: req.userId! },
    create: { userId: req.userId!, pushPermission: status, ...prompted },
    update: { pushPermission: status, ...prompted }
  });
  return res.json({ success: true });
};

export const recordPopup = async (req: AuthRequest, res: Response) => {
  const event = req.body?.event;
  if (event !== 'shown' && event !== 'clicked') return res.status(400).json({ error: 'Unknown event' });
  const field = event === 'shown' ? 'exitPopupShown' : 'exitPopupClicked';
  await prisma.userEngagement.upsert({
    where: { userId: req.userId! },
    create: { userId: req.userId!, [field]: 1 },
    update: { [field]: { increment: 1 } }
  });
  return res.json({ success: true });
};

/** A link from a notification or email was opened. The random reference is the only thing it needs. */
export const recordClick = async (req: Request, res: Response) => {
  const ref = String(req.body?.ref ?? '');
  if (ref && ref.length <= 64) {
    await prisma.delivery.updateMany({ where: { clickToken: ref, clickedAt: null }, data: { clickedAt: now() } });
  }
  return res.json({ success: true });
};

// ------------------------------------------------------------------ push subscriptions

export const subscribePush = async (req: AuthRequest, res: Response) => {
  const token = String(req.body?.token ?? '').trim();
  if (token.length < 20 || token.length > 4096) return res.status(400).json({ error: 'A valid registration token is required' });
  const userAgent = (req.get('user-agent') ?? '').slice(0, 300);
  // A shared computer: the token follows whoever is signed in now.
  await prisma.pushSubscription.upsert({
    where: { token },
    create: { token, userId: req.userId!, userAgent, lastSeenAt: now() },
    update: { userId: req.userId!, userAgent, lastSeenAt: now(), revokedAt: null, revokedReason: null }
  });
  return res.status(201).json({ success: true });
};

export const unsubscribePush = async (req: AuthRequest, res: Response) => {
  await prisma.pushSubscription.updateMany({
    where: { token: String(req.body?.token ?? ''), userId: req.userId!, revokedAt: null },
    data: { revokedAt: now(), revokedReason: 'USER' }
  });
  return res.json({ success: true });
};

// ------------------------------------------------------------------ preferences

const DEFAULTS = { pushEnabled: true, dailyChallenge: true, practiceReminders: true, emailEnabled: true, reminderHour: null as number | null, frequency: 'normal' };

async function preferencesOf(userId: string) {
  const [row, devices] = await Promise.all([
    prisma.notificationPreference.findUnique({ where: { userId } }),
    prisma.pushSubscription.count({ where: { userId, revokedAt: null } })
  ]);
  const source = row ?? DEFAULTS;
  return {
    pushEnabled: source.pushEnabled, dailyChallenge: source.dailyChallenge, practiceReminders: source.practiceReminders,
    emailEnabled: source.emailEnabled, reminderHour: source.reminderHour, frequency: source.frequency, devices
  };
}

export const getPreferences = async (req: AuthRequest, res: Response) => res.json(await preferencesOf(req.userId!));

export const updatePreferences = async (req: AuthRequest, res: Response) => {
  const body = req.body ?? {};
  const data: Record<string, unknown> = {};
  for (const key of ['pushEnabled', 'dailyChallenge', 'practiceReminders', 'emailEnabled'] as const) {
    if (typeof body[key] === 'boolean') data[key] = body[key];
  }
  if (body.reminderHour === null || (Number.isInteger(body.reminderHour) && body.reminderHour >= 8 && body.reminderHour <= 21)) data.reminderHour = body.reminderHour;
  if (body.frequency === 'normal' || body.frequency === 'low') data.frequency = body.frequency;
  if (typeof data.emailEnabled === 'boolean') data.unsubscribedAt = data.emailEnabled ? null : now();
  await prisma.notificationPreference.upsert({ where: { userId: req.userId! }, create: { userId: req.userId!, ...data }, update: data });
  return res.json(await preferencesOf(req.userId!));
};

/** Public, from the email footer and the mail client's one-click header. */
export const unsubscribeEmail = async (req: Request, res: Response) => {
  const userId = readUnsubscribeToken(req.query.token ?? req.body?.token);
  const user = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }) : null;
  if (!user) return res.status(400).json({ error: 'This unsubscribe link is not valid.' });
  const emailEnabled = req.body?.resubscribe === true;
  const data = { emailEnabled, unsubscribedAt: emailEnabled ? null : now() };
  await prisma.notificationPreference.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  return res.json({ success: true, emailEnabled });
};

// ------------------------------------------------------------------ notification centre

export const readOneNotification = async (req: AuthRequest, res: Response) => {
  await prisma.notification.updateMany({ where: { id: req.params.id, userId: req.userId!, audience: 'USER', readAt: null }, data: { readAt: now() } });
  return res.json({ success: true });
};

export const dismissNotification = async (req: AuthRequest, res: Response) => {
  const result = await prisma.notification.updateMany({
    where: { id: req.params.id, userId: req.userId!, audience: 'USER' },
    data: { dismissedAt: now(), readAt: now() }
  });
  return result.count ? res.json({ success: true }) : res.status(404).json({ error: 'Notification not found' });
};

// ------------------------------------------------------------------ daily challenge

/** The challenge, only if this learner may see it: their department, enabled, and not in the future. */
async function visibleChallenge(req: AuthRequest, id: string | null) {
  const department = departmentOf(req);
  const today = istDayKey(now());
  const challenge = id
    ? await prisma.dailyChallenge.findFirst({ where: { id, departmentCode: department, day: { lte: today } } })
    : await ensureChallenge(today, department);
  const settings = await getEngagementSettings();
  return { challenge: challenge?.enabled && settings.challengeEnabled ? challenge : null, settings, today };
}

async function challengeView(req: AuthRequest, challenge: { id: string; day: string; questionId: string }) {
  const userId = req.userId!;
  const { settings, today } = await visibleChallenge(req, challenge.id);
  const [question, participation, keys, stats] = await Promise.all([
    prisma.question.findUniqueOrThrow({
      where: { id: challenge.questionId },
      include: { ...questionListInclude, explanation: true, optionExplanations: true, answerKeys: true }
    }),
    prisma.challengeParticipation.findUnique({ where: { challengeId_userId: { challengeId: challenge.id, userId } } }),
    prisma.answerKey.findMany({ where: { questionId: challenge.questionId } }),
    challengeStats(userId)
  ]);
  const q = question as any;
  const submitted = Boolean(participation?.submittedAt);
  const base = {
    id: challenge.id,
    day: challenge.day,
    open: challenge.day === today && !submitted,
    closed: challenge.day !== today && !submitted,
    question: sanitizeQuestion(q),
    openedAt: participation?.openedAt ?? null,
    stats
  };
  // Nothing about the answer leaves the server before this learner has submitted (or the day is over).
  if (!submitted && challenge.day === today) return base;
  const correct = extractKeys(keys).correctAnswers;
  const show = settings.challengeShowExplanation;
  return {
    ...base,
    result: {
      submitted,
      userAnswer: participation?.userAnswer ?? null,
      isCorrect: participation?.isCorrect ?? null,
      xpEarned: participation?.xpEarned ?? 0,
      timeTakenSeconds: participation?.timeTakenSeconds ?? null,
      correctAnswers: correct,
      explanation: show ? q.explanation?.explanationText ?? null : null,
      whyOthersAreWrong: show
        ? Object.fromEntries(q.optionExplanations.map((o: { optionLabel: string; explanationText: string }) => [o.optionLabel, o.explanationText]))
        : {}
    },
    related: await relatedQuestions(userId, challenge.questionId, departmentOf(req)),
    links: {
      topic: `/app/practice?mode=topic&topic=${encodeURIComponent(q.topic.topicCode)}`,
      subject: `/app/practice?mode=subject&subject=${encodeURIComponent(q.subject.subjectCode)}`,
      mocks: '/app/mock-tests',
      solution: `/app/pyq?questionId=${q.id}`
    }
  };
}

export const getChallenge = async (req: AuthRequest, res: Response) => {
  try {
    const { challenge, today } = await visibleChallenge(req, req.params.id ?? null);
    if (!challenge) return res.status(404).json({ error: 'No challenge is available right now.' });
    if (challenge.day === today) {
      // Opening starts the server-side timer and is what the unfinished-challenge reminder looks for.
      await prisma.challengeParticipation.createMany({ data: [{ challengeId: challenge.id, userId: req.userId!, openedAt: now() }], skipDuplicates: true });
      await markQuestionViewed(req.userId!);
    }
    return res.json(await challengeView(req, challenge));
  } catch (error) {
    return fail(res, 'Failed to load the challenge', error);
  }
};

export const submitChallenge = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { challenge, settings, today } = await visibleChallenge(req, req.params.id);
    if (!challenge) return res.status(404).json({ error: 'Challenge not found' });
    if (challenge.day !== today) return res.status(409).json({ error: 'This challenge has closed.', code: 'CHALLENGE_CLOSED' });
    const answer = req.body?.answer;
    if (isEmptyAnswer(answer)) return res.status(400).json({ error: 'Choose an option before submitting.' });

    const question = await prisma.question.findFirstOrThrow({
      where: { id: challenge.questionId, ...inDepartment(departmentOf(req)) },
      include: { answerKeys: true, options: true }
    });
    if (!question.options.some(o => o.optionLabel === answer)) return res.status(400).json({ error: 'Choose one of the listed options.' });
    const keys = extractKeys(question.answerKeys);
    const result = evaluateAnswer({ type: question.type, marks: question.marks, answer, correctAnswers: keys.correctAnswers, alternateAnswers: keys.alternateAnswers, verificationStatus: keys.verificationStatus });

    const at = now();
    await prisma.challengeParticipation.createMany({ data: [{ challengeId: challenge.id, userId, openedAt: at }], skipDuplicates: true });
    const open = await prisma.challengeParticipation.findUniqueOrThrow({ where: { challengeId_userId: { challengeId: challenge.id, userId } } });
    const timeTaken = Math.min(3600, Math.max(0, Math.round((at.getTime() - open.openedAt.getTime()) / 1000)));
    // The conditional update is the lock: of two simultaneous submissions only one can claim the row.
    const claim = await prisma.challengeParticipation.updateMany({
      where: { id: open.id, submittedAt: null },
      data: { submittedAt: at, userAnswer: String(answer), isCorrect: result.isCorrect, timeTakenSeconds: timeTaken }
    });
    if (!claim.count) return res.status(409).json({ error: 'You have already answered this challenge.', code: 'ALREADY_SUBMITTED' });

    const attempt = await recordAttempt({ userId, question, answer, result, timeTaken, sessionId: null, practiceMode: 'daily_challenge', at });
    // A small participation reward, once per challenge, whether or not the answer was right.
    let bonus = 0;
    if (settings.challengeXp > 0) {
      const created = await prisma.xpTransaction.createMany({
        data: [{ userId, amount: settings.challengeXp, reason: 'daily_challenge', questionId: question.id, dedupeKey: `challenge:${challenge.id}:${userId}` }],
        skipDuplicates: true
      });
      if (created.count) {
        bonus = settings.challengeXp;
        const progress = await prisma.userProgress.update({ where: { userId }, data: { totalXp: { increment: bonus } } });
        await prisma.userProgress.update({ where: { userId }, data: { currentLevel: getLevelForXP(progress.totalXp).level } });
      }
    }
    await prisma.challengeParticipation.update({ where: { id: open.id }, data: { xpEarned: attempt.xpEarned + bonus } });
    await syncAchievements(userId);
    await awardDailyQuests(userId);

    return res.json(await challengeView(req, challenge));
  } catch (error) {
    return fail(res, 'Failed to submit the challenge', error);
  }
};

export const getChallengeHistory = async (req: AuthRequest, res: Response) => {
  const department = toDepartment(req.user!.department);
  const rows = await prisma.dailyChallenge.findMany({
    where: { departmentCode: department, enabled: true, day: { lte: istDayKey(now()) } },
    orderBy: { day: 'desc' },
    take: 14,
    include: {
      question: { select: { questionText: true, subject: { select: { subjectName: true } } } },
      participations: { where: { userId: req.userId! }, select: { submittedAt: true, isCorrect: true } }
    }
  });
  return res.json({
    stats: await challengeStats(req.userId!),
    challenges: rows.map(r => ({
      id: r.id, day: r.day, subject: r.question.subject.subjectName, preview: teaser(r.question.questionText, 140),
      completed: Boolean(r.participations[0]?.submittedAt), isCorrect: r.participations[0]?.isCorrect ?? null
    }))
  });
};
