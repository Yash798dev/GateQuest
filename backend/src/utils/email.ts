import crypto from 'crypto';

/**
 * Collapses addresses that reach the same mailbox so an alias cannot be used to claim a second trial.
 * Gmail ignores dots in the local part and everything after "+"; googlemail.com is the same service.
 * Other providers are only lower-cased (their alias rules are not universal).
 */
export function canonicalizeEmail(email: string): string {
  const lower = String(email).trim().toLowerCase();
  const at = lower.lastIndexOf('@');
  if (at < 1) return lower;
  let local = lower.slice(0, at);
  let domain = lower.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.split('+')[0].replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

export const sha256Hex = (value: string): string => crypto.createHash('sha256').update(value).digest('hex');

export const canonicalEmailHash = (email: string): string => sha256Hex(canonicalizeEmail(email));
