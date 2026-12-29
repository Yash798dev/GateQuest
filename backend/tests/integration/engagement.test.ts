import crypto from 'crypto';
import { DAY, TestDevice, app, describeDb, makeAdmin, newStudent, prisma, request, resetData } from '../helpers/db';
import { __testClock, now } from '../../src/services/clock';
import { resetActivityThrottle } from '../../src/services/engagement/activity';
import { runTick } from '../../src/services/engagement/jobs';
import { OutgoingEmail, setEmailSenderForTests } from '../../src/services/engagement/email';
import { PushMessage, setPushSenderForTests } from '../../src/services/engagement/push';
import { streakFromDays } from '../../src/services/engagement/challenge';
import { plainText, fillTemplate, leastRecentlyUsed } from '../../src/services/engagement/content';
import { renderEmail } from '../../src/services/engagement/templates';
import { istDayKey } from '../../src/utils/dates';

/** A CS bank with several verified easy MCQs in two subjects. */
async function seedBank() {
  const exam = await prisma.exam.create({ data: { year: 2024, departmentCode: 'CS', departmentName: 'Computer Science' } });
  const paper = await prisma.paper.create({ data: { examId: exam.id, paperCode: 'CS1', paperName: 'CS Paper 1', totalMarks: 100, durationMinutes: 180 } });
  const session = await prisma.session.create({ data: { paperId: paper.id, sessionNumber: 1 } });
  let n = 0;
  for (const code of ['DS', 'DBMS']) {
    const subject = await prisma.subject.create({ data: { subjectCode: code, subjectName: code } });
    const topic = await prisma.topic.create({ data: { subjectId: subject.id, topicCode: `${code}-1`, topicName: `${code} basics` } });
    for (let i = 0; i < 6; i++) {
      n++;
      await prisma.question.create({
        data: {
          sessionId: session.id, subjectId: subject.id, topicId: topic.id, questionNumber: n, section: 'CS', type: 'MCQ', marks: 1,
          questionText: `Question ${n}: which structure follows LIFO?`, difficulty: 'Easy', schemaVersion: '1', originalJsonHash: `h${n}`,
          options: { create: ['Queue', 'Stack', 'List', 'Tree'].map((t, k) => ({ optionLabel: 'ABCD'[k], optionText: t })) },
          answerKeys: { create: [{ answer: 'B', verificationStatus: 'official_key_matched' }] },
          explanation: { create: { explanationText: 'A stack is last in, first out.' } }
        }
      });
    }
  }
}

/** 11:00 India time on a fixed day: after the morning campaign hours, outside quiet hours. */
const START = new Date('2027-03-10T05:30:00.000Z');
const at = (days: number, hourIst = 11) => __testClock.freeze(new Date(START.getTime() + days * DAY + (hourIst - 11) * 3600000));

const emails: OutgoingEmail[] = [];
const pushes: Array<{ token: string; message: PushMessage }> = [];

async function automationOn(admin: TestDevice, extra: Record<string, unknown> = {}) {
  const res = await admin.put('/api/admin/engagement/settings', { automationEnabled: true, ...extra });
  expect(res.status).toBe(200);
}
/** Sessions idle out after a day of test time, so sign in again after moving the clock. */
const relogin = async (device: TestDevice, email: string) => expect((await device.login(email)).status).toBe(200);
/** users.created_at is stamped by the database: move it to the test's "today". */
const registeredAt = (email: string, when: Date) => prisma.user.update({ where: { email }, data: { createdAt: when } });
const solve = async (userId: string, when: Date) => {
  const question = await prisma.question.findFirstOrThrow();
  await prisma.userQuestionAttempt.create({ data: { userId, questionId: question.id, isCorrect: true, attemptedAt: when } });
};
const sentBy = (type: string) => prisma.delivery.findMany({ where: { campaign: { type }, status: 'sent' } });

describeDb('engagement', () => {
  beforeEach(async () => {
    await resetData();
    await prisma.$executeRawUnsafe('TRUNCATE campaigns, daily_challenges, job_runs CASCADE');
    resetActivityThrottle();
    emails.length = 0;
    pushes.length = 0;
    setEmailSenderForTests(async e => {
      emails.push(e);
      return { ok: true, id: `msg_${emails.length}` };
    });
    setPushSenderForTests(async (token, message) => {
      if (token.startsWith('dead')) return { ok: false, invalidToken: true, retryable: false, error: 'UNREGISTERED' };
      pushes.push({ token, message });
      return { ok: true, id: 'projects/x/messages/1' };
    });
    at(0);
    await seedBank();
  });
  afterAll(() => {
    setEmailSenderForTests(null);
    setPushSenderForTests(null);
    __testClock.reset();
  });

  it('sends nothing until an administrator switches automation on', async () => {
    await newStudent('new@test.local');
    await registeredAt('new@test.local', new Date(now().getTime() - 2 * DAY));
    await runTick();
    expect(await prisma.delivery.count()).toBe(0);
  });

  it('reminds a learner with no attempts once, and stops after their first question', async () => {
    const { device: admin } = await makeAdmin();
    const { device, userId } = await newStudent('quiet@test.local');
    await registeredAt('quiet@test.local', new Date(now().getTime() - 4 * DAY));
    await device.post('/api/push/subscribe', { token: `live-token-${'a'.repeat(30)}` });
    await device.post('/api/push/subscribe', { token: `dead-token-${'b'.repeat(30)}` });
    await automationOn(admin, { dailyPushCap: 5, dailyEmailCap: 5 });

    await runTick();
    await runTick();
    const first = await sentBy('first_question');
    expect(first.map(d => d.channel).sort()).toEqual(['email', 'inapp', 'push']);
    const mail = emails.find(e => e.subject.match(/first|One question/i))!;
    expect(mail.to).toBe('quiet@test.local');
    expect(mail.html).toContain('which structure follows LIFO');
    expect(mail.html).toContain('/app/pyq?questionId=');
    expect(mail.html).toContain('/unsubscribe?token=');
    expect(mail.html).not.toContain('last in, first out');
    // The invalid token is retired, the live one is used.
    expect(await prisma.pushSubscription.count({ where: { userId, revokedReason: 'INVALID_TOKEN' } })).toBe(1);
    expect(pushes.every(p => p.token.startsWith('live'))).toBe(true);

    await solve(userId, now());
    at(4);
    await runTick();
    expect((await sentBy('first_question')).length).toBe(3);
    expect((await sentBy('inactive_3')).length).toBeGreaterThan(0);
  });

  it('lets an administrator send an automated campaign at once, without doubling up', async () => {
    const { device: admin } = await makeAdmin();
    await newStudent('now@test.local');
    await registeredAt('now@test.local', new Date(now().getTime() - 4 * DAY));
    // 23:00 India time and automation off: neither stops a send made by hand.
    at(0, 23);
    const list = await admin.get('/api/admin/engagement/campaigns');
    const id = list.body.campaigns.find((c: { type: string }) => c.type === 'daily_challenge').id;
    const who = await admin.get(`/api/admin/engagement/campaigns/${id}/recipients?mode=send`);
    expect(who.body).toMatchObject({ reaching: 1, email: 1 });
    expect((await admin.post(`/api/admin/engagement/campaigns/${id}/send`, { confirmRecipients: 1 })).status).toBe(200);
    expect(emails).toHaveLength(1);
    expect((await admin.post(`/api/admin/engagement/campaigns/${id}/send`, { confirmRecipients: 1 })).status).toBe(409);
    expect(emails).toHaveLength(1);
  });

  it('honours daily caps, quiet hours and unsubscribes', async () => {
    const { device: admin } = await makeAdmin();
    const { device } = await newStudent('caps@test.local');
    await registeredAt('caps@test.local', new Date(now().getTime() - 4 * DAY));
    await automationOn(admin);

    at(0, 23);
    await runTick();
    expect(await prisma.delivery.count()).toBe(0);

    at(0, 11);
    await runTick();
    // Both the reminder and the challenge want to email; the cap allows one, and the reminder wins.
    expect(emails).toHaveLength(1);
    const token = /unsubscribe\?token=([^"&]+)/.exec(emails[0].html)![1];
    expect((await request(app).post('/api/email/unsubscribe').send({ token: `${token}x` })).status).toBe(400);
    expect((await request(app).post(`/api/email/unsubscribe?token=${token}`)).status).toBe(200);
    at(3);
    await runTick();
    expect(emails).toHaveLength(1);
    await relogin(device, 'caps@test.local');
    expect((await device.get('/api/preferences')).body.emailEnabled).toBe(false);
  });

  it('retries a temporary email failure and records a bounce from a signed webhook', async () => {
    const { device: admin } = await makeAdmin();
    await newStudent('retry@test.local');
    await registeredAt('retry@test.local', new Date(now().getTime() - 4 * DAY));
    await automationOn(admin);
    let fail = true;
    setEmailSenderForTests(async e => {
      if (fail) return { ok: false, retryable: true, error: 'HTTP 500' };
      emails.push(e);
      return { ok: true, id: 'msg_bounce' };
    });
    await runTick();
    expect((await prisma.delivery.findFirstOrThrow({ where: { channel: 'email', status: 'queued' } })).attempts).toBe(1);
    fail = false;
    at(0, 12);
    await runTick();
    expect(emails).toHaveLength(1);

    process.env.EMAIL_PROVIDER = 'resend';
    process.env.EMAIL_WEBHOOK_SECRET = `whsec_${Buffer.from('k'.repeat(32)).toString('base64')}`;
    const body = JSON.stringify({ type: 'email.bounced', data: { email_id: 'msg_bounce' } });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', Buffer.from('k'.repeat(32))).update(`ev1.${ts}.${body}`).digest('base64');
    const post = (signature: string) =>
      request(app).post('/api/webhooks/email').set('Content-Type', 'application/json')
        .set('svix-id', 'ev1').set('svix-timestamp', ts).set('svix-signature', `v1,${signature}`).send(body);
    expect((await post('bm9wZQ==')).status).toBe(401);
    expect((await post(sig)).status).toBe(200);
    expect(await prisma.delivery.count({ where: { status: 'bounced' } })).toBe(1);
    expect(await prisma.notificationPreference.count({ where: { emailEnabled: false } })).toBe(1);
    delete process.env.EMAIL_PROVIDER;
    delete process.env.EMAIL_WEBHOOK_SECRET;
  });

  it('runs the daily challenge: hidden answer, one submission, streak and related questions', async () => {
    const { device } = await newStudent('daily@test.local');
    const today = await device.get('/api/challenge/today');
    expect(today.status).toBe(200);
    expect(JSON.stringify(today.body)).not.toMatch(/correctAnswers|last in, first out|answerKeys/);
    expect(today.body.result).toBeUndefined();

    const id = today.body.id;
    expect((await device.post(`/api/challenge/${id}/submit`, { answer: 'Z' })).status).toBe(400);
    const done = await device.post(`/api/challenge/${id}/submit`, { answer: 'B' });
    expect(done.status).toBe(200);
    expect(done.body.result).toMatchObject({ isCorrect: true, correctAnswers: ['B'], explanation: 'A stack is last in, first out.' });
    expect(done.body.result.xpEarned).toBeGreaterThanOrEqual(10);
    expect(done.body.related).toHaveLength(5);
    expect(done.body.stats).toMatchObject({ currentStreak: 1, completed: 1, accuracy: 100 });
    expect((await device.post(`/api/challenge/${id}/submit`, { answer: 'A' })).status).toBe(409);
    expect(await prisma.userQuestionAttempt.count()).toBe(1);

    at(1);
    await relogin(device, 'daily@test.local');
    const next = await device.get('/api/challenge/today');
    expect(next.body.id).not.toBe(id);
    expect(next.body.question.id).not.toBe(today.body.question.id);
    expect((await device.post(`/api/challenge/${id}/submit`, { answer: 'B' })).status).toBe(409);
    const second = await device.post(`/api/challenge/${next.body.id}/submit`, { answer: 'A' });
    expect(second.body.result.isCorrect).toBe(false);
    expect(second.body.stats).toMatchObject({ currentStreak: 2, longestStreak: 2, accuracy: 50 });
  });

  it('keeps the admin centre to administrators and shows real segments', async () => {
    const { device: admin } = await makeAdmin();
    const { device: student, userId } = await newStudent('seg@test.local');
    await newStudent('=formula@test.local');
    await solve(userId, new Date(now().getTime() - 8 * DAY));

    for (const path of ['overview', 'users', 'users.csv', 'campaigns', 'settings', 'status', 'analytics', 'challenges']) {
      expect((await student.get(`/api/admin/engagement/${path}`)).status).toBe(403);
    }
    const never = await admin.get('/api/admin/engagement/users?audience=never');
    expect(never.body.users.map((u: { email: string }) => u.email)).toEqual(['=formula@test.local']);
    const dormant = await admin.get('/api/admin/engagement/users?audience=inactive_7&sort=attempts');
    expect(dormant.body.users[0]).toMatchObject({ email: 'seg@test.local', segment: 'dormant_7', inactiveDays: 8 });
    const csv = await admin.get('/api/admin/engagement/users.csv?search=formula');
    expect(csv.text).toContain("\"'=formula@test.local\"");
    const overview = await admin.get('/api/admin/engagement/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.totals).toMatchObject({ registered: 2, neverAttempted: 1, inactive7: 1, activationRate: 50 });
    expect((await admin.get(`/api/admin/engagement/users/${userId}`)).body.totalAttempts).toBe(1);
    expect((await admin.get('/api/admin/engagement/analytics')).status).toBe(200);
  });

  it('sends an administrator campaign only after the audience is confirmed, and measures it', async () => {
    const { device: admin } = await makeAdmin();
    const { device: student } = await newStudent('camp@test.local');
    const base = { name: 'Announcement', segment: 'all', channels: ['email', 'inapp'], category: 'announcement', title: 'Hello {{user_name}}', body: 'New mock tests are live.', ctaLabel: 'Open', ctaPath: '/app/mock-tests' };
    expect((await admin.post('/api/admin/engagement/campaigns', { ...base, ctaPath: 'https://evil.example' })).status).toBe(400);
    const created = await admin.post('/api/admin/engagement/campaigns', base);
    expect(created.status).toBe(201);
    const id = created.body.id;

    const preview = await admin.get(`/api/admin/engagement/campaigns/${id}/preview`);
    expect(preview.body.email.html).toContain('Hello Test');
    const who = await admin.get(`/api/admin/engagement/campaigns/${id}/recipients`);
    expect(who.body).toMatchObject({ total: 1, email: 1, inapp: 1, matching: 1 });
    expect(who.body.users[0]).toMatchObject({ email: 'camp@test.local', channels: { email: null, inapp: null } });
    expect((await student.get(`/api/admin/engagement/campaigns/${id}/recipients`)).status).toBe(403);
    expect((await admin.get(`/api/admin/engagement/campaigns/${id}/recipients?search=nobody`)).body).toMatchObject({ total: 1, matching: 0 });
    expect((await admin.post(`/api/admin/engagement/campaigns/${id}/send`, { confirmRecipients: 7 })).status).toBe(409);
    const sent = await admin.post(`/api/admin/engagement/campaigns/${id}/send`, { confirmRecipients: 1 });
    expect(sent.body.dispatched).toEqual({ sent: 2 });
    expect((await admin.post(`/api/admin/engagement/campaigns/${id}/send`, { confirmRecipients: 1 })).status).toBe(409);
    expect(emails).toHaveLength(1);
    const history = await admin.get(`/api/admin/engagement/deliveries?campaignId=${id}`);
    expect(history.body.total).toBe(2);
    expect(history.body.deliveries[0]).toMatchObject({ email: 'camp@test.local', status: 'sent' });

    const inbox = await student.get('/api/notifications?category=announcement');
    expect(inbox.body.unread).toBe(1);
    const note = inbox.body.notifications[0];
    const ref = new URL(`http://x${note.link}`).searchParams.get('ref');
    await request(app).post('/api/engagement/click').send({ ref });
    await solve((await prisma.user.findUniqueOrThrow({ where: { email: 'camp@test.local' } })).id, new Date(now().getTime() + 1000));
    const analytics = await admin.get(`/api/admin/engagement/analytics?from=${istDayKey(now())}&to=${istDayKey(now())}`);
    const inapp = analytics.body.campaigns.find((c: { channel: string }) => c.channel === 'inapp');
    expect(inapp).toMatchObject({ sent: 1, clicked: 1, returned: 1, attempted: 1, firstQuestion: 1 });

    expect((await student.post(`/api/notifications/${note.id}/read`)).status).toBe(200);
    expect((await request(app).delete(`/api/notifications/${note.id}`).set(student.auth('DELETE'))).status).toBe(200);
    expect((await student.get('/api/notifications')).body.notifications).toHaveLength(0);
  });

  it('lets an administrator schedule and disable a challenge', async () => {
    const { device: admin } = await makeAdmin();
    const { device: student } = await newStudent('sched@test.local');
    const candidates = await admin.get('/api/admin/engagement/challenge-candidates?department=CS&subject=DBMS');
    const questionId = candidates.body.questions[0].id;
    const day = istDayKey(now());
    expect((await student.post('/api/admin/engagement/challenges', { day, department: 'CS', questionId })).status).toBe(403);
    const scheduled = await admin.post('/api/admin/engagement/challenges', { day, department: 'CS', questionId });
    expect(scheduled.status).toBe(201);
    expect((await student.get('/api/challenge/today')).body.question.id).toBe(questionId);
    expect((await admin.patch(`/api/admin/engagement/challenges/${scheduled.body.id}`, { enabled: false })).status).toBe(200);
    expect((await student.get('/api/challenge/today')).status).toBe(404);
  });

  it('protects the scheduler endpoint', async () => {
    expect((await request(app).post('/api/jobs/tick')).status).toBe(503);
    process.env.CRON_SECRET = 'a-long-enough-secret-value';
    expect((await request(app).post('/api/jobs/tick').set('x-cron-secret', 'wrong')).status).toBe(401);
    const ok = await request(app).post('/api/jobs/tick').set('x-cron-secret', process.env.CRON_SECRET);
    expect(ok.status).toBe(200);
    expect(await prisma.jobRun.count({ where: { status: 'ok' } })).toBe(5);
    delete process.env.CRON_SECRET;
  });
});

describe('engagement helpers', () => {
  it('counts streaks on challenge days', () => {
    expect(streakFromDays(['2027-01-01', '2027-01-02', '2027-01-04'], '2027-01-05')).toEqual({ current: 1, longest: 2 });
    expect(streakFromDays(['2027-01-01'], '2027-01-05')).toEqual({ current: 0, longest: 1 });
  });
  it('turns maths into readable text and fills templates safely', () => {
    expect(plainText('$\\frac{1}{2} \\leq x$')).toBe('(1)/(2) ≤ x');
    expect(fillTemplate('Hi {{user_name}}, {{missing}} there', { user_name: 'Asha' })).toBe('Hi Asha, there');
    expect(leastRecentlyUsed(['a', 'b', 'c'], ['a', 'b'])).toBe('c');
  });
  it('escapes user content in email', () => {
    const { html } = renderEmail({ layout: 'start', preheader: 'p', badge: 'b', heading: 'h', greeting: 'Hi <script>', intro: 'i', cta: { label: 'Go', url: 'https://x' }, preferencesUrl: 'https://p', unsubscribeUrl: 'https://u' });
    expect(html).not.toContain('<script>');
  });
});
