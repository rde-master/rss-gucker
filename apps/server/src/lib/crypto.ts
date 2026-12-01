import { createHash, randomBytes } from 'node:crypto';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Zufälliges, URL-taugliches Token mit 256 Bit. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}
