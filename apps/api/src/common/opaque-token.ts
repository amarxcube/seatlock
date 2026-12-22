import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits for refresh and password-reset tokens. Only the hash is ever stored. */
export function newOpaqueToken(): { token: string; tokenHash: Uint8Array<ArrayBuffer> } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

/** A plain SHA-256 is enough: the token is random, so there is nothing to brute-force. */
export function hashToken(token: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(token).digest());
}
