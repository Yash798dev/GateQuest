import crypto from 'crypto';
import request from 'supertest';
import prisma from '../../src/config/database';
import app from '../../src/app';
import { __testClock, now } from '../../src/services/clock';
import { invalidateFeatureCache } from '../../src/services/access/featureRegistry';
import { invalidateSettingsCache } from '../../src/services/access/settings';
import { GatewayOrder, GatewayPayment, PaymentGateway, setGatewayForTests } from '../../src/services/billing/gateway';

export const HAS_DB = Boolean(process.env.TEST_DATABASE_URL);
/** DB-backed suites are visibly SKIPPED (not silently passed) when TEST_DATABASE_URL is not set. */
export const describeDb: jest.Describe = (HAS_DB ? describe : describe.skip) as jest.Describe;

export { prisma, app, request };

export async function resetData(): Promise<void> {
  await prisma.$executeRawUnsafe(`TRUNCATE users, subscription_plans, feature_configurations, system_settings,
    webhook_events, audit_logs, security_events, notifications, trial_grants, videos, video_concepts, video_api_usage RESTART IDENTITY CASCADE`);
  await prisma.$executeRawUnsafe(`TRUNCATE exams, subjects RESTART IDENTITY CASCADE`);
  invalidateFeatureCache();
  invalidateSettingsCache();
  __testClock.reset();
  setGatewayForTests(null);
}

// --------------------------------------------------------------------------------------------
// A simulated browser/device: owns a real ECDSA P-256 key pair, like the WebCrypto key in IndexedDB.
// --------------------------------------------------------------------------------------------
export class TestDevice {
  private privateKey: crypto.KeyObject;
  readonly jwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string };
  token: string | null = null;

  constructor(public name = 'Test Laptop', public type = 'laptop', public platform = 'Windows 11', public browser = 'Chrome 140') {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = privateKey;
    const j = publicKey.export({ format: 'jwk' }) as any;
    this.jwk = { kty: 'EC', crv: 'P-256', x: j.x, y: j.y };
  }

  async proof(email: string, purpose: 'login' | 'register' | 'replace') {
    const ch = await request(app).get('/api/auth/device/challenge');
    const challenge: string = ch.body.challenge;
    const message = `gq-device-v1|${challenge}|${purpose}|${email.trim().toLowerCase()}`;
    const signature = crypto.sign('sha256', Buffer.from(message), { key: this.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return { publicKey: this.jwk, challenge, signature, name: this.name, type: this.type, platform: this.platform, browser: this.browser };
  }

  /** Bearer token + per-request device signature (what the browser api client does). */
  auth(method = 'GET', tokenOverride?: string) {
    const token = tokenOverride ?? this.token;
    const sid = token ? ((JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sid?: string }).sid ?? '') : '';
    const ts = now().getTime();
    const sig = crypto.sign('sha256', Buffer.from(`gq-req-v1|${sid}|${ts}|${method}`), { key: this.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return { Authorization: `Bearer ${token}`, 'X-Device-Proof': `${ts}.${sig}` };
  }

  async register(email: string, password = 'Password123!', extra: Record<string, unknown> = {}) {
    const res = await request(app).post('/api/auth/register').send({ email, password, fullName: 'Test Student', targetDepartment: 'CS', ...extra, device: await this.proof(email, 'register') });
    if (res.status === 201) this.token = res.body.token;
    return res;
  }

  async login(email: string, password = 'Password123!') {
    const res = await request(app).post('/api/auth/login').send({ email, password, device: await this.proof(email, 'login') });
    if (res.status === 200) this.token = res.body.token;
    return res;
  }

  async logout() {
    const res = await request(app).post('/api/auth/logout').set(this.auth('POST'));
    return res;
  }

  get(path: string) {
    return request(app).get(path).set(this.auth('GET'));
  }
  post(path: string, body: unknown = {}) {
    return request(app).post(path).set(this.auth('POST')).send(body as object);
  }
  put(path: string, body: unknown = {}) {
    return request(app).put(path).set(this.auth('PUT')).send(body as object);
  }
  patch(path: string, body: unknown = {}) {
    return request(app).patch(path).set(this.auth('PATCH')).send(body as object);
  }
}

export const DAY = 24 * 60 * 60 * 1000;

/** Registers a user on a fresh device and returns it logged in. */
export async function newStudent(email: string, deviceName = 'Laptop') {
  const device = new TestDevice(deviceName);
  const res = await device.register(email);
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return { device, userId: res.body.user.id as string, res };
}

export async function makeAdmin(email = 'admin@test.local') {
  const device = new TestDevice('Admin Laptop');
  const res = await device.register(email);
  if (res.status !== 201) throw new Error('admin register failed ' + JSON.stringify(res.body));
  return { device, userId: res.body.user.id as string };
}

/** One full question with an explanation and option explanations. */
export async function seedQuestion() {
  const exam = await prisma.exam.create({ data: { year: 2024, departmentCode: 'CS', departmentName: 'Computer Science' } });
  const paper = await prisma.paper.create({ data: { examId: exam.id, paperCode: 'CS1', paperName: 'CS Paper 1', totalMarks: 100, durationMinutes: 180 } });
  const session = await prisma.session.create({ data: { paperId: paper.id, sessionNumber: 1 } });
  const subject = await prisma.subject.create({ data: { subjectCode: 'ALGO', subjectName: 'Algorithms' } });
  const topic = await prisma.topic.create({ data: { subjectId: subject.id, topicCode: 'SORT', topicName: 'Sorting' } });
  const question = await prisma.question.create({
    data: {
      sessionId: session.id, subjectId: subject.id, topicId: topic.id, questionNumber: 1, section: 'CS', type: 'MCQ', marks: 1,
      questionText: 'Which sorting algorithm has O(n log n) worst case?', difficulty: 'Easy', schemaVersion: '1', originalJsonHash: 'h1',
      options: { create: [{ optionLabel: 'A', optionText: 'Merge sort' }, { optionLabel: 'B', optionText: 'Bubble sort' }] },
      answerKeys: { create: [{ answer: 'A', verificationStatus: 'verified' }] },
      explanation: { create: { explanationText: 'Merge sort always divides in half.' } },
      optionExplanations: { create: [{ optionLabel: 'B', explanationText: 'Bubble sort is O(n^2).' }] }
    }
  });
  return { question, session };
}

// --------------------------------------------------------------------------------------------
// In-memory Razorpay.
// --------------------------------------------------------------------------------------------
export const KEY_SECRET = 'unit_test_key_secret';
export const WEBHOOK_SECRET = 'unit_test_webhook_secret';

export class FakeGateway implements PaymentGateway {
  orders = new Map<string, GatewayOrder>();
  payments = new Map<string, GatewayPayment>();
  createCalls = 0;
  failFetch = false;
  private n = 0;

  async createOrder(i: { amountPaise: number; currency: string; receipt: string }) {
    this.createCalls++;
    const order = { id: `order_${++this.n}`, amount: i.amountPaise, currency: i.currency, status: 'created', receipt: i.receipt };
    this.orders.set(order.id, order);
    return order;
  }
  async fetchPayment(id: string) {
    if (this.failFetch) throw new Error('gateway down');
    const p = this.payments.get(id);
    if (!p) throw new Error('payment not found');
    return p;
  }
  async fetchOrderPayments(orderId: string) {
    if (this.failFetch) throw new Error('gateway down');
    return Array.from(this.payments.values()).filter(p => p.order_id === orderId);
  }
  async capturePayment(id: string) {
    const p = this.payments.get(id)!;
    p.status = 'captured';
    return p;
  }
  /** The customer pays at Razorpay (outside our server). */
  pay(orderId: string, status: GatewayPayment['status'] = 'captured', overrides: Partial<GatewayPayment> = {}) {
    const order = this.orders.get(orderId)!;
    const p: GatewayPayment = { id: `pay_${++this.n}`, order_id: orderId, amount: order.amount, currency: order.currency, status, method: 'upi', ...overrides };
    this.payments.set(p.id, p);
    return p;
  }
}

export const checkoutSignature = (orderId: string, paymentId: string, secret = KEY_SECRET) =>
  crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');

export function webhookRequest(event: Record<string, unknown>, opts: { secret?: string; eventId?: string; body?: string } = {}) {
  const raw = opts.body ?? JSON.stringify(event);
  const sig = crypto.createHmac('sha256', opts.secret ?? WEBHOOK_SECRET).update(raw).digest('hex');
  return request(app)
    .post('/api/billing/webhook/razorpay')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', sig)
    .set('X-Razorpay-Event-Id', opts.eventId ?? `evt_${Math.random().toString(36).slice(2)}`)
    .send(raw);
}
