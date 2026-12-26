import { webcrypto } from 'crypto';

type CryptoKey = webcrypto.CryptoKey;
type CryptoKeyPair = webcrypto.CryptoKeyPair;
import { issueChallenge, proofMessage, requestProofMessage, verifyDeviceProof, verifyRequestProof, canonicalizeJwk } from '../../src/services/security/deviceCrypto';
import { __testClock, now } from '../../src/services/clock';

/**
 * frontend/src/lib/deviceKey.ts uses the browser's WebCrypto: generateKey(ECDSA P-256, extractable=false),
 * exportKey('jwk') for the public key and subtle.sign(ECDSA, SHA-256). Node ships the same API, so this proves
 * the exact browser output (JWK shape, IEEE-P1363 signature, base64url) is accepted by the server.
 */
const subtle = webcrypto.subtle;
const b64url = (buf: ArrayBuffer) => Buffer.from(buf).toString('base64url');

afterEach(() => __testClock.reset());

describe('browser WebCrypto <-> server interoperability', () => {
  async function browserKey() {
    const pair = (await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = await subtle.exportKey('jwk', pair.publicKey);
    return { pair, jwk };
  }
  const sign = async (priv: CryptoKey, msg: string) => b64url(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, new TextEncoder().encode(msg)));

  it('the private key really is non-extractable', async () => {
    const { pair } = await browserKey();
    await expect(subtle.exportKey('jwk', pair.privateKey)).rejects.toThrow();
  });

  it('login/register/replace proofs made by WebCrypto verify on the server', async () => {
    const { pair, jwk } = await browserKey();
    for (const purpose of ['login', 'register', 'replace'] as const) {
      const { challenge } = issueChallenge();
      const signature = await sign(pair.privateKey, proofMessage(challenge, purpose, 'Student@Example.com'));
      const v = verifyDeviceProof({ publicKey: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, challenge, signature, name: 'Chrome on Windows', type: 'laptop' }, purpose, 'student@example.com');
      expect(v.hash).toMatch(/^[0-9a-f]{64}$/);
    }
    // the browser also sends extra JWK fields in some engines: they must not change the identity
    expect(canonicalizeJwk(jwk)).toEqual({ crv: 'P-256', kty: 'EC', x: jwk.x, y: jwk.y });
  });

  it('per-request proofs made with the server clock offset verify; stale / wrong-method / wrong-session ones do not', async () => {
    const { pair, jwk } = await browserKey();
    const sid = 'session-123';
    const serverNow = now().getTime();
    const header = async (ts: number, method: string, session = sid) => `${ts}.${await sign(pair.privateKey, requestProofMessage(session, ts, method))}`;

    expect(verifyRequestProof(await header(serverNow, 'GET'), jwk, sid, 'GET')).toBe(true);
    expect(verifyRequestProof(await header(serverNow - 4 * 60_000, 'GET'), jwk, sid, 'GET')).toBe(true); // inside skew
    expect(verifyRequestProof(await header(serverNow - 6 * 60_000, 'GET'), jwk, sid, 'GET')).toBe(false); // too old
    expect(verifyRequestProof(await header(serverNow, 'GET'), jwk, sid, 'POST')).toBe(false); // other method
    expect(verifyRequestProof(await header(serverNow, 'GET', 'other-session'), jwk, sid, 'GET')).toBe(false);
    expect(verifyRequestProof(undefined, jwk, sid, 'GET')).toBe(false);
    expect(verifyRequestProof('garbage', jwk, sid, 'GET')).toBe(false);
    expect(verifyRequestProof(`${serverNow}.AAAA`, jwk, sid, 'GET')).toBe(false);
  });

  it('a different browser key cannot satisfy another device\'s proof', async () => {
    const a = await browserKey();
    const b = await browserKey();
    const ts = now().getTime();
    const forged = `${ts}.${await sign(b.pair.privateKey, requestProofMessage('s', ts, 'GET'))}`;
    expect(verifyRequestProof(forged, a.jwk, 's', 'GET')).toBe(false);
  });
});
