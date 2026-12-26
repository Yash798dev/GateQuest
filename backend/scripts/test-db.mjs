// Starts (or stops) an isolated, throwaway PostgreSQL cluster for the integration tests.
// It never touches your configured DATABASE_URL.  Usage:
//   node scripts/test-db.mjs start   -> prints TEST_DATABASE_URL
//   node scripts/test-db.mjs stop
// Requires PostgreSQL binaries (initdb/pg_ctl) on PATH or PG_BIN=<dir>.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const PORT = process.env.TEST_PG_PORT || '54329';
const DATA = process.env.TEST_PG_DATA || join(tmpdir(), 'gatequest-test-pg');
const BIN = process.env.PG_BIN
  || ['C:/Program Files/PostgreSQL/19/bin', 'C:/Program Files/PostgreSQL/17/bin', 'C:/Program Files/PostgreSQL/16/bin', '/usr/lib/postgresql/16/bin']
       .find(d => existsSync(join(d, process.platform === 'win32' ? 'initdb.exe' : 'initdb'))) || '';
const exe = n => (BIN ? join(BIN, n) : n) + (process.platform === 'win32' && BIN ? '.exe' : '');
const run = (n, args, opts = {}) => execFileSync(exe(n), args, { stdio: 'pipe', encoding: 'utf8', ...opts });

const cmd = process.argv[2];
if (cmd === 'start') {
  if (!existsSync(join(DATA, 'PG_VERSION'))) {
    mkdirSync(DATA, { recursive: true });
    run('initdb', ['-D', DATA, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8']);
  }
  try { run('pg_ctl', ['status', '-D', DATA]); }
  catch {
    run('pg_ctl', ['start', '-D', DATA, '-o', `-p ${PORT} -c fsync=off -c listen_addresses=127.0.0.1`, '-l', join(DATA, 'server.log'), '-w'], { stdio: 'ignore' });
  }
  try { run('createdb', ['-h', '127.0.0.1', '-p', PORT, '-U', 'postgres', 'gatequest_test']); } catch { /* exists */ }
  console.log(`postgresql://postgres@127.0.0.1:${PORT}/gatequest_test`);
} else if (cmd === 'stop') {
  try { run('pg_ctl', ['stop', '-D', DATA, '-m', 'fast']); console.log('stopped'); } catch (e) { console.log('not running'); }
} else {
  console.error('usage: node scripts/test-db.mjs start|stop'); process.exit(1);
}
