/**
 * Device identity for GateQuest.
 *
 * The browser creates an ECDSA P-256 key pair ONCE and stores it in IndexedDB. The private key is
 * generated with extractable=false, so neither this app, an XSS payload nor a DevTools user can read
 * or copy it - they can only ask the browser to sign. The server stores only the public key and checks
 * a signature at login and on every API request, which is what ties a session to one registered device.
 *
 * Honest limits: a browser cannot expose a hardware ID. Clearing site data, a new browser profile,
 * private browsing or a reinstall creates a NEW key, which the server treats as a new device.
 */

const DB_NAME = 'gq-device';
const STORE = 'keys';
const KEY_ID = 'device-key-v1';

export class DeviceUnsupportedError extends Error {
  constructor(message = 'This browser cannot create a secure device key. Please use an up-to-date browser over HTTPS.') {
    super(message);
    this.name = 'DeviceUnsupportedError';
  }
}

interface StoredKey {
  privateKey: CryptoKey;
  publicJwk: { kty: string; crv: string; x: string; y: string };
}

let cached: StoredKey | null = null;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new DeviceUnsupportedError());
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new DeviceUnsupportedError('Secure device storage is blocked in this browser (private mode?). Please use a normal window.'));
  });
}

function idbGet(db: IDBDatabase): Promise<StoredKey | undefined> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY_ID);
    req.onsuccess = () => resolve(req.result as StoredKey | undefined);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db: IDBDatabase, value: StoredKey): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, KEY_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getDeviceKey(): Promise<StoredKey> {
  if (cached) return cached;
  if (!window.crypto?.subtle) throw new DeviceUnsupportedError();
  const db = await openDb();
  let stored = await idbGet(db);
  if (!stored) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    stored = { privateKey: pair.privateKey, publicJwk: { kty: jwk.kty!, crv: jwk.crv!, x: jwk.x!, y: jwk.y! } };
    await idbPut(db, stored);
  }
  db.close();
  cached = stored;
  return stored;
}

const b64url = (buf: ArrayBuffer): string => {
  let s = '';
  new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function sign(message: string): Promise<string> {
  const { privateKey } = await getDeviceKey();
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(message));
  return b64url(sig); // WebCrypto returns IEEE-P1363 (r||s), which is what the server verifies
}

// ---------------- Human-readable device description (display only, never trusted) ----------------

export function describeThisDevice() {
  const ua = navigator.userAgent;
  const platform = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : /CrOS/i.test(ua) ? 'ChromeOS' : /Linux/i.test(ua) ? 'Linux' : 'Unknown OS';
  const browser = /Edg\//i.test(ua) ? 'Edge' : /OPR\/|Opera/i.test(ua) ? 'Opera' : /Firefox\//i.test(ua) ? 'Firefox' : /Chrome\//i.test(ua) ? 'Chrome' : /Safari\//i.test(ua) ? 'Safari' : 'Browser';
  const tablet = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const mobile = /Mobi|iPhone|iPod/i.test(ua);
  const type = tablet ? 'tablet' : mobile ? 'mobile' : /Windows|Mac|Linux|CrOS/i.test(platform) ? 'laptop' : 'other';
  return { name: `${browser} on ${platform}`, type, platform, browser };
}

// ---------------- Proofs ----------------

/** Signed proof for login / register / device-replacement. `fetchChallenge` is injected to avoid a circular import. */
export async function buildDeviceProof(email: string, purpose: 'login' | 'register' | 'replace', fetchChallenge: () => Promise<string>) {
  const { publicJwk } = await getDeviceKey();
  const challenge = await fetchChallenge();
  const signature = await sign(`gq-device-v1|${challenge}|${purpose}|${email.trim().toLowerCase()}`);
  return { publicKey: publicJwk, challenge, signature, ...describeThisDevice() };
}

/** Per-request proof: "<serverClockMs>.<signature>" over session id, timestamp and HTTP method. */
export async function signRequest(token: string, method: string, serverOffsetMs: number): Promise<string | null> {
  try {
    const sid = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sid as string | undefined;
    if (!sid) return null;
    const ts = Date.now() + serverOffsetMs;
    return `${ts}.${await sign(`gq-req-v1|${sid}|${ts}|${method.toUpperCase()}`)}`;
  } catch {
    return null;
  }
}
