import { resetAndMigrate } from './migrate';

export default async function globalSetup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return; // DB-backed suites are reported as skipped (see tests/helpers/db.ts)
  if (!/127\.0\.0\.1|localhost/.test(url) || !/test/i.test(url)) {
    throw new Error('Refusing to reset a database whose URL is not a local *test* database: ' + url.replace(/\/\/.*@/, '//***@'));
  }
  await resetAndMigrate(url);
}
