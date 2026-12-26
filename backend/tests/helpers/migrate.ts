import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

/**
 * Applies every Prisma migration to a clean schema. The only change made to the SQL is
 * swapping the pgvector column type for TEXT, because the throwaway cluster has no pgvector.
 * (Embedding tables are irrelevant to the monetization features.)
 */
export async function resetAndMigrate(databaseUrl: string): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    const dir = path.join(__dirname, '..', '..', 'prisma', 'migrations');
    const folders = fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isDirectory()).sort();
    for (const folder of folders) {
      let sql = fs.readFileSync(path.join(dir, folder, 'migration.sql'), 'utf8');
      sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS vector;?/gi, '').replace(/vector\(\d+\)/gi, 'text');
      await client.query(sql);
    }
  } finally {
    await client.end();
  }
}
