import crypto from 'crypto';
import { canonicalizeEmail } from '../../src/utils/email';
import { __testClock, addDays } from '../../src/services/clock';
import { canonicalizeJwk, deviceKeyHash, issueChallenge, proofMessage, verifyChallenge, verifyDeviceProof, DeviceProofError } from '../../src/services/security/deviceCrypto';
import { verifyCheckoutSignature, verifyWebhookSignature } from '../../src/services/billing/signature';
import { computePremiumWindow } from '../../src/services/billing/paymentService';
import { computeEntitlement } from '../../src/services/access/entitlement';
import { maskIp, maskEmail } from '../../src/services/security/events';
import { parseDurationMs } from '../../src/services/security/deviceAuth';

const DAY = 86_400_000;

function keypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const j = publicKey.export({ format: 'jwk' }) as any;
  return { privateKey, jwk: { kty: 'EC', crv: 'P-256', x: j.x, y: j.y } };
}
const sign = (priv: crypto.KeyObject, msg: string) => crypto.sign('sha256', Buffer.from(msg), { key: priv, dsaEncoding: 'ieee-p1363' }).toString('base64url');

afterEach(() => __testClock.reset());

describe('email canonicalization (trial alias abuse)', () => {
  it('collapses Gmail dots, plus-tags and googlemail.com', () => {
    expect(canonicalizeEmail('A.B.C+promo@Gmail.com')).toBe('abc@gmail.com');
    expect(canonicalizeEmail('abc@googlemail.com')).toBe('abc@gmail.com');
  });
  it('does not apply Gmail rules to other providers', () => {
    expect(canonicalizeEmail('a.b+x@Example.com')).toBe('a.b+x@example.com');
  });
});

describe('device keys and proofs', () => {
  it('rejects private key material, wrong curve and malformed coordinates', () => {
    const { jwk } = keypair();
    expect(() => canonicalizeJwk({ ...jwk, d: 'secret' })).toThrow(DeviceProofError);
    expect(() => canonicalizeJwk({ ...jwk, crv: 'P-384' })).toThrow(DeviceProofError);
    expect(() => canonicalizeJwk({ ...jwk, x: 'short' })).toThrow(DeviceProofError);
    expect(() => canonicalizeJwk(null)).toThrow(DeviceProofError);
  });

  it('hash is stable and independent of extra JWK fields', () => {
    const { jwk } = keypair();
    expect(deviceKeyHash(canonicalizeJwk({ ...jwk, ext: true, key_ops: ['verify'] }))).toBe(deviceKeyHash(canonicalizeJwk(jwk)));
  });

  it('accepts a fresh, correctly signed challenge', () => {
    const { privateKey, jwk } = keypair();
    const { challenge } = issueChallenge();
    const v = verifyDeviceProof({ publicKey: jwk, challenge, signature: sign(privateKey, proofMessage(challenge, 'login', 'a@b.com')), name: 'My <b>Laptop</b>', type: 'LAPTOP' }, 'login', 'A@b.com');
    expect(v.hash).toHaveLength(64);
    expect(v.type).toBe('laptop');
    expect(v.name).not.toContain('<');
  });

  it('rejects a signature made for another purpose, another email or by another key', () => {
    const a = keypair();
    const b = keypair();
    const { challenge } = issueChallenge();
    const good = sign(a.privateKey, proofMessage(challenge, 'login', 'a@b.com'));
    expect(() => verifyDeviceProof({ publicKey: a.jwk, challenge, signature: good }, 'register', 'a@b.com')).toThrow(/signature/i);
    expect(() => verifyDeviceProof({ publicKey: a.jwk, challenge, signature: good }, 'login', 'other@b.com')).toThrow(/signature/i);
    expect(() => verifyDeviceProof({ publicKey: b.jwk, challenge, signature: good }, 'login', 'a@b.com')).toThrow(/signature/i);
    expect(() => verifyDeviceProof({ publicKey: a.jwk, challenge, signature: 'AAAA' }, 'login', 'a@b.com')).toThrow(/signature/i);
  });

  it('rejects tampered, malformed and expired challenges (server clock, not client clock)', () => {
    const { challenge } = issueChallenge();
    verifyChallenge(challenge);
    expect(() => verifyChallenge(challenge.slice(0, -2) + 'xx')).toThrow(DeviceProofError);
    expect(() => verifyChallenge('garbage')).toThrow(DeviceProofError);
    expect(() => verifyChallenge(undefined)).toThrow(DeviceProofError);
    __testClock.advance(2 * 60_000 + 1000);
    expect(() => verifyChallenge(challenge)).toThrow(/expired/i);
  });
});

describe('Razorpay signatures', () => {
  const secret = 'sek';
  const good = crypto.createHmac('sha256', secret).update('order_1|pay_1').digest('hex');
  it('verifies checkout signatures and rejects tampering', () => {
    expect(verifyCheckoutSignature('order_1', 'pay_1', good, secret)).toBe(true);
    expect(verifyCheckoutSignature('order_1', 'pay_2', good, secret)).toBe(false);
    expect(verifyCheckoutSignature('order_2', 'pay_1', good, secret)).toBe(false);
    expect(verifyCheckoutSignature('order_1', 'pay_1', good, 'other')).toBe(false);
    expect(verifyCheckoutSignature('order_1', 'pay_1', good.slice(2), secret)).toBe(false);
    expect(verifyCheckoutSignature('order_1', 'pay_1', 'zz'.repeat(32), secret)).toBe(false);
    expect(verifyCheckoutSignature('order_1', 'pay_1', undefined, secret)).toBe(false);
    expect(verifyCheckoutSignature('order_1', 'pay_1', good, '')).toBe(false);
  });
  it('verifies webhook signatures over the exact raw bytes', () => {
    const raw = Buffer.from('{"event":"payment.captured"}');
    const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    expect(verifyWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(Buffer.from('{"event":"payment.captured"} '), sig, secret)).toBe(false); // whitespace changes the MAC
    expect(verifyWebhookSignature(raw, sig, '')).toBe(false);
  });
});

describe('entitlement is computed from timestamps only', () => {
  const start = new Date('2026-01-01T00:00:00Z');
  const sub = (o: Partial<Parameters<typeof computeEntitlement>[0] & object> = {}) => ({
    trialStatus: 'ACTIVE', trialStartedAt: start, trialEndsAt: addDays(start, 7), trialDeniedReason: null, premiumStartedAt: null, premiumExpiresAt: null, ...o
  });

  it('trial lasts exactly seven 24h periods', () => {
    expect(computeEntitlement(sub(), { isAdmin: false }, new Date(start.getTime() + 7 * DAY - 1)).tier).toBe('TRIAL');
    expect(computeEntitlement(sub(), { isAdmin: false }, new Date(start.getTime() + 7 * DAY)).tier).toBe('FREE');
    expect(computeEntitlement(sub(), { isAdmin: false }, new Date(start.getTime() + 7 * DAY)).trial.status).toBe('EXPIRED');
  });
  it('never started / denied is FREE', () => {
    expect(computeEntitlement(null, { isAdmin: false }, start).trial.status).toBe('NOT_STARTED');
    expect(computeEntitlement(sub({ trialStartedAt: null, trialEndsAt: null, trialDeniedReason: 'DEVICE_ALREADY_USED_TRIAL' }), { isAdmin: false }, start).tier).toBe('FREE');
  });
  it('premium beats trial and expires on its timestamp', () => {
    const s = sub({ premiumExpiresAt: addDays(start, 30) });
    expect(computeEntitlement(s, { isAdmin: false }, addDays(start, 10)).tier).toBe('PREMIUM');
    expect(computeEntitlement(s, { isAdmin: false }, addDays(start, 30)).tier).toBe('FREE');
  });
  it('a stale stored trialStatus cannot grant access', () => {
    expect(computeEntitlement(sub({ trialStatus: 'ACTIVE' }), { isAdmin: false }, addDays(start, 8)).tier).toBe('FREE');
  });
  it('admin tier', () => expect(computeEntitlement(null, { isAdmin: true }, start).tier).toBe('ADMIN'));
});

describe('premium window', () => {
  const at = new Date('2026-03-01T00:00:00Z');
  it('starts now when not premium or already lapsed', () => {
    expect(computePremiumWindow(null, at, 30)).toMatchObject({ from: at, renewal: false, until: addDays(at, 30) });
    expect(computePremiumWindow(addDays(at, -1), at, 30).renewal).toBe(false);
  });
  it('renewal extends the current expiry instead of shortening access', () => {
    const w = computePremiumWindow(addDays(at, 5), at, 30);
    expect(w.renewal).toBe(true);
    expect(w.until).toEqual(addDays(at, 35));
  });
});

describe('misc helpers', () => {
  it('masks IPs and emails', () => {
    expect(maskIp('203.0.113.77')).toBe('203.0.113.0');
    expect(maskIp('::ffff:203.0.113.77')).toBe('203.0.113.0');
    expect(maskIp('2001:db8:abcd:1234::1')).toBe('2001:db8:abcd::');
    expect(maskIp(undefined)).toBeNull();
    expect(maskEmail('student@gmail.com')).toBe('st*****@gmail.com');
  });
  it('parses JWT durations', () => {
    expect(parseDurationMs('7d')).toBe(7 * DAY);
    expect(parseDurationMs('90m')).toBe(90 * 60_000);
    expect(parseDurationMs('3600')).toBe(3_600_000);
  });
});
