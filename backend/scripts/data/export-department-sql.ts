/**
 * Writes one department's questions (with options, keys, explanations and figures) to a SQL file that can be
 * applied to another database with psql. Run it against a LOCAL database that already holds the imported data:
 *
 *   DATABASE_URL=<local> npx ts-node -T scripts/data/export-department-sql.ts --department EC --out ../ECE_Data/sql/gate_quest_ece_data.sql
 *
 * The file only inserts (ON CONFLICT DO NOTHING) inside one transaction, so re-running it is a no-op and no
 * existing question, user or payment row is changed. Ids are derived from natural keys, so a later export with
 * more papers in it matches the rows already loaded. Subjects and topics are matched by code, because the
 * target database already has some of them (General Aptitude, Engineering Mathematics).
 */
import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { Command } from 'commander';

type Row = Record<string, any>;

function stableId(...parts: Array<string | number | boolean>): string {
  const h = crypto.createHash('sha1').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const TAG = '$gqdata$';
function literal(rows: Row[]): string {
  const json = JSON.stringify(rows);
  if (json.includes(TAG)) throw new Error('data contains the SQL quoting tag');
  return `${TAG}${json}${TAG}`;
}

const plain = (table: string, rows: Row[]) =>
  `INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, ${literal(rows)}) ON CONFLICT DO NOTHING;`;

async function main() {
  const program = new Command()
    .requiredOption('--department <code>', 'department code, e.g. EC')
    .requiredOption('--out <file>', 'SQL file to write');
  program.parse();
  const { department, out } = program.opts<{ department: string; out: string }>();

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const all = async (sql: string): Promise<Row[]> =>
    (await db.query(`SELECT row_to_json(x) AS r FROM (${sql}) x`, [department])).rows.map(r => r.r);

  const scope = `SELECT q.id FROM questions q JOIN sessions s ON s.id = q.session_id JOIN papers p ON p.id = s.paper_id
                 JOIN exams e ON e.id = p.exam_id WHERE e.department_code = $1`;

  const ids = new Map<string, string>(); // local id -> exported id
  const remap = (row: Row, column: string) => {
    const next = ids.get(row[column]);
    if (!next) throw new Error(`unmapped ${column} ${row[column]}`);
    row[column] = next;
  };
  const assign = (row: Row, ...key: Array<string | number | boolean>) => {
    const next = stableId(...key);
    ids.set(row.id, next);
    row.id = next;
  };

  const exams = await all('SELECT * FROM exams WHERE department_code = $1 ORDER BY year');
  if (exams.length === 0) throw new Error(`no ${department} exams in this database`);
  exams.forEach(e => assign(e, 'exam', e.year, e.department_code));

  const papers = await all('SELECT p.* FROM papers p JOIN exams e ON e.id = p.exam_id WHERE e.department_code = $1 ORDER BY e.year, p.paper_code');
  papers.forEach(p => { remap(p, 'exam_id'); assign(p, 'paper', p.exam_id, p.paper_code); });

  const sessions = await all(`SELECT s.* FROM sessions s JOIN papers p ON p.id = s.paper_id JOIN exams e ON e.id = p.exam_id
                              WHERE e.department_code = $1 ORDER BY e.year, s.session_number`);
  sessions.forEach(s => { remap(s, 'paper_id'); assign(s, 'session', s.paper_id, s.session_number); });

  const subjects = await all(`SELECT * FROM subjects WHERE id IN (SELECT subject_id FROM questions WHERE id IN (${scope})) ORDER BY subject_code`);
  const subjectCode = new Map(subjects.map(s => [s.id, s.subject_code]));
  subjects.forEach(s => assign(s, 'subject', s.subject_code));

  const topics = await all(`SELECT * FROM topics WHERE id IN (SELECT topic_id FROM questions WHERE id IN (${scope})) ORDER BY topic_code, id`);
  const topicCode = new Map(topics.map(t => [t.id, t.topic_code]));
  topics.forEach(t => {
    t._subject = subjectCode.get(t.subject_id);
    assign(t, 'topic', t._subject, t.topic_code);
  });

  const questions = await all(`SELECT * FROM questions WHERE id IN (${scope}) ORDER BY session_id, question_number`);
  questions.forEach(q => {
    q._subject = subjectCode.get(q.subject_id);
    q._topic = topicCode.get(q.topic_id);
    remap(q, 'session_id');
    assign(q, 'question', q.session_id, q.question_number);
  });

  const child = async (table: string, key: (row: Row) => Array<string | number | boolean>) => {
    const rows = await all(`SELECT * FROM ${table} WHERE question_id IN (${scope}) ORDER BY question_id, id`);
    rows.forEach(r => { remap(r, 'question_id'); r.id = stableId(table, r.question_id, ...key(r)); });
    return rows;
  };
  const options = await child('options', r => [r.option_label]);
  const answerKeys = await child('answer_keys', r => [r.answer, r.is_alternate]);
  const explanations = await child('explanations', () => []);
  const optionExplanations = await child('option_explanations', r => [r.option_label]);
  const diagrams = await child('diagrams', () => []);
  const history = await child('verification_history', () => []);
  const solutions = await child('question_explanations', () => []);
  await db.end();

  const sql = [
    `-- GATE QUEST ${department} data: ${exams.length} papers, ${questions.length} questions, ${solutions.length} detailed solutions.`,
    '-- Generated by backend/scripts/data/export-department-sql.ts. Insert-only, one transaction, safe to re-run.',
    '-- Deploy the department-aware backend BEFORE running this.',
    "SET client_encoding = 'UTF8';",
    'BEGIN;',
    'DO $$ BEGIN',
    "  IF to_regclass('public.exams_year_key') IS NOT NULL THEN",
    "    RAISE EXCEPTION 'The new backend is not deployed yet (exams.year is still unique). Deploy it first, then run this file.';",
    '  END IF;',
    'END $$;',
    plain('exams', exams),
    plain('papers', papers),
    plain('sessions', sessions),
    plain('subjects', subjects),
    `INSERT INTO topics SELECT (json_populate_record(NULL::topics, (j || jsonb_build_object('subject_id', s.id))::json)).*
FROM jsonb_array_elements(${literal(topics)}::jsonb) j JOIN subjects s ON s.subject_code = j->>'_subject' ON CONFLICT DO NOTHING;`,
    `INSERT INTO questions SELECT (json_populate_record(NULL::questions, (j || jsonb_build_object('subject_id', s.id, 'topic_id', t.id))::json)).*
FROM jsonb_array_elements(${literal(questions)}::jsonb) j
JOIN subjects s ON s.subject_code = j->>'_subject'
JOIN topics t ON t.subject_id = s.id AND t.topic_code = j->>'_topic' ON CONFLICT DO NOTHING;`,
    plain('options', options),
    plain('answer_keys', answerKeys),
    plain('explanations', explanations),
    plain('option_explanations', optionExplanations),
    plain('diagrams', diagrams),
    plain('verification_history', history),
    plain('question_explanations', solutions),
    'COMMIT;',
    `SELECT e.year, count(q.id) AS questions, count(qe.id) AS solutions
FROM exams e JOIN papers p ON p.exam_id = e.id JOIN sessions s ON s.paper_id = p.id
JOIN questions q ON q.session_id = s.id LEFT JOIN question_explanations qe ON qe.question_id = q.id
WHERE e.department_code = '${department.replace(/'/g, "''")}' GROUP BY e.year ORDER BY e.year;`,
    ''
  ].join('\n');

  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, sql, 'utf8');
  console.log(`wrote ${out}: ${exams.length} exams, ${questions.length} questions, ${options.length} options, ${answerKeys.length} keys, ${diagrams.length} figures, ${solutions.length} solutions (${(sql.length / 1024).toFixed(0)} KB)`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
