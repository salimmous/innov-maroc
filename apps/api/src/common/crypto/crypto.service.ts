import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

@Injectable()
export class CryptoService {
  private readonly masterKey: Buffer;

  constructor(private readonly config: ConfigService) {
    const devFallback = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const rawKey = this.config.get<string>('ENCRYPTION_MASTER_KEY')?.trim();
    if (process.env.NODE_ENV === 'production') {
      if (
        !rawKey ||
        rawKey === devFallback ||
        rawKey === '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' ||
        rawKey.includes('replace-') ||
        rawKey.length < 32
      ) {
        throw new Error(
          'ENCRYPTION_MASTER_KEY must be configured with a secure 64-char hex secret in production',
        );
      }
    }
    const effectiveKey = rawKey || devFallback;
    this.masterKey =
      effectiveKey.length === 64 && /^[0-9a-fA-F]+$/.test(effectiveKey)
        ? Buffer.from(effectiveKey, 'hex')
        : createHash('sha256').update(effectiveKey).digest();
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.masterKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  decrypt(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted payload');
    }
    const [ivHex, tagHex, cipherHex] = parts;
    const decipher = createDecipheriv('aes-256-gcm', this.masterKey, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  hmacSha256Hex(secret: string, body: string | Buffer): string {
    return createHmac('sha256', secret).update(body).digest('hex');
  }

  safeCompare(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return timingSafeEqual(bufA, bufB);
  }

  generateTotpSecret(): string {
    const bytes = randomBytes(20);
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of bytes) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) {
      output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
  }

  private decodeBase32(base32: string): Buffer {
    const cleaned = base32.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];
    for (const char of cleaned) {
      const idx = BASE32_ALPHABET.indexOf(char);
      if (idx === -1) throw new Error('Invalid Base32 character');
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return Buffer.from(bytes);
  }

  generateTotpCode(secretBase32: string, timestampMs = Date.now()): string {
    const counter = Math.floor(timestampMs / 1000 / 30);
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter));
    const key = this.decodeBase32(secretBase32);
    const hmac = createHmac('sha1', key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);
    return String(binary % 1_000_000).padStart(6, '0');
  }

  verifyTotpCodeWithStep(
    secretBase32: string,
    code: string,
    windowSteps = 1,
    nowMs = Date.now(),
  ): { valid: boolean; step: number | null } {
    const normalized = code.trim();
    if (!/^\d{6}$/.test(normalized)) return { valid: false, step: null };
    const baseStep = Math.floor(nowMs / 1000 / 30);
    for (let offset = -windowSteps; offset <= windowSteps; offset++) {
      const stepTimeMs = (baseStep + offset) * 30_000;
      const candidate = this.generateTotpCode(secretBase32, stepTimeMs);
      if (this.safeCompare(candidate, normalized)) {
        return { valid: true, step: baseStep + offset };
      }
    }
    return { valid: false, step: null };
  }

  verifyTotpCode(secretBase32: string, code: string, windowSteps = 1, nowMs = Date.now()): boolean {
    return this.verifyTotpCodeWithStep(secretBase32, code, windowSteps, nowMs).valid;
  }

  buildOtpAuthUri(email: string, secretBase32: string, issuer = 'INNOV MAROC OS'): string {
    const label = encodeURIComponent(`${issuer}:${email}`);
    const encodedIssuer = encodeURIComponent(issuer);
    return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;
  }
}
