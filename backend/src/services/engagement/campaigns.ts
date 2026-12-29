import crypto from 'crypto';
import { Campaign, Delivery, Prisma } from '@prisma/client';
import prisma from '../../config/database';
import { now } from '../clock';
import { dayDiffKeys, istDayKey, startOfIstDayUtc } from '../../utils/dates';
import { DEPARTMENTS, DepartmentCode, toDepartment } from '../department';
import { UserFacts, queryFacts } from './audience';
import { challengeStats, ensureChallenge, recommendQuestion } from './challenge';
import { fillTemplate, leastRecentlyUsed, plainText, teaser } from './content';
import { emailConfigured, sendEmail } from './email';
import { frontendUrl, publicApiUrl } from './env';
import { pushConfigured, sendPush } from './push';
import { EngagementSettings, getEngagementSettings } from './settings';
import { EmailModel, Layout, renderEmail } from './templates';
import { unsubscribeToken } from './tokens';

export const CHANNELS = ['push', 'email', 'inapp'] as const;
export type Channel = (typeof CHANNELS)[number];
export const CATEGORIES = ['challenge', 'practice', 'learning', 'announcement', 'account'] as const;
export const AUTOMATED_TYPES = ['welcome', 'first_question', 'inactive_3', 'inactive_7', 'practice_reminder', 'daily_challenge', 'incomplete_challenge'] as const;

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const MAX_ATTEMPTS = 3;

export const istHour = (at: Date = now()) => new Date(at.getTime() + 330 * 60 * 1000).getUTCHours();

export function inQuietHours(settings: EngagementSettings, at: Date = now()): boolean {
  const hour = istHour(at);
  const { quietStartHour: start, quietEndHour: end } = settings;
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

type Seed = Pick<Campaign, 'key' | 'name' | 'type' | 'channels' | 'category' | 'title' | 'body' | 'emailBody' | 'ctaLabel' | 'ctaPath' | 'subjects' | 'sendHour' | 'cooldownDays' | 'maxPerUser'>;

export const BUILT_IN_CAMPAIGNS: Seed[] = [
  {
    key: 'welcome', name: 'Welcome', type: 'welcome', channels: ['email', 'inapp'], category: 'account',
    title: 'Welcome to GateQuest, {{user_name}}!',
    body: 'Your GATE preparation starts with one question. Pick your first one.',
    emailBody: 'Your account is ready. GateQuest brings previous-year questions, explanations, timed mocks and a new Brain Challenge every day into one place.\n\nStart small: one question is enough for today.',
    ctaLabel: 'START MY GATE PREPARATION', ctaPath: 'auto:first_question',
    subjects: ['Your GATE journey starts here!', 'Welcome to GateQuest – ready for your first challenge?'],
    sendHour: 8, cooldownDays: 30, maxPerUser: 1
  },
  {
    key: 'first_question', name: 'First question reminder', type: 'first_question', channels: ['push', 'email', 'inapp'], category: 'practice',
    title: 'Your first GATE question is waiting',
    body: 'One question. One small step. Can you solve it today?',
    emailBody: 'You joined GateQuest, but your first question is still waiting. Here is a gentle one to begin with.\n\nAnswer it on GateQuest and see the explanation straight away.',
    ctaLabel: 'ATTEMPT MY FIRST QUESTION', ctaPath: 'auto:question',
    subjects: ['Your first GATE question is waiting!', 'Can you solve your first GATE challenge today?', 'One question. One small step. Start today.'],
    sendHour: 9, cooldownDays: 3, maxPerUser: 3
  },
  {
    key: 'inactive_3', name: 'Three-day inactivity', type: 'inactive_3', channels: ['push', 'email', 'inapp'], category: 'practice',
    title: 'Ready to restart your GATE practice?',
    body: 'A few questions today keep what you learned fresh.',
    emailBody: 'It has been a few days since your last question. Picking up now is easier than starting over later.\n\nTry this one and continue from there.',
    ctaLabel: 'CONTINUE MY PREPARATION', ctaPath: 'auto:question',
    subjects: ['Ready to restart your GATE preparation?', 'Your next learning milestone is waiting.', 'A little practice today can make a difference.'],
    sendHour: 9, cooldownDays: 3, maxPerUser: 1
  },
  {
    key: 'inactive_7', name: 'Seven-day re-engagement', type: 'inactive_7', channels: ['push', 'email', 'inapp'], category: 'practice',
    title: 'Start again with just one question',
    body: 'Your progress is saved. Take one easy step back in.',
    emailBody: 'Breaks happen. Your progress is still here, and there is nothing to catch up on today except one question.\n\nWe picked an approachable one for you.',
    ctaLabel: 'TAKE MY FIRST STEP', ctaPath: 'auto:question',
    subjects: ["Let's get your GATE preparation moving again.", 'Your GATE goals are worth another attempt.', 'Start again with just one question.'],
    sendHour: 9, cooldownDays: 7, maxPerUser: 3
  },
  {
    key: 'daily_challenge', name: 'Daily Brain Challenge', type: 'daily_challenge', channels: ['push', 'email', 'inapp'], category: 'challenge',
    title: 'GateQuest Daily Brain Challenge!',
    body: '"{{challenge_question}}" Think you know the answer? Tap to solve today\'s challenge.',
    emailBody: "Today's question is from {{recommended_subject}}. Decide on your answer first, then check it on GateQuest.",
    ctaLabel: 'REVEAL THE ANSWER & PRACTISE', ctaPath: 'auto:challenge',
    subjects: ["Can you solve today's GATE question?", "Today's Brain Challenge: {{recommended_subject}}", 'One GATE question to test a concept today.'],
    sendHour: 10, cooldownDays: 1, maxPerUser: 0
  },
  {
    key: 'practice_reminder', name: 'Daily practice reminder', type: 'practice_reminder', channels: ['push', 'email', 'inapp'], category: 'practice',
    title: 'Keep your practice going',
    body: 'You have not practised today. Try a {{recommended_subject}} question.',
    emailBody: 'Questions answered so far: {{total_questions_attempted}}. A short session in {{recommended_subject}} keeps the momentum.',
    ctaLabel: 'CONTINUE PRACTISING', ctaPath: 'auto:question',
    subjects: ["Today's practice is still open.", 'A short {{recommended_subject}} session?', 'Add one more question to your count.'],
    sendHour: 18, cooldownDays: 2, maxPerUser: 0
  },
  {
    key: 'incomplete_challenge', name: 'Unfinished challenge', type: 'incomplete_challenge', channels: ['push', 'email', 'inapp'], category: 'challenge',
    title: 'Your daily GATE challenge is still waiting!',
    body: 'You opened it. Lock in your answer and see the explanation.',
    emailBody: "You looked at today's question but have not answered yet. It only takes a moment to finish.",
    ctaLabel: 'FINISH THE CHALLENGE', ctaPath: 'auto:challenge',
    subjects: ['Your daily GATE challenge is still waiting!'],
    sendHour: 19, cooldownDays: 1, maxPerUser: 0
  }
];

/** Creates the built-in campaigns once; administrator edits are never overwritten. */
export async function ensureCampaigns(): Promise<void> {
  await prisma.campaign.createMany({
    data: BUILT_IN_CAMPAIGNS.map(c => ({ ...c, segment: 'all', status: 'active' })),
    skipDuplicates: true
  });
}

// ------------------------------------------------------------------ who

interface ChallengeToday {
  byDepartment: Map<string, { id: string; enabled: boolean; questionId: string }>;
  participation: Map<string, { openedAt: Date; submittedAt: Date | null }>;
}

async function challengeToday(settings: EngagementSettings): Promise<ChallengeToday> {
  const day = istDayKey(now());
  if (!settings.challengeEnabled) return { byDepartment: new Map(), participation: new Map() };
  const rows = await prisma.dailyChallenge.findMany({ where: { day }, include: { participations: { select: { userId: true, openedAt: true, submittedAt: true } } } });
  return {
    byDepartment: new Map(rows.map(r => [r.departmentCode, r])),
    participation: new Map(rows.flatMap(r => r.participations.map(p => [`${r.departmentCode}|${p.userId}`, p] as const)))
  };
}

export function matchesType(type: string, user: UserFacts, today: ChallengeToday): boolean {
  const at = now().getTime();
  const sinceAttempt = user.lastAttemptAt ? at - user.lastAttemptAt.getTime() : null;
  const challenge = today.byDepartment.get(user.department);
  const participation = today.participation.get(`${user.department}|${user.id}`);
  switch (type) {
    case 'welcome':
      return at - user.createdAt.getTime() < 2 * DAY;
    case 'first_question':
      return user.totalAttempts === 0 && at - user.createdAt.getTime() >= DAY;
    case 'inactive_3':
      return sinceAttempt !== null && sinceAttempt >= 3 * DAY && sinceAttempt < 7 * DAY;
    case 'inactive_7':
      return sinceAttempt !== null && sinceAttempt >= 7 * DAY;
    case 'practice_reminder':
      return sinceAttempt !== null && sinceAttempt < 3 * DAY && !user.attemptedToday;
    case 'daily_challenge':
      return Boolean(challenge?.enabled) && !participation?.submittedAt;
    case 'incomplete_challenge':
      return Boolean(challenge?.enabled && participation && !participation.submittedAt && at - participation.openedAt.getTime() >= 2 * HOUR);
    default:
      return true;
  }
}

/** Why this learner cannot get this campaign on this channel, or null when they can. */
export function channelBlock(channel: string, type: string, user: UserFacts, settings: EngagementSettings): string | null {
  if (channel === 'inapp') return settings.inAppEnabled ? null : 'In-app messages are switched off';
  if (type === 'daily_challenge' || type === 'incomplete_challenge') {
    if (!user.dailyChallenge) return 'Turned challenge messages off';
  } else if (type !== 'welcome' && type !== 'custom' && !user.practiceReminders) return 'Turned practice reminders off';
  if (channel === 'push') {
    if (!settings.pushEnabled) return 'Push is switched off';
    if (!pushConfigured()) return 'Push is not set up on the server';
    if (!user.hasPushDevice) return 'No browser has allowed notifications';
    return user.pushEnabled ? null : 'Turned push off';
  }
  if (!settings.emailEnabled) return 'Email is switched off';
  if (!emailConfigured()) return 'Email is not set up on the server';
  return user.emailEnabled ? null : 'Unsubscribed from email';
}

export const channelAllowed = (channel: string, type: string, user: UserFacts, settings: EngagementSettings) =>
  channelBlock(channel, type, user, settings) === null;

// ------------------------------------------------------------------ queue

const COUNTED = ['queued', 'sending', 'sent', 'delivered'];
/** Marks a delivery an administrator sent by hand. */
const MANUAL = 'manual:';

export interface PlannedUser {
  user: UserFacts;
  /** Per channel: null means a message goes out, otherwise the reason it does not. */
  channels: Record<string, string | null>;
}

/**
 * Decides who gets what. Queueing and the administrator's recipient list both use this, so the list
 * cannot disagree with what is sent. `ignoreHour` answers "who today" before the send hour arrives.
 */
async function planCampaign(
  campaign: Campaign,
  users: UserFacts[],
  settings: EngagementSettings,
  today: ChallengeToday,
  // `adminSend`: an automated campaign sent by hand. Same audience, but no send hour or frequency limits.
  options: { manual?: boolean; ignoreHour?: boolean; adminSend?: boolean } = {}
): Promise<{ rows: Prisma.DeliveryCreateManyInput[]; plan: PlannedUser[] }> {
  const at = now();
  const day = istDayKey(at);
  const automated = campaign.type !== 'custom' && !options.manual && !options.adminSend;
  const channels = campaign.channels.filter(c => CHANNELS.includes(c as Channel));

  const [history, recent, emailsToday] = await Promise.all([
    prisma.delivery.findMany({
      where: { campaignId: campaign.id, createdAt: { gte: new Date(at.getTime() - 120 * DAY) } },
      select: { userId: true, channel: true, createdAt: true, status: true }
    }),
    prisma.delivery.findMany({
      where: { createdAt: { gte: new Date(at.getTime() - 7 * DAY) }, status: { in: COUNTED }, channel: { in: ['push', 'email'] } },
      select: { userId: true, channel: true, createdAt: true, campaign: { select: { type: true } } }
    }),
    prisma.delivery.count({ where: { channel: 'email', status: { in: COUNTED }, createdAt: { gte: startOfIstDayUtc(day) } } })
  ]);
  const sentBefore = new Map<string, Date[]>();
  const rowsToday = new Map<string, number>();
  const gotToday = new Set<string>();
  for (const h of history) {
    const key = `${h.userId}|${h.channel}`;
    sentBefore.set(key, [...(sentBefore.get(key) ?? []), h.createdAt]);
    if (istDayKey(h.createdAt) !== day) continue;
    rowsToday.set(key, (rowsToday.get(key) ?? 0) + 1);
    if (COUNTED.includes(h.status)) gotToday.add(key);
  }
  const todayCount = new Map<string, number>();
  const weekCount = new Map<string, number>();
  for (const r of recent) {
    if (r.campaign.type === 'welcome') continue;
    const key = `${r.userId}|${r.channel}`;
    weekCount.set(key, (weekCount.get(key) ?? 0) + 1);
    if (istDayKey(r.createdAt) === day) todayCount.set(key, (todayCount.get(key) ?? 0) + 1);
  }

  let emailBudget = settings.dailyEmailLimit - emailsToday;
  const rows: Prisma.DeliveryCreateManyInput[] = [];
  const plan: PlannedUser[] = [];
  for (const user of users) {
    if ((automated || options.adminSend) && !matchesType(campaign.type, user, today)) continue;
    // A learner's preferred time replaces the campaign hour for the two daily habits.
    const personal = campaign.type === 'daily_challenge' || campaign.type === 'practice_reminder' ? user.reminderHour : null;
    if (automated && !options.ignoreHour && campaign.type !== 'welcome' && istHour(at) < (personal ?? campaign.sendHour)) continue;

    const outcome: Record<string, string | null> = {};
    plan.push({ user, channels: outcome });
    for (const channel of channels) {
      const blocked = (outcome[channel] = channelBlock(channel, campaign.type, user, settings));
      if (blocked) continue;
      const skip = (reason: string) => { outcome[channel] = reason; };
      const key = `${user.id}|${channel}`;
      const previous = sentBefore.get(key) ?? [];
      if (automated) {
        if (previous.some(d => dayDiffKeys(istDayKey(d), day) < campaign.cooldownDays)) { skip('Already sent recently'); continue; }
        // "Maximum per user" restarts once the learner practises again.
        const streakStart = user.lastAttemptAt?.getTime() ?? 0;
        if (campaign.maxPerUser > 0 && previous.filter(d => d.getTime() > streakStart).length >= campaign.maxPerUser) { skip('Reached this campaign’s maximum'); continue; }
        if (channel !== 'inapp' && campaign.type !== 'welcome') {
          if ((todayCount.get(key) ?? 0) >= (channel === 'push' ? settings.dailyPushCap : settings.dailyEmailCap)) { skip('Daily limit per user reached'); continue; }
          if (user.frequency === 'low' && (weekCount.get(key) ?? 0) >= 2) { skip('Asked for fewer messages'); continue; }
        }
      }
      // A second click must not send twice; a failed or skipped message can be tried again.
      if (options.adminSend && gotToday.has(key)) { skip('Already sent today'); continue; }
      if (channel === 'email') {
        if (emailBudget <= 0) { skip('Total email limit for today reached'); continue; }
        emailBudget--;
      }
      todayCount.set(key, (todayCount.get(key) ?? 0) + 1);
      weekCount.set(key, (weekCount.get(key) ?? 0) + 1);
      rows.push({
        campaignId: campaign.id,
        userId: user.id,
        channel,
        // The count of today's rows makes two simultaneous clicks build the same key.
        dedupeKey: `${campaign.id}:${user.id}:${channel}:${
          campaign.type === 'custom' ? 'once' : options.adminSend ? `${MANUAL}${day}:${rowsToday.get(key) ?? 0}` : day
        }`,
        clickToken: crypto.randomBytes(12).toString('base64url'),
        createdAt: at,
        nextAttemptAt: at
      });
    }
  }
  return { rows, plan };
}

/**
 * Adds this campaign's messages to the queue. Safe to call any number of times: the dedupe key and the
 * cooldown make a second call a no-op.
 */
export async function queueCampaign(
  campaign: Campaign,
  users: UserFacts[],
  settings: EngagementSettings,
  today: ChallengeToday,
  options: { manual?: boolean; adminSend?: boolean } = {}
): Promise<number> {
  const { rows } = await planCampaign(campaign, users, settings, today, options);
  if (!rows.length) return 0;
  return (await prisma.delivery.createMany({ data: rows, skipDuplicates: true })).count;
}

/** An automated campaign's facts for today, choosing the challenge first if it needs one. */
async function automatedContext(campaign: Campaign, settings: EngagementSettings) {
  if (settings.challengeEnabled && (campaign.type === 'daily_challenge' || campaign.type === 'incomplete_challenge')) {
    for (const department of Object.keys(DEPARTMENTS) as DepartmentCode[]) await ensureChallenge(istDayKey(now()), department);
  }
  return { users: await queryFacts({}), today: await challengeToday(settings) };
}

/**
 * The people a campaign would reach if it went out today. Nothing is queued.
 * `adminSend` answers for the Send now button of an automated campaign.
 */
export async function previewRecipients(campaign: Campaign, adminSend = false): Promise<PlannedUser[]> {
  const settings = await getEngagementSettings();
  if (campaign.type === 'custom') {
    return (await planCampaign(campaign, await audienceFor(campaign), settings, await challengeToday(settings), { manual: true })).plan;
  }
  const { users, today } = await automatedContext(campaign, settings);
  return (await planCampaign(campaign, users, settings, today, adminSend ? { adminSend } : { ignoreHour: true })).plan;
}

/** Send now for an automated campaign: queues today's eligible learners whatever the hour. */
export async function queueAdminSend(campaign: Campaign): Promise<number> {
  const settings = await getEngagementSettings();
  const { users, today } = await automatedContext(campaign, settings);
  return queueCampaign(campaign, users, settings, today, { adminSend: true });
}

/** Automated campaigns whose hour has arrived. Re-engagement runs first so it wins the daily cap. */
export async function queueAutomated(): Promise<Record<string, number>> {
  const settings = await getEngagementSettings();
  const queued: Record<string, number> = {};
  if (!settings.automationEnabled || inQuietHours(settings)) return queued;
  await ensureCampaigns();
  const campaigns = await prisma.campaign.findMany({ where: { status: 'active', type: { not: 'custom' } } });
  const order = ['welcome', 'inactive_7', 'inactive_3', 'first_question', 'incomplete_challenge', 'daily_challenge', 'practice_reminder'];
  campaigns.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const [users, today] = await Promise.all([queryFacts({}), challengeToday(settings)]);
  for (const campaign of campaigns) {
    const count = await queueCampaign(campaign, users, settings, today);
    if (count) queued[campaign.type] = count;
  }
  return queued;
}

export const audienceFor = (campaign: Pick<Campaign, 'segment' | 'userIds'>) =>
  queryFacts(campaign.userIds.length ? { userIds: campaign.userIds } : { audience: campaign.segment });

/** A campaign an administrator wrote, sent now (after confirmation) or when its schedule arrives. */
export async function queueCustom(campaign: Campaign): Promise<number> {
  const settings = await getEngagementSettings();
  const count = await queueCampaign(campaign, await audienceFor(campaign), settings, await challengeToday(settings), { manual: true });
  await prisma.campaign.update({ where: { id: campaign.id }, data: { status: 'sent' } });
  return count;
}

export async function queueDueSchedules(): Promise<number> {
  const due = await prisma.campaign.findMany({ where: { type: 'custom', status: 'scheduled', scheduledAt: { lte: now() } } });
  let total = 0;
  for (const campaign of due) total += await queueCustom(campaign);
  return total;
}

// ------------------------------------------------------------------ what

export interface Composed {
  title: string;
  body: string;
  path: string;
  url: string;
  variant: Record<string, string>;
  email: { subject: string; html: string; text: string; headers: Record<string, string> };
}

const LAYOUTS: Record<string, Layout> = {
  welcome: 'welcome', first_question: 'start', inactive_3: 'comeback', inactive_7: 'restart', practice_reminder: 'practice',
  daily_challenge: 'challenge', incomplete_challenge: 'unfinished', custom: 'announcement'
};
const BADGES: Record<string, string> = {
  welcome: 'Welcome aboard', first_question: 'Your first step', inactive_3: 'Pick up where you left off', inactive_7: 'A fresh start',
  practice_reminder: 'Daily practice', daily_challenge: 'Daily Brain Challenge', incomplete_challenge: 'Challenge in progress', custom: 'GateQuest update'
};

const withRef = (path: string, ref: string) => `${path}${path.includes('?') ? '&' : '?'}ref=${ref}`;
const dateLabel = (date: Date | null) => (date ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '');

async function questionForEmail(questionId: string) {
  return prisma.question.findUnique({
    where: { id: questionId },
    select: {
      id: true, questionText: true,
      options: { orderBy: { optionLabel: 'asc' }, select: { optionLabel: true, optionText: true } },
      subject: { select: { subjectName: true, subjectCode: true } }, topic: { select: { topicName: true } }
    }
  });
}

/** Turns a campaign and a learner into the words, link and email for one message. */
export async function compose(campaign: Campaign, user: UserFacts, ref: string, settings: EngagementSettings): Promise<Composed> {
  const department = toDepartment(user.department);
  const past = await prisma.delivery.findMany({
    where: { userId: user.id, variant: { not: Prisma.AnyNull } },
    orderBy: { createdAt: 'desc' },
    take: 30,
    select: { variant: true }
  });
  const used = (key: string) => past.map(p => (p.variant as Record<string, string> | null)?.[key] ?? '').filter(Boolean);
  const stats = await challengeStats(user.id);

  let questionId: string | null = null;
  let path = campaign.ctaPath;
  if (campaign.ctaPath === 'auto:challenge') {
    const challenge = await ensureChallenge(istDayKey(now()), department);
    questionId = challenge?.questionId ?? null;
    path = challenge ? `/app/challenge/${challenge.id}` : '/app/challenge';
  } else if (campaign.ctaPath === 'auto:question' || campaign.ctaPath === 'auto:first_question') {
    questionId = await recommendQuestion(user.id, department);
    path = questionId ? `/app/pyq?questionId=${questionId}` : '/app/practice';
  } else if (campaign.ctaPath === 'auto:practice') {
    path = '/app/practice';
  }
  const question = questionId ? await questionForEmail(questionId) : null;

  const quote = leastRecentlyUsed(settings.quotes, used('quote'));
  const tip = leastRecentlyUsed(settings.tips, used('tip'));
  const variables: Record<string, string | number> = {
    user_name: user.fullName.split(/\s+/)[0],
    total_questions_attempted: user.totalAttempts,
    last_login_date: dateLabel(user.lastLoginAt),
    last_practice_date: dateLabel(user.lastAttemptAt),
    recommended_subject: question?.subject.subjectName ?? 'GATE',
    recommended_topic: question?.topic.topicName ?? '',
    challenge_question: question ? teaser(question.questionText) : '',
    challenge_options: question ? question.options.map(o => `${o.optionLabel}. ${plainText(o.optionText)}`).join('\n') : '',
    motivational_message: quote,
    preparation_tip: tip,
    current_streak: stats.currentStreak
  };
  const url = `${frontendUrl()}${withRef(path, ref)}`;
  variables.challenge_url = url;
  variables.practice_url = `${frontendUrl()}/app/practice`;

  const subjects = campaign.subjects.length ? campaign.subjects : [campaign.title];
  const subjectTemplate = leastRecentlyUsed(subjects, used('subjectTemplate'));
  const subject = fillTemplate(subjectTemplate, variables);
  const title = fillTemplate(campaign.title, variables);
  const body = fillTemplate(campaign.body, variables);
  const showsQuestion = Boolean(question) && campaign.type !== 'welcome' && campaign.type !== 'custom';

  const token = unsubscribeToken(user.id);
  const unsubscribeUrl = `${frontendUrl()}/unsubscribe?token=${token}`;
  const model: EmailModel = {
    layout: LAYOUTS[campaign.type] ?? 'announcement',
    preheader: body.slice(0, 120),
    badge: BADGES[campaign.type] ?? 'GateQuest',
    heading: title,
    greeting: `Hi ${variables.user_name},`,
    intro: fillTemplate(campaign.emailBody || campaign.body, variables),
    cta: { label: campaign.ctaLabel, url },
    question: showsQuestion && question
      ? {
          subject: question.subject.subjectName,
          topic: question.topic.topicName,
          text: plainText(question.questionText),
          options: question.options.map(o => ({ label: o.optionLabel, text: plainText(o.optionText) }))
        }
      : undefined,
    features: campaign.type === 'welcome'
      ? [
          { title: 'Previous year questions', text: 'Practise real GATE questions by year, subject or topic.' },
          { title: 'Explanations', text: 'Understand why an option is right and the others are not.' },
          { title: 'Mock tests', text: 'Sit a timed paper with exam-style marking.' },
          { title: 'Daily Brain Challenge', text: 'One fresh question every day, with a streak to build.' }
        ]
      : undefined,
    stats: campaign.type === 'practice_reminder'
      ? [
          { label: 'Questions answered', value: String(user.totalAttempts) },
          { label: 'Accuracy', value: `${user.totalAttempts ? Math.round((user.correctAttempts / user.totalAttempts) * 100) : 0}%` },
          { label: 'Challenge streak', value: String(stats.currentStreak) }
        ]
      : undefined,
    quote,
    tip: campaign.type === 'welcome' || campaign.type === 'daily_challenge' ? undefined : tip,
    preferencesUrl: `${frontendUrl()}/app/profile#notifications`,
    unsubscribeUrl,
    footerAddress: settings.emailFooterAddress
  };
  const rendered = renderEmail(model);
  const headers: Record<string, string> = publicApiUrl()
    ? { 'List-Unsubscribe': `<${publicApiUrl()}/api/email/unsubscribe?token=${token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : { 'List-Unsubscribe': `<${unsubscribeUrl}>` };

  return { title, body, path: withRef(path, ref), url, variant: { quote, tip, subjectTemplate, ...(questionId ? { questionId } : {}) }, email: { subject, ...rendered, headers } };
}

// ------------------------------------------------------------------ send

const finish = (id: string, data: Prisma.DeliveryUpdateInput) => prisma.delivery.update({ where: { id }, data });

async function sendOne(delivery: Delivery & { campaign: Campaign }, user: UserFacts, settings: EngagementSettings): Promise<string> {
  const composed = await compose(delivery.campaign, user, delivery.clickToken, settings);
  const retry = async (error: string, retryable: boolean) => {
    const attempts = delivery.attempts + 1;
    const again = retryable && attempts < MAX_ATTEMPTS;
    await finish(delivery.id, {
      status: again ? 'queued' : 'failed', attempts, error: error.slice(0, 500),
      nextAttemptAt: new Date(now().getTime() + attempts * 15 * 60 * 1000)
    });
    return again ? 'retry' : 'failed';
  };
  const sent = async (providerMessageId?: string) => {
    await finish(delivery.id, {
      status: 'sent', sentAt: now(), attempts: delivery.attempts + 1, providerMessageId, error: null,
      subject: delivery.channel === 'email' ? composed.email.subject : composed.title,
      variant: composed.variant
    });
    return 'sent';
  };

  if (delivery.channel === 'inapp') {
    await prisma.notification.create({
      data: {
        audience: 'USER', userId: user.id, type: delivery.campaign.type.toUpperCase(), category: delivery.campaign.category,
        title: composed.title, body: composed.body, link: composed.path, createdAt: now()
      }
    });
    return sent();
  }

  if (delivery.channel === 'email') {
    const result = await sendEmail({ to: user.email, ...composed.email, idempotencyKey: delivery.id });
    return result.ok ? sent(result.id) : retry(result.error, result.retryable);
  }

  const devices = await prisma.pushSubscription.findMany({ where: { userId: user.id, revokedAt: null } });
  let accepted: string | undefined;
  let ok = false;
  let failure = 'No active browser subscription';
  let retryable = false;
  for (const device of devices) {
    const result = await sendPush(device.token, { title: composed.title, body: composed.body, url: composed.url, tag: delivery.campaign.type });
    if (result.ok) {
      ok = true;
      accepted = result.id;
    } else {
      failure = result.error;
      retryable ||= result.retryable;
      if (result.invalidToken) {
        await prisma.pushSubscription.update({ where: { id: device.id }, data: { revokedAt: now(), revokedReason: 'INVALID_TOKEN' } });
      }
    }
  }
  return ok ? sent(accepted) : retry(failure, retryable);
}

/** Works through the queue. Each row is claimed first, so two processes cannot send it twice. */
export async function processQueue(limit = 200): Promise<Record<string, number>> {
  const settings = await getEngagementSettings();
  const summary: Record<string, number> = {};
  const count = (key: string) => (summary[key] = (summary[key] ?? 0) + 1);
  const due = await prisma.delivery.findMany({
    where: { status: 'queued', nextAttemptAt: { lte: now() } },
    include: { campaign: true },
    orderBy: { createdAt: 'asc' },
    take: limit
  });
  if (!due.length) return summary;

  const facts = new Map((await queryFacts({ userIds: Array.from(new Set(due.map(d => d.userId))) })).map(u => [u.id, u]));
  const today = await challengeToday(settings);

  for (const delivery of due) {
    const automated = delivery.campaign.type !== 'custom' && !delivery.dedupeKey.includes(MANUAL);
    // Automated messages wait out quiet hours; an administrator's own send goes when they say.
    if (automated && delivery.campaign.type !== 'welcome' && inQuietHours(settings)) continue;
    const claimed = await prisma.delivery.updateMany({ where: { id: delivery.id, status: 'queued' }, data: { status: 'sending' } });
    if (!claimed.count) continue;

    const user = facts.get(delivery.userId);
    // Circumstances may have changed since queueing (first question solved, unsubscribed, campaign paused).
    const reason = !user ? 'Account no longer eligible'
      : delivery.campaign.status === 'paused' ? 'Campaign paused'
      : automated && now().getTime() - delivery.createdAt.getTime() > DAY ? 'Expired before it could be sent'
      : delivery.campaign.type !== 'custom' && delivery.campaign.type !== 'welcome' && !matchesType(delivery.campaign.type, user, today) ? 'No longer applies'
      : !channelAllowed(delivery.channel, delivery.campaign.type, user, settings) ? 'Channel turned off or unavailable'
      : null;
    if (reason || !user) {
      await finish(delivery.id, { status: 'skipped', error: reason });
      count('skipped');
      continue;
    }
    try {
      count(await sendOne(delivery, user, settings));
      // Stay under provider rate limits.
      if (delivery.channel === 'email' && process.env.NODE_ENV === 'production') await new Promise(r => setTimeout(r, 600));
    } catch (error) {
      await finish(delivery.id, { status: 'failed', error: (error as Error).message.slice(0, 500) }).catch(() => undefined);
      count('failed');
    }
  }
  return summary;
}
