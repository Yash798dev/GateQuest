import { describeDb, prisma, request, app, resetData, newStudent, TestDevice, DAY, FakeGateway, checkoutSignature, webhookRequest } from '../helpers/db';
import { __testClock } from '../../src/services/clock';
import { setGatewayForTests } from '../../src/services/billing/gateway';
import { reconcilePendingPayments } from '../../src/services/billing/paymentService';
import config from '../../src/config/env';

const EMAIL = 'payer@example.com';

describeDb('Razorpay payments and premium lifecycle', () => {
  let gw: FakeGateway;
  beforeEach(async () => {
    await resetData();
    gw = new FakeGateway();
    setGatewayForTests(gw);
  });

  async function student(email = EMAIL) {
    const s = await newStudent(email);
    return s;
  }
  async function order(device: TestDevice, body: object = {}) {
    const res = await device.post('/api/billing/orders', body);
    expect([200, 201]).toContain(res.status);
    return res.body as { orderId: string; amountPaise: number; currency: string; durationDays: number };
  }
  const verify = (device: TestDevice, orderId: string, paymentId: string, signature = checkoutSignature(orderId, paymentId)) =>
    device.post('/api/billing/verify', { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature });
  const relogin = async (device: TestDevice, email = EMAIL) => {
    expect((await device.login(email)).status).toBe(200);
  };
  const tier = async (device: TestDevice) => (await device.get('/api/billing/status')).body.entitlement.tier as string;

  it('creates an order from server-side price only; client-supplied amount/currency/duration/user are ignored', async () => {
    const { device } = await student();
    const o = await order(device, { amountPaise: 1, amount: 1, currency: 'USD', durationDays: 9999, userId: 'someone-else', planId: 'x' });
    expect(o).toMatchObject({ amountPaise: 19900, currency: 'INR', durationDays: 90 });
    const row = await prisma.payment.findFirstOrThrow();
    expect(row).toMatchObject({ amountPaise: 19900, currency: 'INR', durationDays: 90, status: 'CREATED' });
    expect(gw.orders.get(o.orderId)!.amount).toBe(19900);
  });

  it('never exposes the key secret', async () => {
    const { device } = await student();
    const res = await device.post('/api/billing/orders');
    expect(JSON.stringify(res.body)).not.toContain('unit_test_key_secret');
    expect(res.body.keyId).toBe('rzp_test_unitkey');
  });

  it('duplicate clicks / refresh reuse the same open order', async () => {
    const { device } = await student();
    const results = await Promise.all([1, 2, 3, 4].map(() => device.post('/api/billing/orders')));
    const ids = new Set(results.map(r => r.body.orderId));
    expect(ids.size).toBe(1);
    expect(gw.createCalls).toBe(1);
    expect(await prisma.payment.count()).toBe(1);
  });

  it('valid payment: verified server-side, 90 days of premium, trial history untouched', async () => {
    const { device, userId } = await student();
    const trialBefore = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    const o = await order(device);
    const p = gw.pay(o.orderId);
    const res = await verify(device, o.orderId, p.id);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PAID');
    expect(res.body.entitlement.tier).toBe('PREMIUM');

    const sub = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    expect(sub.premiumExpiresAt!.getTime() - sub.premiumStartedAt!.getTime()).toBe(90 * DAY);
    expect(sub.trialStartedAt).toEqual(trialBefore.trialStartedAt);
    expect(sub.trialEndsAt).toEqual(trialBefore.trialEndsAt);
    const pay = await prisma.payment.findFirstOrThrow();
    expect(pay).toMatchObject({ status: 'PAID', razorpayPaymentId: p.id });
    expect(await prisma.notification.count({ where: { userId, type: 'PREMIUM_ACTIVATED' } })).toBe(1);

    const history = await device.get('/api/billing/payments');
    expect(history.body.payments[0]).toMatchObject({ status: 'PAID', amountPaise: 19900 });
  });

  it('rejects an invalid signature and grants nothing', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    const res = await verify(device, o.orderId, p.id, checkoutSignature(o.orderId, p.id, 'wrong_secret'));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_SIGNATURE');
    expect(await tier(device)).toBe('TRIAL');
    expect((await prisma.payment.findFirstOrThrow()).status).toBe('CREATED');
    expect(await prisma.securityEvent.count({ where: { eventType: 'PAYMENT_SIGNATURE_INVALID' } })).toBe(1);
  });

  it('rejects wrong amount and wrong currency even with a valid signature', async () => {
    const { device, userId } = await student();
    const o = await order(device);
    const cheap = gw.pay(o.orderId, 'captured', { amount: 100 });
    expect((await verify(device, o.orderId, cheap.id)).body.status).toBe('MISMATCH');
    const usd = gw.pay(o.orderId, 'captured', { currency: 'USD' });
    expect((await verify(device, o.orderId, usd.id)).body.status).toBe('MISMATCH');
    expect((await prisma.userSubscription.findUniqueOrThrow({ where: { userId } })).premiumExpiresAt).toBeNull();
    expect((await prisma.payment.findFirstOrThrow()).status).not.toBe('PAID');
    expect(await prisma.securityEvent.count({ where: { eventType: 'PAYMENT_MISMATCH' } })).toBeGreaterThan(0);
  });

  it('rejects a payment that belongs to a different order', async () => {
    const { device } = await student();
    const a = await order(device);
    await prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 3600_000) } }); // outside reuse window
    const b = await order(device);
    expect(b.orderId).not.toBe(a.orderId);
    const paidB = gw.pay(b.orderId);
    const res = await verify(device, a.orderId, paidB.id); // valid HMAC for (A, payB) - but payB belongs to order B
    expect(res.body.status).toBe('MISMATCH');
    expect(await tier(device)).toBe('TRIAL');
  });

  it('another account cannot verify or reconcile someone else\'s order', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    const attacker = (await student('attacker@example.com')).device;
    expect((await verify(attacker, o.orderId, p.id)).status).toBe(404);
    expect((await attacker.post(`/api/billing/orders/${o.orderId}/reconcile`)).status).toBe(404);
    expect(await tier(attacker)).toBe('TRIAL');
    expect((await prisma.payment.findFirstOrThrow()).status).toBe('CREATED');
    expect(await prisma.securityEvent.count({ where: { eventType: 'PAYMENT_MISMATCH' } })).toBe(1);
  });

  it('a duplicate callback does not activate twice', async () => {
    const { device, userId } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    await verify(device, o.orderId, p.id);
    const first = (await prisma.userSubscription.findUniqueOrThrow({ where: { userId } })).premiumExpiresAt;
    const again = await verify(device, o.orderId, p.id);
    expect(again.body).toMatchObject({ status: 'PAID', alreadyProcessed: true });
    expect((await prisma.userSubscription.findUniqueOrThrow({ where: { userId } })).premiumExpiresAt).toEqual(first);
    expect(await prisma.auditLog.count({ where: { action: 'PAYMENT_ACTIVATED_PREMIUM' } })).toBe(1);
  });

  it('concurrent browser callbacks and webhooks activate exactly once', async () => {
    const { device, userId } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    const evt = { event: 'payment.captured', payload: { payment: { entity: { id: p.id, order_id: o.orderId } } } };
    const calls = [
      ...Array.from({ length: 4 }, () => verify(device, o.orderId, p.id)),
      ...Array.from({ length: 3 }, (_, i) => webhookRequest(evt, { eventId: `evt_c_${i}` }))
    ];
    const results = await Promise.all(calls);
    expect(results.every(r => r.status === 200)).toBe(true);
    const sub = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    expect(sub.premiumExpiresAt!.getTime() - sub.premiumStartedAt!.getTime()).toBe(90 * DAY);
    expect(await prisma.auditLog.count({ where: { action: 'PAYMENT_ACTIVATED_PREMIUM' } })).toBe(1);
  });

  it('webhook: valid signature activates after re-verifying with Razorpay; duplicate delivery is idempotent', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    const evt = { event: 'payment.captured', payload: { payment: { entity: { id: p.id, order_id: o.orderId } } } };
    const first = await webhookRequest(evt, { eventId: 'evt_dup' });
    expect(first.body.status).toBe('processed');
    const second = await webhookRequest(evt, { eventId: 'evt_dup' });
    expect(second.body.status).toBe('duplicate');
    expect(await tier(device)).toBe('PREMIUM');
    expect(await prisma.webhookEvent.count({ where: { razorpayEventId: 'evt_dup' } })).toBe(1);
  });

  it('webhook: invalid signature is rejected and logged; unsigned bodies change nothing', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    const evt = { event: 'payment.captured', payload: { payment: { entity: { id: p.id, order_id: o.orderId } } } };
    const bad = await webhookRequest(evt, { secret: 'attacker-secret' });
    expect(bad.status).toBe(400);
    const spaced = await webhookRequest(evt, { body: JSON.stringify(evt) + ' ', secret: 'attacker-secret' });
    expect(spaced.status).toBe(400);
    expect(await tier(device)).toBe('TRIAL');
    expect(await prisma.webhookEvent.count()).toBe(0);
    expect(await prisma.securityEvent.count({ where: { eventType: 'WEBHOOK_SIGNATURE_INVALID' } })).toBe(1);
  });

  it('webhook: a correctly signed but FALSE claim does not grant premium (state comes from Razorpay)', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId, 'failed'); // Razorpay says the payment failed
    const lie = { event: 'payment.captured', payload: { payment: { entity: { id: p.id, order_id: o.orderId, status: 'captured', amount: 20000 } } } };
    const res = await webhookRequest(lie);
    expect(res.status).toBe(200);
    expect(await tier(device)).toBe('TRIAL');
    expect((await prisma.payment.findFirstOrThrow()).status).toBe('FAILED');
  });

  it('webhook: unknown orders are ignored; out-of-order failure after success cannot downgrade', async () => {
    const { device } = await student();
    const stranger = await webhookRequest({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_not_ours' } } } });
    expect(stranger.body.status).toBe('ignored');

    const o = await order(device);
    const good = gw.pay(o.orderId);
    await verify(device, o.orderId, good.id);
    const late = gw.pay(o.orderId, 'failed');
    const res = await webhookRequest({ event: 'payment.failed', payload: { payment: { entity: { id: late.id, order_id: o.orderId } } } });
    expect(res.status).toBe(200);
    expect((await prisma.payment.findFirstOrThrow()).status).toBe('PAID');
    expect(await tier(device)).toBe('PREMIUM');
  });

  it('webhook: a transient gateway failure returns 500 so Razorpay retries, and the retry succeeds', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    const evt = { event: 'payment.captured', payload: { payment: { entity: { id: p.id, order_id: o.orderId } } } };
    gw.failFetch = true;
    expect((await webhookRequest(evt, { eventId: 'evt_retry' })).status).toBe(500);
    gw.failFetch = false;
    expect((await webhookRequest(evt, { eventId: 'evt_retry' })).body.status).toBe('processed');
    expect(await tier(device)).toBe('PREMIUM');
  });

  it('failed payment grants nothing and the same order can still succeed afterwards', async () => {
    const { device } = await student();
    const o = await order(device);
    const bad = gw.pay(o.orderId, 'failed', { error_description: 'Card declined' });
    const r1 = await verify(device, o.orderId, bad.id);
    expect(r1.body.status).toBe('FAILED');
    expect(r1.body.payment.failureReason).toBe('Card declined');
    expect(await tier(device)).toBe('TRIAL');
    const retry = gw.pay(o.orderId);
    expect((await verify(device, o.orderId, retry.id)).body.status).toBe('PAID');
  });

  it('a payment still being confirmed blocks a second order (no double charge)', async () => {
    const { device } = await student();
    const o = await order(device);
    const inFlight = gw.pay(o.orderId, 'created'); // bank has not confirmed yet
    const res = await verify(device, o.orderId, inFlight.id);
    expect(res.body.status).toBe('PENDING');
    const again = await device.post('/api/billing/orders');
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: 'PAYMENT_PENDING', orderId: o.orderId });
    expect(gw.createCalls).toBe(1);
    // once the bank confirms, the same order completes
    gw.payments.get(inFlight.id)!.status = 'captured';
    expect((await device.post(`/api/billing/orders/${o.orderId}/reconcile`)).body.status).toBe('PAID');
  });

  it('cancelled checkout (no payment) stays unpaid and reconciles to CREATED', async () => {
    const { device } = await student();
    const o = await order(device);
    const res = await device.post(`/api/billing/orders/${o.orderId}/reconcile`);
    expect(res.body.status).toBe('CREATED');
    expect(await tier(device)).toBe('TRIAL');
  });

  it('paid then closed the browser: reconciliation (user, admin sweep) recovers the payment', async () => {
    const { device } = await student();
    const o = await order(device);
    gw.pay(o.orderId); // customer paid; our server never heard about it
    __testClock.advance(5 * 60_000);
    await relogin(device);
    const swept = await reconcilePendingPayments();
    expect(swept.paid).toBe(1);
    expect(await tier(device)).toBe('PREMIUM');
  });

  it('paid then closed the browser: the user-triggered reconcile endpoint recovers it too', async () => {
    const { device } = await student();
    const o = await order(device);
    gw.pay(o.orderId);
    const res = await device.post(`/api/billing/orders/${o.orderId}/reconcile`);
    expect(res.body.status).toBe('PAID');
    expect(res.body.entitlement.tier).toBe('PREMIUM');
  });

  it('authorized (not yet captured) payments are captured by the server', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId, 'authorized');
    const res = await verify(device, o.orderId, p.id);
    expect(res.body.status).toBe('PAID');
    expect(gw.payments.get(p.id)!.status).toBe('captured');
  });

  it('premium expires on its timestamp and premium features are revoked', async () => {
    const { device } = await student();
    const o = await order(device);
    await verify(device, o.orderId, gw.pay(o.orderId).id);
    __testClock.advance(89 * DAY);
    await relogin(device);
    expect(await tier(device)).toBe('PREMIUM');
    __testClock.advance(2 * DAY);
    await relogin(device);
    expect(await tier(device)).toBe('FREE');
    const mock = await device.post('/api/mock-tests', {});
    expect(mock.status).toBe(403);
    expect(mock.body.code).toBe('PREMIUM_REQUIRED');
  });

  it('renewal inside the renewal window extends the existing expiry; early renewal is refused', async () => {
    const { device, userId } = await student();
    const first = await order(device);
    await verify(device, first.orderId, gw.pay(first.orderId).id);
    const sub1 = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });

    __testClock.advance(5 * DAY); // 85 days left > 7-day window
    await relogin(device);
    const early = await device.post('/api/billing/orders');
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('ALREADY_PREMIUM');

    __testClock.advance(80 * DAY); // 5 days left
    await relogin(device);
    const second = await order(device);
    await verify(device, second.orderId, gw.pay(second.orderId).id);
    const sub2 = await prisma.userSubscription.findUniqueOrThrow({ where: { userId } });
    expect(sub2.premiumExpiresAt!.getTime()).toBe(sub1.premiumExpiresAt!.getTime() + 90 * DAY);
    expect(sub2.premiumStartedAt).toEqual(sub1.premiumStartedAt);
  });

  it('premium belongs to the paying account only', async () => {
    const { device } = await student();
    const other = (await student('other@example.com')).device;
    const o = await order(device);
    await verify(device, o.orderId, gw.pay(o.orderId).id);
    expect(await tier(device)).toBe('PREMIUM');
    __testClock.advance(8 * DAY);
    await relogin(other, 'other@example.com');
    expect(await tier(other)).toBe('FREE');
  });

  it('a refund withdraws the days it bought', async () => {
    const { device } = await student();
    const o = await order(device);
    const p = gw.pay(o.orderId);
    await verify(device, o.orderId, p.id);
    const res = await webhookRequest({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', payment_id: p.id } } } });
    expect(res.body.status).toBe('processed');
    expect((await prisma.payment.findFirstOrThrow()).status).toBe('REFUNDED');
    expect(await tier(device)).toBe('TRIAL');
  });

  it('a Razorpay payment id cannot be bound to two orders', async () => {
    const { device } = await student();
    const a = await order(device);
    const p = gw.pay(a.orderId);
    await verify(device, a.orderId, p.id);
    await prisma.payment.updateMany({ data: { createdAt: new Date(Date.now() - 3600_000) } });
    __testClock.advance(84 * DAY);
    await relogin(device);
    const b = await order(device);
    gw.payments.set(p.id, { ...p, order_id: b.orderId }); // hostile gateway data: same payment id re-used for order B
    const res = await verify(device, b.orderId, p.id);
    expect(res.body.status).toBe('MISMATCH');
    await expect(prisma.payment.count({ where: { razorpayPaymentId: p.id } })).resolves.toBe(1);
  });

  it('payments not configured: checkout is unavailable but the app keeps working', async () => {
    const { device } = await student();
    setGatewayForTests(null);
    const original = config.razorpay.configured;
    config.razorpay.configured = false;
    try {
      const res = await device.post('/api/billing/orders');
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('PAYMENTS_NOT_CONFIGURED');
      expect((await device.get('/api/billing/status')).body.paymentsEnabled).toBe(false);
    } finally {
      config.razorpay.configured = original;
    }
  });

  it('unauthenticated callers cannot create orders or verify payments', async () => {
    expect((await request(app).post('/api/billing/orders')).status).toBe(401);
    expect((await request(app).post('/api/billing/verify').send({})).status).toBe(401);
    expect((await request(app).get('/api/billing/status')).status).toBe(401);
  });
});
