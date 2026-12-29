import prisma from '../../config/database';
import { now } from '../clock';
import { istDayKey } from '../../utils/dates';

const THROTTLE_MS = 10 * 60 * 1000;
const seen = new Map<string, { at: number; day: string }>();

export const resetActivityThrottle = () => seen.clear();

/** Records "this signed-in user was here today". Throttled, and never allowed to fail a request. */
export async function touchActivity(userId: string): Promise<void> {
  const at = now();
  const day = istDayKey(at);
  const last = seen.get(userId);
  if (last && last.day === day && at.getTime() - last.at < THROTTLE_MS) return;
  if (seen.size > 20000) seen.clear();
  seen.set(userId, { at: at.getTime(), day });
  try {
    await prisma.userEngagement.upsert({ where: { userId }, create: { userId, lastVisitAt: at }, update: { lastVisitAt: at } });
    await prisma.userActivityDay.createMany({ data: [{ userId, day }], skipDuplicates: true });
  } catch (error) {
    seen.delete(userId);
    console.error('Activity not recorded:', (error as Error).message);
  }
}

/** First time a learner has a question on screen (a funnel stage). */
export async function markQuestionViewed(userId: string): Promise<void> {
  try {
    await prisma.userEngagement.upsert({ where: { userId }, create: { userId, firstQuestionViewedAt: now() }, update: {} });
    await prisma.userEngagement.updateMany({ where: { userId, firstQuestionViewedAt: null }, data: { firstQuestionViewedAt: now() } });
  } catch (error) {
    console.error('Question view not recorded:', (error as Error).message);
  }
}
