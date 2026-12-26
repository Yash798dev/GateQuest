import { describeDb, prisma, request, app, resetData, newStudent, makeAdmin, TestDevice, DAY } from '../helpers/db';
import { __testClock } from '../../src/services/clock';
import config from '../../src/config/env';

const EMAIL = 'owner@example.com';
const ADMIN = 'admin@test.local';

describeDb('device replacement and admin security console', () => {
  beforeEach(resetData);

  /** Owner with laptop + phone registered (both logged out) and a premium plan running. */
  async function ownerWithTwoDevices() {
    const laptop = await newStudent(EMAIL, 'Laptop');
    await laptop.device.logout();
    const phone = new TestDevice('Old Phone', 'mobile', 'Android 13', 'Chrome');
    await phone.login(EMAIL);
    await phone.logout();
    await prisma.userSubscription.update({ where: { userId: laptop.userId }, data: { premiumStartedAt: new Date(), premiumExpiresAt: new Date(Date.now() + 20 * DAY) } });
    const phoneReg = await prisma.deviceRegistration.findFirstOrThrow({ where: { userId: laptop.userId, deviceName: 'Old Phone' } });
    return { laptop: laptop.device, phone, userId: laptop.userId, phoneReg };
  }

  async function submitRequest(newDevice: TestDevice, oldDeviceId: string, extra: Record<string, unknown> = {}) {
    return request(app).post('/api/auth/device-replacement').send({
      email: EMAIL, password: 'Password123!', oldDeviceId, reason: 'My phone was stolen last week', contactNote: 'WhatsApp 9999999999',
      device: await newDevice.proof(EMAIL, 'replace'), ...extra
    });
  }

  it('Journey 6: verified replacement keeps trial + premium, revokes the old device, registers the new one', async () => {
    const { userId, phone, phoneReg } = await ownerWithTwoDevices();
    const before = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    const admin = await makeAdmin();
    const grantsBefore = await prisma.trialGrant.count();
    const newPhone = new TestDevice('New Phone', 'mobile', 'Android 15', 'Chrome');

    // The new phone can't sign in yet (2/2 slots used).
    expect((await newPhone.login(EMAIL)).status).toBe(403);

    // 1) list the replaceable devices (password-authenticated) and 2) file the request.
    const listed = await request(app).post('/api/auth/device-replacement/devices').send({ email: EMAIL, password: 'Password123!' });
    expect(listed.body.devices.map((d: any) => d.name).sort()).toEqual(['Laptop', 'Old Phone']);
    const created = await submitRequest(newPhone, phoneReg.id);
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('PENDING');

    // Nothing changed yet: still blocked, old device still registered.
    expect((await newPhone.login(EMAIL)).status).toBe(403);
    expect((await prisma.deviceRegistration.findUniqueOrThrow({ where: { id: phoneReg.id } })).status).toBe('ACTIVE');
    await new Promise(r => setTimeout(r, 300));
    expect(await prisma.notification.count({ where: { audience: 'ADMIN', type: 'DEVICE_REPLACEMENT_REQUESTED' } })).toBe(1);

    // The admin reviews it.
    const list = await admin.device.get('/api/admin/replacements?status=PENDING');
    expect(list.body.requests).toHaveLength(1);
    expect(list.body.requests[0]).toMatchObject({ accountEmail: EMAIL, oldDevice: { name: 'Old Phone' }, newDevice: { name: 'New Phone' } });
    const id = list.body.requests[0].id;

    // Approval needs confirmation AND recorded identity verification.
    expect((await admin.device.post(`/api/admin/replacements/${id}/approve`, { verificationMethod: 'PAYMENT_RECEIPT', verificationNote: 'matched receipt id' })).status).toBe(400);
    expect((await admin.device.post(`/api/admin/replacements/${id}/approve`, { confirm: true })).status).toBe(400);
    const ok = await admin.device.post(`/api/admin/replacements/${id}/approve`, { confirm: true, verificationMethod: 'PAYMENT_RECEIPT', verificationNote: 'Matched Razorpay receipt and video call' });
    expect(ok.status).toBe(200);

    // Old device is revoked and cannot come back; the new one works.
    expect((await prisma.deviceRegistration.findUniqueOrThrow({ where: { id: phoneReg.id } })).status).toBe('REVOKED');
    const oldTry = await phone.login(EMAIL);
    expect(oldTry.status).toBe(403);
    expect(oldTry.body.code).toBe('DEVICE_REVOKED');
    const fresh = await newPhone.login(EMAIL);
    expect(fresh.status).toBe(200);
    expect(fresh.body.device.slotsUsed).toBe(2);

    // Trial + premium untouched; no new trial; audit + notification recorded.
    const after = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    expect(after.trialStartedAt).toEqual(before.trialStartedAt);
    expect(after.trialEndsAt).toEqual(before.trialEndsAt);
    expect(after.premiumExpiresAt).toEqual(before.premiumExpiresAt);
    expect(await prisma.trialGrant.count()).toBe(grantsBefore);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'DEVICE_REPLACEMENT_APPROVED' } });
    expect(audit).toMatchObject({ targetUserId: userId });
    expect((audit.metadata as any).verificationMethod).toBe('PAYMENT_RECEIPT');
    expect(await prisma.notification.count({ where: { userId, type: 'DEVICE_REPLACEMENT_APPROVED' } })).toBe(1);
  });

  it('approval revokes live sessions on the replaced device', async () => {
    const { phone, phoneReg, userId } = await ownerWithTwoDevices();
    await phone.login(EMAIL); // the "lost" phone currently holds the active session
    const admin = await makeAdmin();
    const newPhone = new TestDevice('New Phone', 'mobile');
    const id = (await submitRequest(newPhone, phoneReg.id)).body.id;
    await admin.device.post(`/api/admin/replacements/${id}/approve`, { confirm: true, verificationMethod: 'REGISTERED_PHONE_CALL', verificationNote: 'Called the registered number and confirmed' });
    expect((await phone.get('/api/auth/me')).status).toBe(401);
    expect(await prisma.userSession.count({ where: { userId, status: 'ACTIVE' } })).toBe(0);
  });

  it('rejected requests change nothing', async () => {
    const { phoneReg } = await ownerWithTwoDevices();
    const admin = await makeAdmin();
    const newPhone = new TestDevice('New Phone', 'mobile');
    const id = (await submitRequest(newPhone, phoneReg.id)).body.id;
    expect((await admin.device.post(`/api/admin/replacements/${id}/reject`, {})).status).toBe(400);
    expect((await admin.device.post(`/api/admin/replacements/${id}/reject`, { decisionNote: 'Could not verify ownership' })).status).toBe(200);
    expect((await newPhone.login(EMAIL)).status).toBe(403);
    expect((await admin.device.post(`/api/admin/replacements/${id}/approve`, { confirm: true, verificationMethod: 'OTHER', verificationNote: 'trying to flip a decision' })).body.code).toBe('ALREADY_DECIDED');
    expect((await prisma.deviceRegistration.findUniqueOrThrow({ where: { id: phoneReg.id } })).status).toBe('ACTIVE');
  });

  it('request abuse controls: password required, own devices only, one pending request, daily cap', async () => {
    const { phoneReg } = await ownerWithTwoDevices();
    const other = await newStudent('someone@example.com', 'Other Laptop');
    const otherDevice = await prisma.deviceRegistration.findFirstOrThrow({ where: { userId: other.userId } });
    const newPhone = new TestDevice('New Phone', 'mobile');

    const wrongPw = await request(app).post('/api/auth/device-replacement').send({ email: EMAIL, password: 'nope-nope-nope', oldDeviceId: phoneReg.id, reason: 'long enough reason', device: await newPhone.proof(EMAIL, 'replace') });
    expect(wrongPw.status).toBe(401);
    expect((await submitRequest(newPhone, otherDevice.id)).body.code).toBe('OLD_DEVICE_NOT_FOUND'); // someone else's device id
    expect((await submitRequest(newPhone, phoneReg.id, { reason: 'short' })).status).toBe(400);
    expect((await submitRequest(newPhone, phoneReg.id)).status).toBe(201);
    expect((await submitRequest(newPhone, phoneReg.id)).body.code).toBe('REQUEST_ALREADY_PENDING');

    const original = config.deviceReplacementMaxPerDay;
    config.deviceReplacementMaxPerDay = 1;
    try {
      expect((await submitRequest(newPhone, phoneReg.id)).body.code).toBe('RATE_LIMITED');
    } finally {
      config.deviceReplacementMaxPerDay = original;
    }
    // a request must come from the device that holds the proof key (replace-purpose signature)
    const forged = await submitRequest(newPhone, phoneReg.id, { device: { ...(await newPhone.proof(EMAIL, 'login')) } });
    expect(forged.status).toBe(400);
  });

  it('a device already bound to another account cannot be the replacement', async () => {
    const { phoneReg } = await ownerWithTwoDevices();
    const stranger = await newStudent('stranger@example.com', 'Stranger Laptop');
    const res = await submitRequest(stranger.device, phoneReg.id);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DEVICE_BOUND_TO_OTHER_ACCOUNT');
  });

  it('admins cannot approve their own replacement', async () => {
    const admin = await newStudent(ADMIN, 'Admin Laptop');
    await admin.device.logout();
    const second = new TestDevice('Admin Phone', 'mobile');
    await second.login(ADMIN);
    await second.logout();
    const reg = await prisma.deviceRegistration.findFirstOrThrow({ where: { userId: admin.userId, deviceName: 'Admin Phone' } });
    const newOne = new TestDevice('Admin New', 'mobile');
    const created = await request(app).post('/api/auth/device-replacement').send({ email: ADMIN, password: 'Password123!', oldDeviceId: reg.id, reason: 'lost my phone', device: await newOne.proof(ADMIN, 'replace') });
    expect(created.status).toBe(201);
    await admin.device.login(ADMIN);
    const res = await admin.device.post(`/api/admin/replacements/${created.body.id}/approve`, { confirm: true, verificationMethod: 'OTHER', verificationNote: 'approving myself' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
  });

  it('security alerts console: summary, event list, detail with registered devices, review audit trail', async () => {
    await ownerWithTwoDevices();
    const admin = await makeAdmin();
    for (let i = 0; i < 2; i++) await new TestDevice('Tablet', 'tablet').login(EMAIL); // 2 different 3rd devices
    await new Promise(r => setTimeout(r, 300));

    const summary = await admin.device.get('/api/admin/security/summary');
    expect(summary.status).toBe(200);
    expect(summary.body.thirdDeviceAttempts).toBe(2);
    expect(summary.body.recentBlockedLogins.length).toBeGreaterThan(0);
    expect(summary.body.unreadNotifications).toBeGreaterThan(0);

    const events = await admin.device.get('/api/admin/security/events?type=DEVICE_LIMIT_EXCEEDED');
    expect(events.body.events.length).toBe(2);
    const id = events.body.events[0].id;
    const detail = await admin.device.get(`/api/admin/security/events/${id}`);
    expect(detail.body.registeredDevices).toHaveLength(2);
    expect(detail.body.event.attemptedDevice.identifier).toMatch(/…/);

    expect((await admin.device.patch(`/api/admin/security/events/${id}`, { reviewStatus: 'BOGUS' })).status).toBe(400);
    const reviewed = await admin.device.patch(`/api/admin/security/events/${id}`, { reviewStatus: 'REVIEWED', reviewNote: 'Owner confirmed by phone' });
    expect(reviewed.body.event.reviewStatus).toBe('REVIEWED');
    expect(await prisma.auditLog.count({ where: { action: 'SECURITY_EVENT_REVIEWED' } })).toBe(1);

    const notes = await admin.device.get('/api/admin/notifications');
    expect(notes.body.unread).toBeGreaterThan(0);
    await admin.device.post('/api/admin/notifications/read');
    expect((await admin.device.get('/api/admin/notifications')).body.unread).toBe(0);
  });

  it('billing console: overview, subscriptions, payments, plan/trial config with confirmation and audit', async () => {
    await newStudent('s1@example.com');
    const admin = await makeAdmin();
    const overview = await admin.device.get('/api/admin/billing/overview');
    expect(overview.body).toMatchObject({ trialActive: 2, premiumActive: 0, plan: { pricePaise: 19900, durationDays: 30 }, trialDays: 3 });

    const subs = await admin.device.get('/api/admin/billing/subscriptions?filter=trial&search=s1@');
    expect(subs.body.subscriptions).toHaveLength(1);

    expect((await admin.device.put('/api/admin/billing/plan', { pricePaise: 25000 })).status).toBe(400); // confirm required
    expect((await admin.device.put('/api/admin/billing/plan', { pricePaise: 12.5, confirm: true })).status).toBe(400);
    expect((await admin.device.put('/api/admin/billing/plan', { pricePaise: 25000, durationDays: 45, confirm: true })).status).toBe(200);
    const status = await admin.device.get('/api/billing/status');
    expect(status.body.plan).toMatchObject({ pricePaise: 25000, durationDays: 45 });

    expect((await admin.device.put('/api/admin/billing/settings', { trialDays: 400, confirm: true })).status).toBe(400);
    expect((await admin.device.put('/api/admin/billing/settings', { trialDays: 10, confirm: true })).status).toBe(200);
    const late = await newStudent('s2@example.com', 'Laptop 2');
    const sub = await prisma.userSubscription.findUniqueOrThrow({ where: { userId: late.userId } });
    expect(sub.trialEndsAt!.getTime() - sub.trialStartedAt!.getTime()).toBe(10 * DAY);
    // trials already running are never rewritten
    const first = await prisma.userSubscription.findFirstOrThrow({ where: { user: { email: 's1@example.com' } } });
    expect(first.trialEndsAt!.getTime() - first.trialStartedAt!.getTime()).toBe(3 * DAY);
    expect(await prisma.auditLog.count({ where: { action: { in: ['PLAN_UPDATED', 'TRIAL_DAYS_UPDATED'] } } })).toBe(2);
    __testClock.reset();
  });

  it('admin routes reject anonymous and non-admin callers on every endpoint family', async () => {
    const { device } = await newStudent(EMAIL);
    const paths = [
      ['get', '/api/admin/security/summary'], ['get', '/api/admin/security/events'], ['get', '/api/admin/replacements'],
      ['get', '/api/admin/billing/overview'], ['get', '/api/admin/billing/payments'], ['get', '/api/admin/billing/subscriptions'],
      ['put', '/api/admin/billing/plan'], ['put', '/api/admin/billing/settings'], ['put', '/api/admin/billing/features/ai_tutor.use'],
      ['post', '/api/admin/billing/reconcile'], ['get', '/api/admin/audit'], ['get', '/api/admin/notifications'],
      ['post', '/api/admin/replacements/x/approve'], ['patch', '/api/admin/users/x']
    ] as const;
    for (const [method, path] of paths) {
      const anon = await (request(app) as any)[method](path).send({});
      expect([path, anon.status]).toEqual([path, 401]);
      const user = await (device as any)[method](path, { confirm: true, pricePaise: 1 });
      expect([path, user.status]).toEqual([path, 403]);
    }
    const plan = await prisma.subscriptionPlan.findFirst();
    expect(plan === null || plan.pricePaise === 19900).toBe(true);
  });

  it('user notifications: students see their own device and payment notices only', async () => {
    const { phoneReg, userId, laptop } = await ownerWithTwoDevices();
    const newPhone = new TestDevice('New Phone', 'mobile');
    await submitRequest(newPhone, phoneReg.id);
    await laptop.login(EMAIL);
    const mine = await laptop.get('/api/notifications');
    expect(mine.body.notifications.map((n: any) => n.type)).toContain('DEVICE_REPLACEMENT_REQUESTED');
    expect(await prisma.notification.count({ where: { userId } })).toBeGreaterThan(0);
    await laptop.post('/api/notifications/read');
    expect((await laptop.get('/api/notifications')).body.unread).toBe(0);
  });
});
