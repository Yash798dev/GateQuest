import jwt from 'jsonwebtoken';
import { describeDb, prisma, request, app, resetData, newStudent, TestDevice, seedQuestion } from '../helpers/db';

describeDb('attacker-style regression tests', () => {
  beforeEach(resetData);

  it('forged JWT signed with the wrong secret is rejected', async () => {
    const { userId } = await newStudent('v@example.com');
    const forged = jwt.sign({ userId, sid: 'whatever' }, 'attacker-secret');
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
  });

  it('a valid-secret JWT for a session id that does not exist is rejected', async () => {
    const { userId, device } = await newStudent('v@example.com');
    const forged = jwt.sign({ userId, sid: '00000000-0000-0000-0000-000000000000' }, process.env.JWT_SECRET!);
    expect((await request(app).get('/api/auth/me').set(device.auth('GET', forged))).status).toBe(401);
  });

  it('a token cannot be re-pointed at another user\'s session', async () => {
    const a = await newStudent('a@example.com');
    const b = await newStudent('b@example.com', 'B laptop');
    const sidA = (jwt.decode(a.device.token!) as any).sid;
    const crossed = jwt.sign({ userId: b.userId, sid: sidA }, process.env.JWT_SECRET!);
    expect((await request(app).get('/api/auth/me').set(b.device.auth('GET', crossed))).status).toBe(401);
  });

  it('modified client state (localStorage / forged flags) is ignored: entitlement comes only from the server', async () => {
    const { device } = await newStudent('v@example.com');
    const res = await request(app).get('/api/billing/status').set({ ...device.auth('GET'), 'X-Premium': 'true', 'X-Plan': 'premium' }).query({ tier: 'PREMIUM', premium: 'true' });
    expect(res.body.entitlement.tier).toBe('TRIAL');
    const mass = await device.put('/api/auth/profile', { displayName: 'Hacker', isAdmin: true, premiumExpiresAt: '2099-01-01', trialEndsAt: '2099-01-01' });
    expect(mass.status).toBe(200);
    const user = await prisma.user.findFirstOrThrow();
    expect(user.isAdmin).toBe(false);
    const sub = await prisma.userSubscription.findFirstOrThrow();
    expect(sub.premiumExpiresAt).toBeNull();
  });

  it('a student cannot promote themselves or touch the plan / features', async () => {
    const { device, userId } = await newStudent('v@example.com');
    expect((await device.patch(`/api/admin/users/${userId}`, { isAdmin: true })).status).toBe(403);
    expect((await device.put('/api/admin/billing/features/mock_test.start', { accessType: 'FREE', confirm: true })).status).toBe(403);
  });

  it('JWT algorithm confusion: an unsigned (alg=none) token is rejected', async () => {
    const { userId } = await newStudent('v@example.com');
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ userId, sid: 'x' })).toString('base64url');
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${header}.${body}.`)).status).toBe(401);
  });

  it('SQL-injection style input is handled as data', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: "' OR 1=1 --@x.com", password: "' OR '1'='1", device: {} });
    expect([400, 401]).toContain(res.status);
    const d = new TestDevice();
    const reg = await request(app).post('/api/auth/register').send({ email: "o'brien+x@example.com", password: 'Password123!', fullName: "Robert'); DROP TABLE users;--", targetDepartment: 'CS', device: await d.proof("o'brien+x@example.com", 'register') });
    expect(reg.status).toBe(201);
    expect(await prisma.user.count()).toBe(1);
  });

  it('device names are sanitised (no markup stored for the admin console)', async () => {
    const d = new TestDevice('<img src=x onerror=alert(1)>Laptop', 'laptop', '<script>x</script>Win', 'Chrome');
    expect((await d.register('xss@example.com')).status).toBe(201);
    const dev = await prisma.deviceRegistration.findFirstOrThrow();
    expect(dev.deviceName).not.toMatch(/[<>]/);
    expect(dev.platform).not.toMatch(/[<>]/);
  });

  it('login responses never leak password hashes, key material or other accounts', async () => {
    const res = (await newStudent('leak@example.com')).res;
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/passwordHash|password_hash|\$2b\$|publicKey|privateKey/i);
  });

  it('brute-force limiter slows repeated failed sign-ins for one account', async () => {
    await newStudent('brute@example.com');
    process.env.ENABLE_RATE_LIMIT_TESTS = 'true';
    try {
      const d = new TestDevice('Attacker');
      let limited = 0;
      for (let i = 0; i < 14; i++) {
        const r = await request(app).post('/api/auth/login').send({ email: 'brute@example.com', password: `guess-${i}-xxxx`, device: await d.proof('brute@example.com', 'login') });
        if (r.status === 429) limited++;
      }
      expect(limited).toBeGreaterThan(0);
    } finally {
      delete process.env.ENABLE_RATE_LIMIT_TESTS;
    }
  });

  it('AI hourly limiter and concurrency limiter protect provider credits', async () => {
    const { device } = await newStudent('ai@example.com');
    await seedQuestion();
    process.env.ENABLE_RATE_LIMIT_TESTS = 'true';
    try {
      const codes: number[] = [];
      const calls = await Promise.all(Array.from({ length: 8 }, () => device.post('/api/ai-tutor/ask', { question: 'merge sort' })));
      for (const c of calls) codes.push(c.status);
      expect(codes.filter(c => c === 200).length).toBeGreaterThanOrEqual(1);
      expect(codes.filter(c => c === 429).length).toBeGreaterThanOrEqual(1); // max 2 concurrent per user
    } finally {
      delete process.env.ENABLE_RATE_LIMIT_TESTS;
    }
  });

  it('oversized and malformed AI prompts are bounded', async () => {
    const { device } = await newStudent('ai2@example.com');
    const huge = await device.post('/api/ai-tutor/ask', { question: 'x'.repeat(50_000) });
    expect(huge.status).toBe(200); // truncated server-side to 1500 chars, never passed through whole
    const bad = await device.post('/api/ai-tutor/ask', { question: { $ne: null } });
    expect(bad.status).toBe(400);
  });

  it('password reset revokes live sessions', async () => {
    const { device } = await newStudent('reset@example.com');
    const fp = await request(app).post('/api/auth/forgot-password').send({ email: 'reset@example.com' });
    const token = fp.body.devResetToken;
    expect(token).toBeTruthy();
    expect((await request(app).post('/api/auth/reset-password').send({ token, newPassword: 'NewPassword123!' })).status).toBe(200);
    const res = await device.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SESSION_REVOKED');
  });

  it('the webhook endpoint rejects GET and tiny/empty bodies without side effects', async () => {
    expect((await request(app).get('/api/billing/webhook/razorpay')).status).toBe(404);
    const res = await request(app).post('/api/billing/webhook/razorpay').set('Content-Type', 'application/json').send('');
    expect(res.status).toBe(400);
    expect(await prisma.webhookEvent.count()).toBe(0);
  });
});
