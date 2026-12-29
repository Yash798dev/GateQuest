import { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import { now } from '../clock';
import { addDaysToKey, dayDiffKeys, istDayKey, startOfIstDayUtc } from '../../utils/dates';
import { factsCte } from './audience';

/** All figures come from database rows at the moment of the request. Days are India-time days. */
export interface Range {
  from: string;
  to: string;
}

const KEY = /^\d{4}-\d{2}-\d{2}$/;

export function readRange(from: unknown, to: unknown): Range {
  const today = istDayKey(now());
  const end = typeof to === 'string' && KEY.test(to) ? to : today;
  let start = typeof from === 'string' && KEY.test(from) ? from : addDaysToKey(end, -29);
  if (start > end) start = end;
  if (dayDiffKeys(start, end) > 366) start = addDaysToKey(end, -366);
  return { from: start, to: end };
}

const bounds = (range: Range) => ({ gte: startOfIstDayUtc(range.from), lt: startOfIstDayUtc(addDaysToKey(range.to, 1)) });
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const ts = (date: Date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
/** India-time calendar day of a stored UTC timestamp. */
const dayOf = (column: string) => Prisma.raw(`to_char(${column} + interval '330 minutes', 'YYYY-MM-DD')`);

/** A learner was "active" on a day if they had a signed-in request or answered a question. */
const ACTIVE_DAYS = Prisma.sql`
  SELECT x.user_id, x.day FROM (
    SELECT a.user_id, a.day FROM user_activity_days a
    UNION
    SELECT q.user_id, to_char(q.attempted_at + interval '330 minutes', 'YYYY-MM-DD') FROM user_question_attempts q
  ) x JOIN users learner ON learner.id = x.user_id AND learner.is_admin = false`;

export async function overview(range: Range) {
  const today = istDayKey(now());
  const [users] = await prisma.$queryRaw<Array<Record<string, number>>>(Prisma.sql`${factsCte()}
    SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "totalAttempts" > 0 AND "lastAttemptAt" >= ${ts(new Date(now().getTime() - 3 * 86400000))})::int AS active,
      COUNT(*) FILTER (WHERE "totalAttempts" = 0)::int AS never,
      COUNT(*) FILTER (WHERE "totalAttempts" > 0 AND "lastAttemptAt" < ${ts(new Date(now().getTime() - 3 * 86400000))})::int AS inactive3,
      COUNT(*) FILTER (WHERE "totalAttempts" > 0 AND "lastAttemptAt" < ${ts(new Date(now().getTime() - 7 * 86400000))})::int AS inactive7,
      COUNT(*) FILTER (WHERE ${dayOf('"firstAttemptAt"')} = ${today})::int AS "firstToday",
      COUNT(*) FILTER (WHERE "totalAttempts" > 0)::int AS activated,
      COUNT(*) FILTER (WHERE "hasPushDevice" AND "pushEnabled")::int AS "pushOptIn",
      COUNT(*) FILTER (WHERE "emailEnabled")::int AS "emailSubscribed"
    FROM facts`);

  const activeSince = async (days: number) => {
    const [row] = await prisma.$queryRaw<Array<{ n: number }>>(Prisma.sql`
      SELECT COUNT(DISTINCT d.user_id)::int AS n FROM (${ACTIVE_DAYS}) d
      WHERE d.day >= ${addDaysToKey(today, -(days - 1))} AND d.day <= ${today}`);
    return row.n;
  };
  const [dau, wau, mau, attemptsToday, challengeRows, emails, registered] = await Promise.all([
    activeSince(1),
    activeSince(7),
    activeSince(30),
    prisma.userQuestionAttempt.count({ where: { isSkipped: false, user: { isAdmin: false }, attemptedAt: bounds({ from: today, to: today }) } }),
    prisma.challengeParticipation.findMany({ where: { challenge: { day: { gte: range.from, lte: range.to } } }, select: { submittedAt: true } }),
    prisma.delivery.findMany({ where: { channel: 'email', createdAt: bounds(range) }, select: { status: true, clickedAt: true, openedAt: true } }),
    prisma.user.count({ where: { isAdmin: false, createdAt: bounds(range) } })
  ]);

  const submitted = challengeRows.filter(r => r.submittedAt).length;
  const sent = emails.filter(e => ['sent', 'delivered', 'bounced', 'complained'].includes(e.status)).length;
  return {
    range,
    totals: {
      registered: users.total, registeredInRange: registered, active: users.active, neverAttempted: users.never,
      inactive3: users.inactive3, inactive7: users.inactive7, firstAttemptToday: users.firstToday,
      dau, wau, mau, attemptsToday,
      challengeParticipants: challengeRows.length,
      challengeCompletionRate: percent(submitted, challengeRows.length),
      pushOptInRate: percent(users.pushOptIn, users.total),
      emailSubscribedRate: percent(users.emailSubscribed, users.total),
      activationRate: percent(users.activated, users.total)
    },
    email: {
      sent,
      delivered: emails.filter(e => e.status === 'delivered').length,
      opened: emails.filter(e => e.openedAt).length,
      clicked: emails.filter(e => e.clickedAt).length,
      clickRate: percent(emails.filter(e => e.clickedAt).length, sent)
    }
  };
}

export interface PerformanceRow {
  campaignId: string;
  name: string;
  channel: string;
  queued: number;
  sent: number;
  delivered: number;
  bounced: number;
  failed: number;
  skipped: number;
  opened: number;
  clicked: number;
  returned: number;
  attempted: number;
  firstQuestion: number;
}

/**
 * "sent" means the provider accepted it, "delivered" comes from email webhooks, "clicked" is our own link.
 * "returned" and "attempted" look at the 48 hours after sending: a correlation, not proof of cause.
 */
export async function performance(range: Range): Promise<PerformanceRow[]> {
  const { gte, lt } = bounds(range);
  return prisma.$queryRaw<PerformanceRow[]>(Prisma.sql`
    SELECT c.id AS "campaignId", c.name, d.channel,
      COUNT(*) FILTER (WHERE d.status = 'queued')::int AS queued,
      COUNT(*) FILTER (WHERE d.sent_at IS NOT NULL)::int AS sent,
      COUNT(*) FILTER (WHERE d.status = 'delivered')::int AS delivered,
      COUNT(*) FILTER (WHERE d.status IN ('bounced','complained'))::int AS bounced,
      COUNT(*) FILTER (WHERE d.status = 'failed')::int AS failed,
      COUNT(*) FILTER (WHERE d.status = 'skipped')::int AS skipped,
      COUNT(*) FILTER (WHERE d.opened_at IS NOT NULL)::int AS opened,
      COUNT(*) FILTER (WHERE d.clicked_at IS NOT NULL)::int AS clicked,
      (COUNT(DISTINCT d.user_id) FILTER (WHERE d.sent_at IS NOT NULL AND (d.clicked_at IS NOT NULL OR EXISTS (
        SELECT 1 FROM user_activity_days a WHERE a.user_id = d.user_id AND a.day > ${dayOf('d.sent_at')}
          AND a.day <= to_char(d.sent_at + interval '330 minutes' + interval '48 hours', 'YYYY-MM-DD')))))::int AS returned,
      (COUNT(DISTINCT d.user_id) FILTER (WHERE d.sent_at IS NOT NULL AND EXISTS (
        SELECT 1 FROM user_question_attempts q WHERE q.user_id = d.user_id AND q.is_skipped = false
          AND q.attempted_at > d.sent_at AND q.attempted_at <= d.sent_at + interval '48 hours')))::int AS attempted,
      (COUNT(DISTINCT d.user_id) FILTER (WHERE d.sent_at IS NOT NULL AND (
        SELECT MIN(q.attempted_at) FROM user_question_attempts q WHERE q.user_id = d.user_id AND q.is_skipped = false
      ) BETWEEN d.sent_at AND d.sent_at + interval '48 hours'))::int AS "firstQuestion"
    FROM deliveries d JOIN campaigns c ON c.id = d.campaign_id
    WHERE d.created_at >= ${ts(gte)} AND d.created_at < ${ts(lt)}
    GROUP BY c.id, c.name, d.channel ORDER BY c.name, d.channel`);
}

/** Funnel over learners who registered inside the range. Each stage is a subset of the one before. */
export async function funnel(range: Range) {
  const { gte, lt } = bounds(range);
  const today = istDayKey(now());
  const rows = await prisma.$queryRaw<
    Array<{ logged: boolean; viewed: boolean; total: number; mock: boolean; activeAttemptDays: number; hoursToFirst: number | null }>
  >(Prisma.sql`
    SELECT (u.last_login_at IS NOT NULL OR EXISTS (SELECT 1 FROM user_sessions s WHERE s.user_id = u.id)) AS logged,
      (e.first_question_viewed_at IS NOT NULL OR a.total IS NOT NULL) AS viewed,
      COALESCE(a.total, 0) AS total,
      EXISTS (SELECT 1 FROM mock_tests m WHERE m.user_id = u.id AND m.status = 'submitted') AS mock,
      COALESCE(a.days, 0) AS "activeAttemptDays",
      (EXTRACT(EPOCH FROM (a.first_at - u.created_at)) / 3600)::float8 AS "hoursToFirst"
    FROM users u
    LEFT JOIN user_engagement e ON e.user_id = u.id
    LEFT JOIN (
      SELECT user_id, COUNT(*)::int AS total, MIN(attempted_at) AS first_at,
        (COUNT(DISTINCT (attempted_at + interval '330 minutes')::date))::int AS days
      FROM user_question_attempts WHERE is_skipped = false GROUP BY user_id
    ) a ON a.user_id = u.id
    WHERE u.is_admin = false AND u.created_at >= ${ts(gte)} AND u.created_at < ${ts(lt)}`);

  const stages: Array<[string, (r: (typeof rows)[number]) => boolean]> = [
    ['Registered', () => true],
    ['Logged in', r => r.logged],
    ['Viewed first question', r => r.viewed],
    ['Attempted first question', r => r.total >= 1],
    ['Attempted 10 questions', r => r.total >= 10],
    ['Completed a mock test', r => r.mock],
    ['Regular learner (5+ practice days)', r => r.activeAttemptDays >= 5]
  ];
  let remaining = rows;
  let previous = rows.length;
  const result = stages.map(([label, test]) => {
    remaining = remaining.filter(test);
    const stage = { label, count: remaining.length, fromPrevious: percent(remaining.length, previous), fromStart: percent(remaining.length, rows.length) };
    previous = remaining.length;
    return stage;
  });

  const hours = rows.filter(r => r.hoursToFirst !== null).map(r => Number(r.hoursToFirst)).sort((a, b) => a - b);
  const days = await prisma.$queryRaw<Array<{ user_id: string; day: string; joined: string }>>(Prisma.sql`
    SELECT d.user_id, d.day, ${dayOf('u.created_at')} AS joined
    FROM (${ACTIVE_DAYS}) d JOIN users u ON u.id = d.user_id
    WHERE u.is_admin = false AND u.created_at >= ${ts(gte)} AND u.created_at < ${ts(lt)}`);
  const offsets = new Map<string, { joined: string; set: Set<number> }>();
  for (const d of days) {
    const entry = offsets.get(d.user_id) ?? { joined: d.joined, set: new Set<number>() };
    entry.set.add(dayDiffKeys(d.joined, d.day));
    offsets.set(d.user_id, entry);
  }
  const joinedDays = await prisma.user.findMany({ where: { isAdmin: false, createdAt: { gte, lt } }, select: { id: true, createdAt: true } });
  const retention = [1, 7, 30].map(n => {
    // Only learners whose day N is already over can count, otherwise recent sign-ups drag the figure down.
    const eligible = joinedDays.filter(u => dayDiffKeys(istDayKey(u.createdAt), today) > n);
    const kept = eligible.filter(u => offsets.get(u.id)?.set.has(n)).length;
    return { day: n, eligible: eligible.length, retained: kept, rate: percent(kept, eligible.length) };
  });
  const returning = joinedDays.filter(u => (offsets.get(u.id)?.set.size ?? 0) >= 2).length;

  const submissions = await prisma.$queryRaw<Array<{ converted: boolean }>>(Prisma.sql`
    SELECT EXISTS (SELECT 1 FROM user_question_attempts q WHERE q.user_id = p.user_id AND q.is_skipped = false
        AND COALESCE(q.practice_mode, '') <> 'daily_challenge'
        AND q.attempted_at > p.submitted_at AND q.attempted_at <= p.submitted_at + interval '24 hours') AS converted
    FROM challenge_participations p WHERE p.submitted_at >= ${ts(gte)} AND p.submitted_at < ${ts(lt)}`);

  return {
    range,
    stages: result,
    medianHoursToFirstAttempt: hours.length ? Math.round(hours[Math.floor(hours.length / 2)] * 10) / 10 : null,
    averageHoursToFirstAttempt: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
    activationRate: percent(rows.filter(r => r.total > 0).length, rows.length),
    returningRate: percent(returning, joinedDays.length),
    retention,
    challengeToPracticeRate: percent(submissions.filter(s => s.converted).length, submissions.length)
  };
}

export async function dailySeries(range: Range) {
  const { gte, lt } = bounds(range);
  const [active, attempts, registrations] = await Promise.all([
    prisma.$queryRaw<Array<{ day: string; n: number }>>(Prisma.sql`
      SELECT d.day, COUNT(DISTINCT d.user_id)::int AS n FROM (${ACTIVE_DAYS}) d WHERE d.day >= ${range.from} AND d.day <= ${range.to} GROUP BY d.day`),
    prisma.$queryRaw<Array<{ day: string; n: number }>>(Prisma.sql`
      SELECT ${dayOf('attempted_at')} AS day, COUNT(*)::int AS n FROM user_question_attempts
      WHERE is_skipped = false AND user_id IN (SELECT id FROM users WHERE is_admin = false) AND attempted_at >= ${ts(gte)} AND attempted_at < ${ts(lt)} GROUP BY 1`),
    prisma.$queryRaw<Array<{ day: string; n: number }>>(Prisma.sql`
      SELECT ${dayOf('created_at')} AS day, COUNT(*)::int AS n FROM users
      WHERE is_admin = false AND created_at >= ${ts(gte)} AND created_at < ${ts(lt)} GROUP BY 1`)
  ]);
  const map = (rows: Array<{ day: string; n: number }>) => new Map(rows.map(r => [r.day, r.n]));
  const [a, q, r] = [map(active), map(attempts), map(registrations)];
  const series = [];
  for (let day = range.from; day <= range.to; day = addDaysToKey(day, 1)) {
    series.push({ day, activeUsers: a.get(day) ?? 0, attempts: q.get(day) ?? 0, registrations: r.get(day) ?? 0 });
  }
  return series;
}
