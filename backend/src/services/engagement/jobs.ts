import prisma from '../../config/database';
import { now } from '../clock';
import { DEPARTMENTS, DepartmentCode } from '../department';
import { addDaysToKey, istDayKey } from '../../utils/dates';
import { processQueue, queueAutomated, queueDueSchedules } from './campaigns';
import { ensureChallenge } from './challenge';
import { getEngagementSettings } from './settings';

/** Runs one job and records its outcome: one row per job per day keeps monitoring readable. */
async function run<T>(job: string, task: () => Promise<T>): Promise<{ ok: boolean; summary?: T; error?: string }> {
  const runKey = istDayKey(now());
  const startedAt = now();
  let summary: T | undefined;
  let error: string | undefined;
  try {
    summary = await task();
  } catch (e) {
    error = (e as Error).message.slice(0, 500);
    console.error(`Job ${job} failed:`, error);
  }
  const data = { status: error ? 'failed' : 'ok', startedAt, finishedAt: now(), summary: (summary ?? undefined) as any, error: error ?? null };
  await prisma.jobRun
    .upsert({
      where: { job_runKey: { job, runKey } },
      create: { job, runKey, failures: error ? 1 : 0, ...data },
      update: { ...data, runs: { increment: 1 }, ...(error && { failures: { increment: 1 } }) }
    })
    .catch(e => console.error('Job run not recorded:', e.message));
  return { ok: !error, summary, error };
}

async function prepareChallenges() {
  if (!(await getEngagementSettings()).challengeEnabled) return { prepared: 0 };
  let prepared = 0;
  const today = istDayKey(now());
  for (const day of [today, addDaysToKey(today, 1)]) {
    for (const department of Object.keys(DEPARTMENTS) as DepartmentCode[]) {
      if (await ensureChallenge(day, department)) prepared++;
    }
  }
  return { prepared };
}

async function cleanup() {
  const at = now();
  const [tokens, stuck] = await Promise.all([
    prisma.pushSubscription.updateMany({
      where: { revokedAt: null, lastSeenAt: { lt: new Date(at.getTime() - 60 * 24 * 60 * 60 * 1000) } },
      data: { revokedAt: at, revokedReason: 'STALE' }
    }),
    // A crash mid-send leaves a row "sending". Failing it (not re-sending) cannot duplicate a message.
    prisma.delivery.updateMany({
      where: { status: 'sending', nextAttemptAt: { lt: new Date(at.getTime() - 60 * 60 * 1000) } },
      data: { status: 'failed', error: 'Interrupted while sending' }
    })
  ]);
  return { staleTokens: tokens.count, interrupted: stuck.count };
}

let running: Promise<Record<string, unknown>> | null = null;

/**
 * Everything scheduled, in one idempotent pass. It may be called by the in-process timer, the external
 * cron endpoint and an administrator at any time; overlapping calls share one run.
 */
export function runTick(): Promise<Record<string, unknown>> {
  running ??= (async () => ({
    challenges: await run('daily_challenge_selection', prepareChallenges),
    scheduled: await run('scheduled_campaigns', async () => ({ queued: await queueDueSchedules() })),
    automated: await run('automated_campaigns', queueAutomated),
    dispatch: await run('send_queue', () => processQueue()),
    cleanup: await run('cleanup', cleanup)
  }))().finally(() => {
    running = null;
  });
  return running;
}
