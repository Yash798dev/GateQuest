// Sets the STORED Premium price / validity / trial length (the database is the source of truth after first start).
//   node scripts/set-plan.mjs --price 199 --days 30 --trial 3
// --price is in rupees. Any option may be omitted. Uses DATABASE_URL from backend/.env. Writes an audit row.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : undefined; };
const price = arg('price'), days = arg('days'), trial = arg('trial');
if (price === undefined && days === undefined && trial === undefined) {
  console.log('usage: node scripts/set-plan.mjs --price 199 --days 30 --trial 3'); process.exit(1);
}
try {
  if (price !== undefined || days !== undefined) {
    const data = {};
    if (price !== undefined) {
      const paise = Math.round(Number(price) * 100);
      if (!Number.isInteger(paise) || paise < 100) throw new Error('--price must be at least 1 (rupee)');
      data.pricePaise = paise;
    }
    if (days !== undefined) {
      if (!Number.isInteger(Number(days)) || Number(days) < 1) throw new Error('--days must be a whole number >= 1');
      data.durationDays = Number(days);
    }
    const plan = await prisma.subscriptionPlan.findUnique({ where: { code: 'premium_monthly' } });
    if (!plan) throw new Error('No plan row yet: start the backend once (it creates the plan from the env defaults), or just rely on the defaults.');
    const updated = await prisma.subscriptionPlan.update({ where: { id: plan.id }, data });
    await prisma.auditLog.create({ data: { action: 'PLAN_UPDATED', resourceType: 'subscription_plan', resourceId: plan.id, metadata: { via: 'scripts/set-plan.mjs', before: { pricePaise: plan.pricePaise, durationDays: plan.durationDays }, after: data } } });
    console.log(`plan: ${plan.pricePaise} paise / ${plan.durationDays}d  ->  ${updated.pricePaise} paise / ${updated.durationDays}d`);
  }
  if (trial !== undefined) {
    if (!Number.isInteger(Number(trial)) || Number(trial) < 0 || Number(trial) > 365) throw new Error('--trial must be 0-365');
    await prisma.systemSetting.upsert({ where: { key: 'trial_days' }, update: { value: Number(trial) }, create: { key: 'trial_days', value: Number(trial) } });
    await prisma.auditLog.create({ data: { action: 'TRIAL_DAYS_UPDATED', resourceType: 'system_setting', resourceId: 'trial_days', metadata: { via: 'scripts/set-plan.mjs', after: Number(trial) } } });
    console.log(`trial length -> ${trial} days (new trials only)`);
  }
  console.log('Done. Restart the backend (or wait ~15 seconds) and refresh the page.');
} catch (e) {
  console.error('Failed:', e.message.split('\n').pop()); process.exitCode = 1;
} finally { await prisma.$disconnect(); }
