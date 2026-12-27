import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const BASE = 'http://localhost:3001';
const results = [];
let adminToken = '';
let userToken = '';
let user2Token = '';
let userId = '';
let adminId = '';
let user2Id = '';
const stamp = Date.now();

// ---- Device identity: every account signs in from its own simulated registered device ----
import crypto from 'node:crypto';
const devicesByEmail = new Map();
const deviceByToken = new Map();
function deviceFor(email) {
  const key = email.toLowerCase();
  if (!devicesByEmail.has(key)) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const j = publicKey.export({ format: 'jwk' });
    devicesByEmail.set(key, { privateKey, jwk: { kty: 'EC', crv: 'P-256', x: j.x, y: j.y } });
  }
  return devicesByEmail.get(key);
}
const sign = (priv, msg) => crypto.sign('sha256', Buffer.from(msg), { key: priv, dsaEncoding: 'ieee-p1363' }).toString('base64url');
async function deviceProof(email, purpose) {
  const d = deviceFor(email);
  const { challenge } = await (await fetch(BASE + '/api/auth/device/challenge')).json();
  return { publicKey: d.jwk, challenge, signature: sign(d.privateKey, `gq-device-v1|${challenge}|${purpose}|${email.trim().toLowerCase()}`), name: 'Smoke laptop', type: 'laptop', platform: 'Windows', browser: 'Chrome' };
}

async function req(method, path, { token, body, raw } = {}) {
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    const dev = deviceByToken.get(token);
    if (dev) {
      const sid = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sid;
      const ts = Date.now();
      headers['X-Device-Proof'] = `${ts}.${sign(dev.privateKey, `gq-req-v1|${sid}|${ts}|${method}`)}`;
    }
  }
  if (body !== undefined && (path === '/api/auth/register' || path === '/api/auth/login') && body.email && !body.device) {
    body = { ...body, device: await deviceProof(body.email, path.endsWith('register') ? 'register' : 'login') };
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (data?.token && body?.email) deviceByToken.set(data.token, deviceFor(body.email));
  return { status: res.status, data };
}

function check(name, cond, detail) {
  results.push({ name, ok: Boolean(cond), detail: cond ? undefined : detail });
  if (!cond) console.log('FAIL:', name, typeof detail === 'string' ? detail : JSON.stringify(detail)?.slice(0, 500));
}

try {
  // Clean any stale smoke users before running (cascades now remove all owned rows).
  // Only throwaway smoke_* / smoke2_* accounts are touched; real accounts (including ADMIN_EMAIL) are never modified.
  await prisma.user.deleteMany({ where: { OR: [{ email: { startsWith: 'smoke_' } }, { email: { startsWith: 'smoke2_' } }] } });
  // ---------- public ----------
  let r = await req('GET', '/api/catalog');
  check('catalog', r.status === 200 && r.data.exams.length === 6 && r.data.subjects.length === 17 && r.data.exams.flatMap(e => e.papers.flatMap(p => p.sessions)).length === 8, { status: r.status, ex: r.data?.exams?.length, subj: r.data?.subjects?.length, sess: r.data?.exams?.flatMap(e => e.papers.flatMap(p => p.sessions)).length });
  check('catalog question count', r.data.subjects.reduce((s, x) => s + x.questionCount, 0) === 510, r.data.subjects.length);

  r = await req('GET', '/api/questions/filters');
  check('filters', r.status === 200 && r.data.totalQuestions === 510, r);

  r = await req('GET', '/api/questions?limit=3&year=2024&type=MSQ');
  check('questions filter', r.status === 200 && r.data.questions.length > 0 && r.data.total > 0, r);
  check('questions no answer keys', r.status === 200 && r.data.questions.every(q => !('answerKeys' in q)) && !('answerKeys' in (r.data.questions[0] || {})), 'leaked keys');
  const sampleQ = r.data.questions[0];
  check('question includes options', Array.isArray(sampleQ?.options) && sampleQ.options.length > 0, sampleQ);

  r = await req('GET', `/api/questions/${sampleQ.id}`);
  check('question detail', r.status === 200 && r.data.options.length > 0, r);
  check('question detail no answers', r.status === 200 && !('answerKeys' in r.data) && !('explanation' in r.data) && !('optionExplanations' in r.data), 'leak');
  check('question detail has related', Array.isArray(r.data.related), r.data);

  r = await req('GET', '/api/questions?query=normalization&limit=5');
  check('question search', r.status === 200 && r.data.total >= 1, r);

  // stateless answer
  r = await req('POST', `/api/questions/${sampleQ.id}/answer`, { body: { answer: ['A'] } });
  check('stateless answer', r.status === 200 && typeof r.data.isCorrect === 'boolean' && Array.isArray(r.data.correctAnswers), r);

  r = await req('GET', '/api/admin/dashboard');
  check('admin requires auth', r.status === 401, r);

  // ---------- register ----------
  // Throwaway admin: register a unique smoke_admin_* account, promote it directly in the DB, then sign in.
  // This never touches a real ADMIN_EMAIL account.
  const adminEmail = `smoke_admin_${stamp}@example.com`;
  r = await req('POST', '/api/auth/register', { body: { email: adminEmail, password: 'AdminPass123!', fullName: 'Admin User', targetDepartment: 'CS' } });
  const adminRegistered = r.status === 201;
  adminId = r.data?.user?.id;
  await prisma.user.update({ where: { id: adminId }, data: { isAdmin: true } });
  r = await req('POST', '/api/auth/login', { body: { email: adminEmail, password: 'AdminPass123!' } });
  check('admin register/login', adminRegistered && r.status === 200 && r.data.user.isAdmin === true, r);
  adminToken = r.data.token;
  check('admin flag', r.data.user.isAdmin === true, r.data.user);

  r = await req('POST', '/api/auth/register', { body: { email: `smoke_${stamp}@example.com`, password: 'TestPass123!', fullName: 'Smoke Tester', targetDepartment: 'CS', targetExamYear: 2027 } });
  check('user register', r.status === 201 && r.data.user.isAdmin === false, r);
  userToken = r.data.token; userId = r.data.user.id;

  r = await req('POST', '/api/auth/register', { body: { email: `smoke2_${stamp}@example.com`, password: 'TestPass123!', fullName: 'Second Tester', targetDepartment: 'CS' } });
  check('user2 register', r.status === 201, r);
  user2Token = r.data.token; user2Id = r.data.user.id;

  r = await req('GET', '/api/admin/dashboard', { token: userToken });
  check('admin forbidden for user', r.status === 403, r);
  r = await req('GET', '/api/admin/dashboard', { token: adminToken });
  check('admin dashboard', r.status === 200 && r.data.stats.totalQuestions === 510, r);

  r = await req('GET', '/api/auth/me', { token: userToken });
  check('me', r.status === 200 && r.data.email.startsWith('smoke_'), r);

  // ---------- practice: find a 1-mark MCQ with known key ----------
  const mcq = await prisma.question.findFirst({ where: { type: 'MCQ', marks: 1, answerKeys: { some: { isAlternate: false, verificationStatus: { not: { contains: 'MTA' } } } } }, include: { answerKeys: true, subject: { select: { subjectCode: true } } }, orderBy: { questionNumber: 'asc' } });
  const correctKey = mcq.answerKeys.find(k => !k.isAlternate).answer;
  const wrongKey = ['A', 'B', 'C', 'D'].find(x => x !== correctKey && !mcq.answerKeys.some(k => k.answer === x));

  r = await req('POST', '/api/practice/start', { token: userToken, body: { mode: 'custom', filters: { count: 5, subject: [mcq.subject.subjectCode] } } });
  check('practice start', r.status === 200 && Array.isArray(r.data.questions) && r.data.sessionId, r);
  const practiceSessionId = r.data.sessionId;

  r = await req('POST', '/api/practice/answer', { token: userToken, body: { questionId: mcq.id, answer: wrongKey, timeTakenSeconds: 40, practiceMode: 'custom', sessionId: practiceSessionId } });
  check('practice wrong answer', r.status === 200 && r.data.isCorrect === false && r.data.marksObtained < 0 && r.data.xpEarned === 0, r);
  check('wrong answer has explanation', r.status === 200 && typeof r.data.explanation === 'string' && r.data.explanation.length > 0, r);

  r = await req('POST', '/api/practice/answer', { token: userToken, body: { questionId: mcq.id, answer: correctKey, timeTakenSeconds: 20, practiceMode: 'custom', sessionId: practiceSessionId } });
  check('practice correct (revision)', r.status === 200 && r.data.isCorrect === true && r.data.xpEarned > 0 && r.data.mistakeRevised === true, r);
  check('first correct achievement', r.data.newlyUnlocked?.some(a => a.code === 'first_correct'), r.data.newlyUnlocked);
  const xpAfterFirst = r.data.totalXp;

  r = await req('POST', '/api/practice/answer', { token: userToken, body: { questionId: mcq.id, answer: correctKey, timeTakenSeconds: 5, practiceMode: 'custom', sessionId: practiceSessionId } });
  check('repeat correct gives 0 XP', r.status === 200 && r.data.isCorrect === true && r.data.xpEarned === 0 && r.data.totalXp === xpAfterFirst, r);

  // skip
  r = await req('POST', '/api/practice/answer', { token: userToken, body: { questionId: sampleQ.id, skip: true, practiceMode: 'custom', sessionId: practiceSessionId } });
  check('skip works', r.status === 200 && r.data.skipped === true, r);

  // NAT test: pick easy NAT question
  const nat = await prisma.question.findFirst({ where: { type: 'NAT', answerKeys: { some: {} } }, include: { answerKeys: true } });
  const natKey = nat.answerKeys[0].answer;
  // submit value from range midpoint if range
  let natAnswer = natKey;
  const m = natKey.match(/^(-?[\d.]+)-(-?[\d.]+)$/);
  if (m) natAnswer = String((Number(m[1]) + Number(m[2])) / 2);
  r = await req('POST', '/api/practice/answer', { token: userToken, body: { questionId: nat.id, answer: natAnswer, timeTakenSeconds: 90, practiceMode: 'pyq', sessionId: practiceSessionId } });
  check('NAT answer accepted', r.status === 200 && r.data.isCorrect === true && r.data.marksObtained === nat.marks, { natKey, natAnswer, resp: r.data });

  // ---------- home / analytics / gamification ----------
  r = await req('GET', '/api/home', { token: userToken });
  check('home', r.status === 200 && r.data.progress.totalXP > 0 && r.data.stats.totalQuestions === 510 && r.data.level.level >= 1, r);
  check('home quests', r.status === 200 && Array.isArray(r.data.quests.quests) && r.data.quests.quests.length === 5, r.data.quests);

  r = await req('GET', '/api/analytics/me', { token: userToken });
  check('analytics', r.status === 200 && r.data.totals.totalAttempts >= 3 && r.data.dailyActivity.length === 91 && r.data.subjectStats.length === 17, { status: r.status, err: r.data?.error, len: r.data?.dailyActivity?.length });

  r = await req('GET', '/api/gamification/achievements', { token: userToken });
  check('achievements', r.status === 200 && r.data.achievements.length >= 12 && r.data.achievements.some(a => a.code === 'first_correct' && a.unlocked), r);

  r = await req('GET', '/api/gamification/quests', { token: userToken });
  check('quests', r.status === 200 && r.data.quests.length === 5, r);
  r = await req('POST', '/api/gamification/quests/claim', { token: userToken });
  check('claim quests', r.status === 200 && typeof r.data.xpAwarded === 'number', r);

  r = await req('GET', '/api/gamification/xp-history', { token: userToken });
  check('xp history', r.status === 200 && r.data.total >= 2, r);

  r = await req('GET', '/api/leaderboard?period=overall', { token: userToken });
  {
    const lb = r.data?.leaderboard ?? [];
    const meEntry = lb.find((e) => e.userId === userId);
    const sorted = lb.every((e, i) => i === 0 || lb[i - 1].periodXP >= e.periodXP);
    const rankConsistent = meEntry ? meEntry.rank === r.data.currentUser.rank : r.data.currentUser.rank > lb.length;
    check('leaderboard overall', r.status === 200 && lb.length >= 1 && sorted && r.data.totalRanked >= lb.length && r.data.currentUser.rank >= 1 && rankConsistent, r);
  }
  r = await req('GET', '/api/leaderboard?period=weekly', { token: userToken });
  check('leaderboard weekly', r.status === 200 && r.data.leaderboard.length >= 1, r);

  r = await req('GET', '/api/progress/me', { token: userToken });
  check('progress me', r.status === 200 && r.data.progress.totalXP > 0, r);
  r = await req('GET', `/api/progress/${user2Id}`, { token: userToken });
  check('progress other forbidden', r.status === 403, r);

  // ---------- bookmarks / notes / mistakes / planner ----------
  r = await req('POST', '/api/bookmarks', { token: userToken, body: { questionId: sampleQ.id, collection: 'Databases', notes: 'Revise before test' } });
  check('add bookmark', r.status === 201, r);
  r = await req('GET', '/api/bookmarks', { token: userToken });
  check('list bookmarks', r.status === 200 && r.data.bookmarks.length === 1 && r.data.bookmarks[0].question && !('answerKeys' in r.data.bookmarks[0].question) && r.data.collections.includes('Databases'), r);
  r = await req('PUT', `/api/bookmarks/${sampleQ.id}`, { token: userToken, body: { collection: 'Saved', notes: 'updated' } });
  check('update bookmark', r.status === 200 && r.data.collection === 'Saved', r);
  r = await req('DELETE', `/api/bookmarks/${sampleQ.id}`, { token: userToken });
  check('remove bookmark', r.status === 200 && r.data.success === true, r);

  r = await req('POST', '/api/notes', { token: userToken, body: { title: 'Normalization note', content: 'BCNF vs 3NF', subjectCode: mcq.subject.subjectCode, questionId: sampleQ.id } });
  check('create note', r.status === 201 && r.data.question, r);
  const noteId = r.data.id;
  r = await req('GET', '/api/notes?query=Normalization', { token: userToken });
  check('list notes search', r.status === 200 && r.data.notes.length === 1, r);
  r = await req('PUT', `/api/notes/${noteId}`, { token: userToken, body: { content: 'Updated content' } });
  check('update note', r.status === 200 && r.data.content === 'Updated content', r);

  r = await req('GET', '/api/mistakes?status=all', { token: userToken });
  check('mistakes list', r.status === 200 && r.data.mistakes.length === 1 && r.data.mistakes[0].revisedAt, r);
  const anotherWrong = await prisma.question.findFirst({ where: { type: 'MCQ', id: { not: mcq.id }, answerKeys: { some: { isAlternate: false, verificationStatus: { not: { contains: 'MTA' } } } } }, include: { answerKeys: true } });
  const wrong2 = ['A', 'B', 'C', 'D'].find(x => !anotherWrong.answerKeys.some(k => k.answer === x));
  await req('POST', '/api/practice/answer', { token: userToken, body: { questionId: anotherWrong.id, answer: wrong2, practiceMode: 'custom', sessionId: practiceSessionId } });
  r = await req('PATCH', `/api/mistakes/${anotherWrong.id}`, { token: userToken, body: { revised: true } });
  check('revise mistake', r.status === 200 && r.data.needsRevision === false, r);
  r = await req('DELETE', `/api/notes/${noteId}`, { token: userToken });
  check('delete note', r.status === 200 && r.data.success === true, r);

  r = await req('GET', '/api/planner', { token: userToken });
  check('planner get', r.status === 200 && r.data.plan.dailyMinutes === 60 && Array.isArray(r.data.tasks), r);
  r = await req('PUT', '/api/planner/plan', { token: userToken, body: { targetExamYear: 2027, dailyMinutes: 90, weeklyHours: 12, preferredSubjects: [mcq.subject.subjectCode] } });
  check('planner save', r.status === 200 && r.data.plan.dailyMinutes === 90, r);
  r = await req('POST', '/api/planner/tasks', { token: userToken, body: { title: 'Revise ' + mcq.subject.subjectCode, scheduledDate: '2026-12-16', subjectName: mcq.subject.subjectCode, taskType: 'revision', durationMinutes: 45 } });
  check('planner create task', r.status === 201 && r.data.id, r);
  const taskId = r.data.id;
  r = await req('PATCH', `/api/planner/tasks/${taskId}`, { token: userToken, body: { completed: true } });
  check('planner complete task', r.status === 200 && r.data.completed === true && r.data.completedAt, r);
  r = await req('GET', '/api/planner/suggestions', { token: userToken });
  check('planner suggestions', r.status === 200 && Array.isArray(r.data.suggestions) && r.data.suggestions.length > 0, r);
  r = await req('DELETE', `/api/planner/tasks/${taskId}`, { token: userToken });
  check('planner delete task', r.status === 200, r);

  // ---------- mock tests ----------
  const adminSessions = await prisma.session.findMany({ include: { _count: { select: { questions: true } } } });
  const smallSession = adminSessions.find(s => s._count.questions === 55) || adminSessions[0];
  r = await req('POST', '/api/mock-tests', { token: userToken, body: { sessionId: smallSession.id } });
  check('create official mock', r.status === 201 && r.data.questions.length === 55 && r.data.isOfficial === true && !('answerKeys' in r.data.questions[0]), { status: r.status, err: r.data?.error, n: r.data?.questions?.length });
  const mockId = r.data.id;
  const mq = r.data.questions[0];
  r = await req('PUT', `/api/mock-tests/${mockId}/answer`, { token: userToken, body: { questionId: mq.id, answer: mq.type === 'MSQ' ? ['A'] : 'A', isMarkedForReview: true, timeTakenSeconds: 30 } });
  check('save mock answer', r.status === 200 && r.data.saved === true, r);
  r = await req('GET', `/api/mock-tests/${mockId}`, { token: userToken });
  check('get mock test', r.status === 200 && r.data.questions.find(q => q.questionId === undefined && q.id === mq.id)?.userAnswer !== undefined && r.data.secondsRemaining > 0, { status: r.status, err: r.data?.error });
  r = await req('POST', `/api/mock-tests/${mockId}/submit`, { token: userToken, body: {} });
  check('submit mock', r.status === 200 && r.data.status === 'submitted' && typeof r.data.marksObtained === 'number' && r.data.totalQuestions === 55, { status: r.status, err: r.data?.error, d: r.data?.status });
  r = await req('GET', `/api/mock-tests/${mockId}/result`, { token: userToken });
  check('mock result', r.status === 200 && r.data.questions.length === 55 && r.data.questions[0].solution.explanation !== undefined && typeof r.data.accuracy === 'number', { status: r.status, err: r.data?.error });
  check('mock result no rank/percentile', r.status === 200 && !('rank' in r.data) && !('percentile' in r.data), 'rank present');
  r = await req('GET', '/api/mock-tests', { token: userToken });
  check('list mocks', r.status === 200 && r.data.mockTests.length === 1 && r.data.mockTests[0].status === 'submitted', r);

  // custom mock
  r = await req('POST', '/api/mock-tests', { token: userToken, body: { testName: 'Custom DB', count: 5, durationMinutes: 15, filters: { type: ['MCQ'], marks: [1] } } });
  check('create custom mock', r.status === 201 && r.data.questions.length === 5 && r.data.isOfficial === false, { status: r.status, err: r.data?.error });
  const customMockId = r.data.id;
  r = await req('POST', `/api/mock-tests/${customMockId}/submit`, { token: userToken, body: {} });
  check('submit custom mock unattempted', r.status === 200 && r.data.unattemptedCount === 5 && r.data.marksObtained === 0, r);

  // ---------- AI tutor ----------
  r = await req('POST', '/api/ai-tutor/ask', { token: userToken, body: { question: 'Explain normalization and BCNF with an example', questionId: sampleQ.id } });
  check('tutor ask', r.status === 200 && Array.isArray(r.data.sources) && r.data.mode === 'retrieval' && r.data.llmConfigured === false && r.data.answer.length > 50, { status: r.status, err: r.data?.error });
  r = await req('POST', '/api/ai-tutor/ask', { token: userToken, body: { question: 'zxqvbnm plkjhgf wwqqee' } });
  check('tutor no match graceful', r.status === 200 && r.data.sources.length === 0, { n: r.data?.sources?.length, a: r.data?.answer?.slice(0, 100) });

  // ---------- admin ----------
  r = await req('GET', '/api/admin/import-status', { token: adminToken });
  check('admin import status', r.status === 200 && r.data.totalQuestions === 510 && r.data.questionsByYear.length === 6 && r.data.questionsByYear.reduce((s, y) => s + y.sessions, 0) === 8 && r.data.answerKeys.conflictQuestions >= 1 && r.data.answerKeys.mtaQuestions >= 1 && r.data.answerKeys.alternateQuestions >= 2, { status: r.status, err: r.data?.error, y: r.data?.questionsByYear?.length, ak: r.data?.answerKeys });
  r = await req('GET', '/api/admin/quality-questions?flag=conflict', { token: adminToken });
  check('admin quality conflict', r.status === 200 && r.data.total >= 1 && r.data.questions[0].answerKeys.length >= 1, { status: r.status, err: r.data?.error, t: r.data?.total });
  r = await req('GET', '/api/admin/quality-questions?flag=all_flagged', { token: adminToken });
  check('admin quality all flagged', r.status === 200 && r.data.total >= 5, { status: r.status, err: r.data?.error, t: r.data?.total });
  r = await req('GET', '/api/admin/quality-questions?flag=diagram_no_file', { token: adminToken });
  check('admin quality diagram', r.status === 200 && r.data.total >= 1, { status: r.status, err: r.data?.error, t: r.data?.total });
  r = await req('GET', `/api/admin/users?query=${stamp}`, { token: adminToken });
  check('admin users', r.status === 200 && r.data.total === 3 && r.data.users.every(u => !('passwordHash' in u)), { status: r.status, err: r.data?.error, t: r.data?.total });
  r = await req('GET', `/api/admin/users/${userId}`, { token: adminToken });
  check('admin user detail', r.status === 200 && r.data.user.email.startsWith('smoke_') && Array.isArray(r.data.recentAttempts), { status: r.status, err: r.data?.error });
  r = await req('GET', '/api/admin/health', { token: adminToken });
  check('admin health', r.status === 200 && r.data.status === 'healthy' && r.data.services.tutorMode === 'retrieval_only', r);
  r = await req('PATCH', `/api/admin/users/${user2Id}`, { token: adminToken, body: { isActive: false } });
  check('admin deactivate user', r.status === 200 && r.data.user.isActive === false, r);
  r = await req('PATCH', `/api/admin/users/${adminId}`, { token: adminToken, body: { isAdmin: false } });
  check('admin cannot self-demote', r.status === 400, r);

  // dataset validation
  const fs = await import('fs');
  const datasetRaw = JSON.parse(fs.readFileSync('C:/Users/yashw/Desktop/GATE_APP/Data/GATE_2021_CS_dataset_enriched.json', 'utf8'));
  r = await req('POST', '/api/admin/validate-dataset', { token: adminToken, body: datasetRaw });
  check('validate real dataset valid', r.status === 200 && r.data.valid === true && r.data.summary.totalQuestions === 65, { status: r.status, err: r.data?.error, errors: r.data?.errors?.slice(0, 3) });
  r = await req('POST', '/api/admin/validate-dataset', { token: adminToken, body: [{ ...datasetRaw[0], marks: 3, correct_answer: ['Z'] }, { ...datasetRaw[1] }] });
  check('validate broken dataset invalid', r.status === 200 && r.data.valid === false && r.data.errors.length >= 2, { status: r.status, s: r.data?.summary, errors: r.data?.errors });

  // auth extras
  r = await req('POST', '/api/auth/forgot-password', { body: { email: `smoke_${stamp}@example.com` } });
  check('forgot password', r.status === 200 && r.data.devResetToken, r);
  r = await req('POST', '/api/auth/reset-password', { body: { token: r.data.devResetToken, newPassword: 'NewPass123!' } });
  check('reset password', r.status === 200 && r.data.success, r);
  r = await req('POST', '/api/auth/login', { body: { email: `smoke_${stamp}@example.com`, password: 'NewPass123!' } });
  check('login with new password', r.status === 200 && r.data.token, r);
  userToken = r.data.token;
  r = await req('POST', '/api/auth/change-password', { token: userToken, body: { currentPassword: 'NewPass123!', newPassword: 'TestPass123!' } });
  check('change password', r.status === 200 && r.data.success, r);
  r = await req('PUT', '/api/auth/profile', { token: userToken, body: { displayName: 'Smoke Tester Updated', targetDepartment: 'CS' } });
  check('update profile', r.status === 200 && r.data.displayName === 'Smoke Tester Updated', r);

  // frontend SPA fallback check (vite returns html)
  // cleanup
  await prisma.user.deleteMany({ where: { id: { in: [userId, user2Id, adminId] } } });
  const failed = results.filter(x => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) { console.log('FAILED:', failed.map(f => f.name).join(', ')); process.exitCode = 1; }
} catch (e) {
  console.error('SMOKE CRASH', e);
  process.exitCode = 1;
} finally {
  try { await prisma.user.deleteMany({ where: { id: { in: [userId, user2Id, adminId].filter(Boolean) } } }); } catch {}
  await prisma.$disconnect();
}
