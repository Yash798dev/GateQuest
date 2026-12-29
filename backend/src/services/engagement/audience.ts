import { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import { now } from '../clock';
import { istDayKey, startOfIstDayUtc, startOfWeekKey } from '../../utils/dates';

/**
 * Who each learner is, derived from real attempt rows (never from page visits).
 * Every campaign, admin table, export and count reads this one query.
 */
export interface UserFacts {
  id: string;
  email: string;
  fullName: string;
  department: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  lastVisitAt: Date | null;
  loginSessions: number;
  totalAttempts: number;
  correctAttempts: number;
  firstAttemptAt: Date | null;
  lastAttemptAt: Date | null;
  activeDays7: number;
  challenges7: number;
  attemptedToday: boolean;
  pushPermission: string;
  hasPushDevice: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  dailyChallenge: boolean;
  practiceReminders: boolean;
  reminderHour: number | null;
  frequency: string;
  segment: Segment;
}

export const SEGMENTS = ['new', 'never_attempted', 'dormant_3', 'dormant_7', 'active', 'engaged'] as const;
export type Segment = (typeof SEGMENTS)[number];

export const SEGMENT_LABELS: Record<Segment, string> = {
  new: 'New, no question yet',
  never_attempted: 'Never attempted',
  dormant_3: 'No attempt for 3+ days',
  dormant_7: 'No attempt for 7+ days',
  active: 'Active',
  engaged: 'Engaged'
};

/** Audience choices for campaigns: segments plus the groupings an administrator thinks in. */
export const AUDIENCES = ['all', 'never', 'inactive_3', 'inactive_7', ...SEGMENTS] as const;

const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(now().getTime() - days * DAY);
/** Prisma stores UTC in "timestamp without time zone"; compare with the same. */
const ts = (date: Date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

export function factsCte(): Prisma.Sql {
  const today = istDayKey(now());
  return Prisma.sql`
    WITH attempts AS (
      SELECT user_id,
             COUNT(*)::int AS total,
             (COUNT(*) FILTER (WHERE "isCorrect_"))::int AS correct,
             MIN(attempted_at) AS first_at,
             MAX(attempted_at) AS last_at,
             (COUNT(DISTINCT (attempted_at + interval '330 minutes')::date) FILTER (WHERE attempted_at >= ${ts(ago(7))}))::int AS days7,
             BOOL_OR(attempted_at >= ${ts(startOfIstDayUtc(today))}) AS today
      FROM (SELECT user_id, attempted_at, is_correct AS "isCorrect_" FROM user_question_attempts WHERE is_skipped = false) a
      GROUP BY user_id
    ),
    challenges AS (
      SELECT user_id, COUNT(*)::int AS n FROM challenge_participations WHERE submitted_at >= ${ts(ago(7))} GROUP BY user_id
    ),
    logins AS (SELECT user_id, COUNT(*)::int AS n FROM user_sessions GROUP BY user_id),
    push AS (SELECT DISTINCT user_id FROM push_subscriptions WHERE revoked_at IS NULL),
    facts AS (
      SELECT u.id, u.email, u.full_name AS "fullName", COALESCE(u.target_department, 'CS') AS department,
             u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt", e.last_visit_at AS "lastVisitAt",
             COALESCE(l.n, 0) AS "loginSessions",
             COALESCE(a.total, 0) AS "totalAttempts", COALESCE(a.correct, 0) AS "correctAttempts",
             a.first_at AS "firstAttemptAt", a.last_at AS "lastAttemptAt",
             COALESCE(a.days7, 0) AS "activeDays7", COALESCE(c.n, 0) AS "challenges7",
             COALESCE(a.today, false) AS "attemptedToday",
             COALESCE(e.push_permission, 'unknown') AS "pushPermission",
             (ps.user_id IS NOT NULL) AS "hasPushDevice",
             COALESCE(p.push_enabled, true) AS "pushEnabled",
             COALESCE(p.email_enabled, true) AS "emailEnabled",
             COALESCE(p.daily_challenge, true) AS "dailyChallenge",
             COALESCE(p.practice_reminders, true) AS "practiceReminders",
             p.reminder_hour AS "reminderHour",
             COALESCE(p.frequency, 'normal') AS frequency,
             CASE
               WHEN a.total IS NULL AND u.created_at >= ${ts(ago(3))} THEN 'new'
               WHEN a.total IS NULL THEN 'never_attempted'
               WHEN a.last_at < ${ts(ago(7))} THEN 'dormant_7'
               WHEN a.last_at < ${ts(ago(3))} THEN 'dormant_3'
               WHEN a.days7 >= 4 OR COALESCE(c.n, 0) >= 2 THEN 'engaged'
               ELSE 'active'
             END AS segment
      FROM users u
      LEFT JOIN attempts a ON a.user_id = u.id
      LEFT JOIN challenges c ON c.user_id = u.id
      LEFT JOIN logins l ON l.user_id = u.id
      LEFT JOIN push ps ON ps.user_id = u.id
      LEFT JOIN user_engagement e ON e.user_id = u.id
      LEFT JOIN notification_preferences p ON p.user_id = u.id
      WHERE u.is_active = true AND u.is_admin = false
    )`;
}

export interface FactsFilter {
  audience?: string;
  registered?: 'today' | 'week' | 'month';
  push?: 'enabled' | 'disabled';
  email?: 'subscribed' | 'unsubscribed';
  search?: string;
  userIds?: string[];
}

export function factsWhere(filter: FactsFilter): Prisma.Sql {
  const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
  const audience = filter.audience;
  if (audience === 'never') parts.push(Prisma.sql`"totalAttempts" = 0`);
  else if (audience === 'inactive_3') parts.push(Prisma.sql`"totalAttempts" > 0 AND "lastAttemptAt" < ${ts(ago(3))}`);
  else if (audience === 'inactive_7') parts.push(Prisma.sql`"totalAttempts" > 0 AND "lastAttemptAt" < ${ts(ago(7))}`);
  else if (audience && audience !== 'all') parts.push(Prisma.sql`segment = ${audience}`);

  if (filter.registered) {
    const today = istDayKey(now());
    const from = filter.registered === 'today' ? today : filter.registered === 'week' ? startOfWeekKey(today) : `${today.slice(0, 7)}-01`;
    parts.push(Prisma.sql`"createdAt" >= ${ts(startOfIstDayUtc(from))}`);
  }
  if (filter.push === 'enabled') parts.push(Prisma.sql`("hasPushDevice" AND "pushEnabled")`);
  if (filter.push === 'disabled') parts.push(Prisma.sql`NOT ("hasPushDevice" AND "pushEnabled")`);
  if (filter.email === 'subscribed') parts.push(Prisma.sql`"emailEnabled"`);
  if (filter.email === 'unsubscribed') parts.push(Prisma.sql`NOT "emailEnabled"`);
  if (filter.search) {
    const like = `%${filter.search.replace(/[\\%_]/g, '\\$&')}%`;
    parts.push(Prisma.sql`(email ILIKE ${like} OR "fullName" ILIKE ${like})`);
  }
  if (filter.userIds) parts.push(filter.userIds.length ? Prisma.sql`id IN (${Prisma.join(filter.userIds)})` : Prisma.sql`FALSE`);
  return Prisma.join(parts, ' AND ');
}

const SORTS: Record<string, string> = {
  name: '"fullName"', email: 'email', registered: '"createdAt"', lastLogin: '"lastLoginAt"', lastActivity: '"lastVisitAt"',
  attempts: '"totalAttempts"', lastAttempt: '"lastAttemptAt"'
};

export async function queryFacts(filter: FactsFilter, options: { sort?: string; dir?: string; limit?: number; offset?: number } = {}): Promise<UserFacts[]> {
  const column = SORTS[options.sort ?? ''] ?? '"createdAt"';
  const direction = options.dir === 'asc' ? 'ASC' : 'DESC';
  const page = options.limit ? Prisma.sql`LIMIT ${options.limit} OFFSET ${options.offset ?? 0}` : Prisma.empty;
  return prisma.$queryRaw<UserFacts[]>(
    Prisma.sql`${factsCte()} SELECT * FROM facts WHERE ${factsWhere(filter)} ORDER BY ${Prisma.raw(`${column} ${direction} NULLS LAST, id`)} ${page}`
  );
}

export async function countFacts(filter: FactsFilter): Promise<number> {
  const [row] = await prisma.$queryRaw<Array<{ n: number }>>(Prisma.sql`${factsCte()} SELECT COUNT(*)::int AS n FROM facts WHERE ${factsWhere(filter)}`);
  return row.n;
}

export function inactiveDays(user: Pick<UserFacts, 'lastAttemptAt' | 'createdAt'>): number {
  return Math.max(0, Math.floor((now().getTime() - (user.lastAttemptAt ?? user.createdAt).getTime()) / DAY));
}
