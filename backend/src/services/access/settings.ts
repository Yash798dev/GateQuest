import prisma from '../../config/database';
import config from '../../config/env';

const PLAN_CODE = 'premium_monthly';
const CACHE_TTL_MS = 15_000;

let planCache: { at: number; plan: PlanView } | null = null;
let trialCache: { at: number; days: number } | null = null;

export interface PlanView {
  id: string;
  code: string;
  name: string;
  pricePaise: number;
  currency: string;
  durationDays: number;
  isActive: boolean;
}

export function invalidateSettingsCache(): void {
  planCache = null;
  trialCache = null;
}

/** The single active premium plan. Created from trusted env defaults on first use; afterwards the DB row is authoritative. */
export async function getActivePlan(): Promise<PlanView> {
  if (planCache && Date.now() - planCache.at < CACHE_TTL_MS) return planCache.plan;
  let row = await prisma.subscriptionPlan.findUnique({ where: { code: PLAN_CODE } });
  if (!row) {
    try {
      row = await prisma.subscriptionPlan.create({
        data: {
          code: PLAN_CODE,
          name: 'GateQuest Premium',
          pricePaise: config.premiumPricePaise,
          currency: 'INR',
          durationDays: config.premiumDurationDays,
          isActive: true
        }
      });
    } catch (error) {
      // Another request seeded it first (unique violation): just read the winner's row.
      if ((error as { code?: string }).code !== 'P2002') throw error;
      row = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: PLAN_CODE } });
    }
  }
  const plan: PlanView = {
    id: row.id,
    code: row.code,
    name: row.name,
    pricePaise: row.pricePaise,
    currency: row.currency,
    durationDays: row.durationDays,
    isActive: row.isActive
  };
  planCache = { at: Date.now(), plan };
  return plan;
}

export async function getTrialDays(): Promise<number> {
  if (trialCache && Date.now() - trialCache.at < CACHE_TTL_MS) return trialCache.days;
  const row = await prisma.systemSetting.findUnique({ where: { key: 'trial_days' } });
  const stored = typeof row?.value === 'number' ? row.value : null;
  const days = stored !== null && Number.isInteger(stored) && stored >= 0 && stored <= 365 ? stored : config.freeTrialDays;
  trialCache = { at: Date.now(), days };
  return days;
}

export async function setTrialDays(days: number, updatedById: string): Promise<void> {
  await prisma.systemSetting.upsert({
    where: { key: 'trial_days' },
    update: { value: days, updatedById },
    create: { key: 'trial_days', value: days, updatedById }
  });
  invalidateSettingsCache();
}
