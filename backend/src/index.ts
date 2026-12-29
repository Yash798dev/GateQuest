import app from './app';
import config from './config/env';
import prisma from './config/database';
import { ensureFeatureDefaults } from './services/access/featureRegistry';
import { getActivePlan } from './services/access/settings';
import { reconcilePendingPayments } from './services/billing/paymentService';
import { paymentsConfigured } from './services/billing/gateway';
import { runMaintenance } from './services/videos/library';
import { youtubeKey } from './services/videos/youtube';
import { autoEnabled, runAutoStep } from './services/videos/auto';
import { runTick } from './services/engagement/jobs';

const PORT = config.port;
const server = app.listen(PORT, () => {
  ensureFeatureDefaults().catch(e => console.error('Feature defaults not seeded:', e.message));
  getActivePlan().catch(e => console.error('Plan not seeded:', e.message));
  if (!paymentsConfigured()) console.warn('Razorpay is not configured: upgrade checkout is disabled until RAZORPAY_* variables are set.');
  console.log(`Server running on port ${PORT}`);
  console.log(`Environment: ${config.nodeEnv}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} signal received: closing HTTP server`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));


// Safety net for "paid but closed the browser": reconcile open orders with Razorpay every 10 minutes.
if (paymentsConfigured()) {
  setInterval(() => {
    reconcilePendingPayments().catch(e => console.error('Reconcile sweep failed:', e.message));
  }, 10 * 60 * 1000).unref();
}

// Re-check video lessons shortly after start and every 6 hours. The free plan sleeps when idle, so the
// start-up run is what usually does the work there.
if (youtubeKey()) {
  const sweep = () => runMaintenance().catch(e => console.error('Video check failed:', e.message));
  setTimeout(sweep, 60 * 1000).unref();
  setInterval(sweep, 6 * 60 * 60 * 1000).unref();
}

// Automatic video lessons: one small piece of work a minute while the server is awake.
if (autoEnabled()) {
  setInterval(() => {
    runAutoStep().catch(e => console.error('Video auto-fill failed:', e.message));
  }, 60 * 1000).unref();
}

// Engagement jobs while the server is awake. The external scheduler (POST /api/jobs/tick) covers the hours
// it would otherwise sleep; every job is safe to run twice.
if (process.env.ENGAGEMENT_SCHEDULER !== 'false') {
  const tick = () => runTick().catch(e => console.error('Engagement tick failed:', e.message));
  setTimeout(tick, 90 * 1000).unref();
  setInterval(tick, 10 * 60 * 1000).unref();
}
