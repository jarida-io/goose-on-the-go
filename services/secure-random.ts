import { bytesToHex } from '@noble/hashes/utils.js';
import { getRandomBytes } from 'expo-crypto';

/**
 * Cryptographic random bytes from the platform (SecRandomCopyBytes on iOS,
 * SecureRandom on Android). `Math.random` is not a substitute where an
 * observer must not be able to predict the result.
 */
export function randomBytes(count: number): Uint8Array {
  return getRandomBytes(count);
}

/** A version 4 UUID from the same bytes, for an id nobody else may guess or repeat. */
export function randomUuid(): string {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
