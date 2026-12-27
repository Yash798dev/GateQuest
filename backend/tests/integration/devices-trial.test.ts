import { describeDb, prisma, request, app, resetData, newStudent, makeAdmin, TestDevice, DAY } from '../helpers/db';
import { __testClock } from '../../src/services/clock';
import { MESSAGES } from '../../src/services/security/deviceAuth';

const EMAIL = 'student@example.com';

describeDb('trial lifecycle', () => {
  beforeEach(resetData);
  afterAll(() => prisma.$disconnect());

  it('Journey 1: registering starts exactly one 3-day trial with full access', async () => {
    const { device, userId, res } = await newStudent(EMAIL);
    expect(res.body.trialOutcome).toBe('GRANTED');
    expect(res.body.entitlement.tier).toBe('TRIAL');
    expect(res.body.entitlement.trial.status).toBe('ACTIVE');
    expect(res.body.device).toMatchObject({ slotsUsed: 1, slotLimit: 2 });

    const sub = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    expect(sub.trialEndsAt!.getTime() - sub.trialStartedAt!.getTime()).toBe(3 * DAY);
    expect(await prisma.trialGrant.count({ where: { userId } })).toBe(1);

    const status = await device.get('/api/billing/status');
    expect(status.status).toBe(200);
    const locked = status.body.features.filter((f: any) => !f.allowed && f.enabled);
    expect(locked).toHaveLength(0); // every enabled feature is open during the trial
  });

  it('login and logout never reset or extend the trial', async () => {
    const { device, userId } = await newStudent(EMAIL);
    const before = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    __testClock.advance(2 * DAY);
    await device.logout();
    const again = await device.login(EMAIL);
    expect(again.status).toBe(200);
    expect(again.body.trialOutcome).toBe('EXISTING');
    const after = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    expect(after.trialStartedAt).toEqual(before.trialStartedAt);
    expect(after.trialEndsAt).toEqual(before.trialEndsAt);
    expect(await prisma.trialGrant.count()).toBe(1);
  });

  it('trial expires on the server clock; the client clock is irrelevant', async () => {
    const { device } = await newStudent(EMAIL);
    __testClock.advance(3 * DAY - 60_000); // the idle session lapsed meanwhile, so sign in again
    const near = await device.login(EMAIL);
    expect(near.body.entitlement.tier).toBe('TRIAL');
    __testClock.advance(120_000);
    const s = await device.get('/api/billing/status');
    expect(s.body.entitlement.tier).toBe('FREE');
    expect(s.body.entitlement.trial.status).toBe('EXPIRED');
  });

  it('a client-sent timestamp cannot extend the trial', async () => {
    const d = new TestDevice();
    const res = await request(app).post('/api/auth/register').send({
      email: EMAIL, password: 'Password123!', fullName: 'X Y', targetDepartment: 'CS', device: await d.proof(EMAIL, 'register'),
      trialEndsAt: '2099-01-01T00:00:00Z', trialDays: 9999, trialStartedAt: '2099-01-01T00:00:00Z'
    });
    expect(res.status).toBe(201);
    const sub = await prisma.userSubscription.findFirstOrThrow();
    expect(sub.trialEndsAt!.getTime() - sub.trialStartedAt!.getTime()).toBe(3 * DAY);
  });

  it('concurrent logins create exactly one trial', async () => {
    const { device } = await newStudent(EMAIL);
    await device.logout();
    await prisma.userSubscription.deleteMany(); // simulate "first login after deploy" for an existing account
    await prisma.trialGrant.deleteMany();
    const results = await Promise.all(Array.from({ length: 6 }, async () => {
      const r = await device.login(EMAIL);
      return r.status;
    }));
    expect(results.filter(s => s === 200).length).toBeGreaterThanOrEqual(1);
    expect(await prisma.trialGrant.count()).toBe(1);
    expect(await prisma.userSubscription.count()).toBe(1);
  });

  it('Journey 5: another Gmail alias cannot claim a second trial', async () => {
    await newStudent('first.person@gmail.com');
    const second = new TestDevice('Other Phone', 'mobile');
    const res = await second.register('firstperson+promo@gmail.com');
    expect(res.status).toBe(409); // same mailbox
    expect(res.body.code).toBe('EMAIL_EXISTS');
  });

  it('Journey 5: a different Gmail on an already-bound device is blocked, logged, and gets no trial', async () => {
    const a = await newStudent('a@example.com');
    await a.device.logout();
    const countBefore = await prisma.user.count();
    const res = await a.device.register('b@example.com'); // same device key, different account
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DEVICE_BOUND_TO_OTHER_ACCOUNT');
    expect(await prisma.user.count()).toBe(countBefore); // account B was NOT created
    expect(await prisma.trialGrant.count()).toBe(1);
    const ev = await prisma.securityEvent.findFirst({ where: { eventType: 'ACCOUNT_SWITCH_ATTEMPT' } });
    expect(ev).not.toBeNull();
  });

  it('trial ledger blocks a second trial for a device even if ownership moves later', async () => {
    const a = await newStudent('a@example.com');
    // Simulate an admin-approved ownership change: the device becomes free, then a new account registers on it.
    await a.device.logout();
    await prisma.deviceRegistration.updateMany({ where: { userId: a.userId }, data: { status: 'REVOKED', revokedAt: new Date() } });
    const res = await a.device.register('b@example.com');
    expect(res.status).toBe(201);
    expect(res.body.trialOutcome).toBe('DENIED');
    expect(res.body.entitlement.tier).toBe('FREE');
    const sub = await prisma.userSubscription.findFirstOrThrow({ where: { user: { email: 'b@example.com' } } });
    expect(sub.trialDeniedReason).toBe('DEVICE_ALREADY_USED_TRIAL');
  });
});

describeDb('two devices, one active session', () => {
  beforeEach(resetData);

  async function twoDevices() {
    const laptop = await newStudent(EMAIL, 'Laptop');
    await laptop.device.logout();
    const mobile = new TestDevice('Phone', 'mobile', 'Android 15', 'Chrome Mobile');
    const r = await mobile.login(EMAIL);
    expect(r.status).toBe(200);
    expect(r.body.device.slotsUsed).toBe(2);
    await mobile.logout();
    return { laptop: laptop.device, mobile, userId: laptop.userId };
  }

  it('Scenario 1/3: both devices register; either can log in once the other has logged out', async () => {
    const { laptop, mobile } = await twoDevices();
    expect((await laptop.login(EMAIL)).status).toBe(200);
    await laptop.logout();
    expect((await mobile.login(EMAIL)).status).toBe(200);
  });

  it('logging out never releases a device slot', async () => {
    const { userId } = await twoDevices();
    expect(await prisma.deviceRegistration.count({ where: { userId, status: 'ACTIVE' } })).toBe(2);
  });

  it('Scenario 2: second login is rejected with a clear message and the first session is NOT terminated', async () => {
    const { laptop, mobile } = await twoDevices();
    expect((await laptop.login(EMAIL)).status).toBe(200);
    const blocked = await mobile.login(EMAIL);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('ANOTHER_DEVICE_ACTIVE');
    expect(blocked.body.error).toBe(MESSAGES.ANOTHER_DEVICE_ACTIVE);
    expect((await laptop.get('/api/auth/me')).status).toBe(200); // laptop still signed in
    expect(await prisma.userSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
    expect(await prisma.securityEvent.count({ where: { eventType: 'ANOTHER_DEVICE_ACTIVE' } })).toBe(1);
  });

  it('a session idle past the timeout no longer blocks the other device', async () => {
    const { laptop, mobile } = await twoDevices();
    await laptop.login(EMAIL);
    __testClock.advance(31 * 60_000);
    const res = await mobile.login(EMAIL);
    expect(res.status).toBe(200);
    expect((await laptop.get('/api/auth/me')).status).toBe(401); // stale laptop session is gone
  });

  it('stays signed in while unused, until the 24 hour login period ends', async () => {
    const { device } = await newStudent(EMAIL);
    __testClock.advance(23 * 60 * 60_000);
    expect((await device.get('/api/auth/me')).status).toBe(200);
    __testClock.advance(61 * 60_000);
    const res = await device.get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('Scenario 4: a revoked session cannot reach premium APIs', async () => {
    const { device } = await newStudent(EMAIL);
    const oldToken = device.token!;
    await device.logout();
    const res = await device.get('/api/billing/status');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SESSION_REVOKED');
    const mock = await request(app).post('/api/mock-tests').set(device.auth('POST', oldToken)).send({});
    expect(mock.status).toBe(401);
  });

  it('Scenario 5: simultaneous logins from two registered devices create exactly one session', async () => {
    const { laptop, mobile } = await twoDevices();
    const [a, b] = await Promise.all([laptop.login(EMAIL), mobile.login(EMAIL)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await prisma.userSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('Journey 4: a third device is rejected - no device, no session, no trial change, admin alerted', async () => {
    const { userId } = await twoDevices();
    const subBefore = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    const third = new TestDevice('Tablet', 'tablet', 'iPadOS', 'Safari');
    const res = await third.login(EMAIL);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DEVICE_LIMIT_EXCEEDED');
    expect(res.body.error).toBe(MESSAGES.DEVICE_LIMIT);
    expect(res.body.token).toBeUndefined();

    expect(await prisma.deviceRegistration.count({ where: { userId } })).toBe(2);
    expect(await prisma.deviceRegistration.count({ where: { userId, status: 'REVOKED' } })).toBe(0);
    expect(await prisma.userSession.count({ where: { status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.userSubscription.findUniqueOrThrow({ where: { userId } })).toEqual(subBefore);

    await new Promise(r => setTimeout(r, 300)); // notification delivery is asynchronous
    const ev = await prisma.securityEvent.findFirstOrThrow({ where: { eventType: 'DEVICE_LIMIT_EXCEEDED' } });
    expect(ev.userId).toBe(userId);
    expect(ev.accountEmail).toBe(EMAIL);
    expect((ev.existingDevices as any[]).length).toBe(2);
    expect((ev.attemptedDevice as any).type).toBe('tablet');
    expect(ev.ipAddress === null || /\.0$|::$/.test(ev.ipAddress)).toBe(true); // masked
    expect(JSON.stringify(ev)).not.toContain(third.jwk.x); // only a masked identifier is stored
    expect(await prisma.notification.count({ where: { audience: 'ADMIN' } })).toBe(1);
  });

  it('repeated third-device attempts are de-duplicated into one event with a counter', async () => {
    await twoDevices();
    const third = new TestDevice('Tablet', 'tablet');
    for (let i = 0; i < 3; i++) expect((await third.login(EMAIL)).status).toBe(403);
    await new Promise(r => setTimeout(r, 300));
    const events = await prisma.securityEvent.findMany({ where: { eventType: 'DEVICE_LIMIT_EXCEEDED' } });
    expect(events).toHaveLength(1);
    expect(events[0].occurrenceCount).toBe(3);
    expect(await prisma.notification.count({ where: { audience: 'ADMIN' } })).toBe(1);
  });

  it('the blocked login stays blocked even if notification delivery fails', async () => {
    await twoDevices();
    const spy = jest.spyOn(prisma.notification, 'create').mockRejectedValue(new Error('notifier down'));
    const res = await new TestDevice('Tablet', 'tablet').login(EMAIL);
    expect(res.status).toBe(403);
    await new Promise(r => setTimeout(r, 300));
    spy.mockRestore();
    const ev = await prisma.securityEvent.findFirstOrThrow({ where: { eventType: 'DEVICE_LIMIT_EXCEEDED' } });
    expect(ev.notificationStatus).toBe('FAILED'); // the event is persisted regardless
  });

  it('simultaneous registration of new devices never exceeds two slots', async () => {
    const first = await newStudent(EMAIL, 'Laptop');
    await first.device.logout();
    const newcomers = Array.from({ length: 5 }, (_, i) => new TestDevice(`New ${i}`, 'mobile'));
    const results = await Promise.all(newcomers.map(d => d.login(EMAIL)));
    expect(results.filter(r => r.status === 200)).toHaveLength(1); // single active session rule
    expect(await prisma.deviceRegistration.count({ where: { userId: first.userId, status: 'ACTIVE' } })).toBeLessThanOrEqual(2);
    expect(await prisma.userSession.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('the database itself refuses a third active device and a second active session', async () => {
    const { userId } = await twoDevices();
    const any = await prisma.deviceRegistration.findFirstOrThrow({ where: { userId } });
    await expect(
      prisma.deviceRegistration.create({
        data: { userId, deviceIdentifierHash: 'f'.repeat(64), publicKeyJwk: {}, deviceName: 'x', deviceType: 'other', platform: 'x', browser: 'x' }
      })
    ).rejects.toThrow();
    await prisma.userSession.create({ data: { userId, deviceRegistrationId: any.id, sessionTokenHash: 'a', expiresAt: new Date(Date.now() + DAY) } });
    await expect(
      prisma.userSession.create({ data: { userId, deviceRegistrationId: any.id, sessionTokenHash: 'b', expiresAt: new Date(Date.now() + DAY) } })
    ).rejects.toThrow();
  });

  it('clearing browser storage cannot release a registration: a new key is just a new (third) device', async () => {
    const { userId } = await twoDevices();
    const reinstalled = new TestDevice('Laptop (cleared storage)', 'laptop'); // new key pair, same physical laptop
    const res = await reinstalled.login(EMAIL);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DEVICE_LIMIT_EXCEEDED');
    expect(await prisma.deviceRegistration.count({ where: { userId, status: 'ACTIVE' } })).toBe(2);
  });

  it('a wrong password never reaches the device logic (no slot consumed, no event)', async () => {
    await newStudent(EMAIL);
    const attacker = new TestDevice('Evil', 'laptop');
    const res = await request(app).post('/api/auth/login').send({ email: EMAIL, password: 'wrong-password', device: await attacker.proof(EMAIL, 'login') });
    expect(res.status).toBe(401);
    expect(await prisma.deviceRegistration.count()).toBe(1);
  });

  it('rejects a forged / replayed / cross-account device proof', async () => {
    await newStudent(EMAIL);
    const d = new TestDevice();
    const proof = await d.proof(EMAIL, 'login');
    const tampered = { ...proof, signature: proof.signature.slice(0, -4) + 'AAAA' };
    expect((await request(app).post('/api/auth/login').send({ email: EMAIL, password: 'Password123!', device: tampered })).body.code).toBe('INVALID_DEVICE_PROOF');
    const noDevice = await request(app).post('/api/auth/login').send({ email: EMAIL, password: 'Password123!' });
    expect(noDevice.status).toBe(400);
    const registerProofForLogin = await d.proof(EMAIL, 'register');
    expect((await request(app).post('/api/auth/login').send({ email: EMAIL, password: 'Password123!', device: registerProofForLogin })).body.code).toBe('INVALID_DEVICE_PROOF');
  });

  it('a stolen token is useless without the registered device key', async () => {
    const { device } = await newStudent(EMAIL);
    const thief = new TestDevice('Thief');
    const res = await request(app).get('/api/auth/me').set(thief.auth('GET', device.token!));
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('DEVICE_PROOF_INVALID');
    const bare = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${device.token}`);
    expect(bare.status).toBe(401);
  });

  it('a legacy JWT without a server session is rejected', async () => {
    const { userId } = await newStudent(EMAIL);
    const jwt = require('jsonwebtoken');
    const legacy = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${legacy}`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SESSION_UPGRADE_REQUIRED');
  });

  it('exposes a masked two-slot summary on the My Devices endpoint', async () => {
    const { laptop } = await twoDevices();
    await laptop.login(EMAIL);
    const res = await laptop.get('/api/devices');
    expect(res.body).toMatchObject({ used: 2, limit: 2 });
    expect(res.body.devices).toHaveLength(2);
    expect(res.body.devices.filter((d: any) => d.hasActiveSession)).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain('publicKey');
  });
});
