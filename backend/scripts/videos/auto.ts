/**
 * Runs the automatic video filler until there is nothing left or a daily limit is reached. Useful when the
 * hosted server sleeps: point DATABASE_URL at the database and run  npm run videos:auto
 */
import 'dotenv/config';
import prisma from '../../src/config/database';
import { autoEnabled, runAutoStep } from '../../src/services/videos/auto';

async function main() {
  if (!autoEnabled()) throw new Error('Set YOUTUBE_API_KEY and GEMINI_API_KEY first.');
  for (;;) {
    const step = await runAutoStep();
    console.log(`${new Date().toISOString().slice(11, 19)} ${step.did}: ${step.detail}`);
    if (step.did === 'idle' || step.did === 'paused') break;
  }
}

main()
  .catch(e => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
