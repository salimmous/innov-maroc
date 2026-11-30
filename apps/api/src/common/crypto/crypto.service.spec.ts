import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service';

describe('CryptoService (AES-256-GCM, HMAC, TOTP RFC 6238)', () => {
  let service: CryptoService;

  beforeEach(() => {
    const config = new ConfigService({
      ENCRYPTION_MASTER_KEY:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    service = new CryptoService(config);
  });

  it('encrypts and decrypts OAuth tokens losslessly and detects tampering', () => {
    const rawToken = 'ms-graph-refresh-token-secret-xyz-987';
    const encrypted = service.encrypt(rawToken);
    expect(encrypted).not.toContain(rawToken);
    expect(service.decrypt(encrypted)).toBe(rawToken);

    const parts = encrypted.split(':');
    const tampered = `${parts[0]}:${parts[1]}:ff${parts[2].slice(2)}`;
    expect(() => service.decrypt(tampered)).toThrow();
  });

  it('generates and verifies RFC 6238 6-digit TOTP codes accurately', () => {
    const secret = service.generateTotpSecret();
    const fixedNow = 1_730_000_000_000;
    const code = service.generateTotpCode(secret, fixedNow);
    expect(code).toMatch(/^\d{6}$/);
    expect(service.verifyTotpCode(secret, code, 1, fixedNow)).toBe(true);
    expect(service.verifyTotpCode(secret, '000000', 0, fixedNow)).toBe(code === '000000');

    const uri = service.buildOtpAuthUri('admin@innov-maroc.com', secret);
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain(secret);
  });

  it('computes HMAC-SHA256 signatures and timing-safe comparisons', () => {
    const sig1 = service.hmacSha256Hex('secret-key', '{"id":1}');
    const sig2 = service.hmacSha256Hex('secret-key', '{"id":1}');
    const sigOther = service.hmacSha256Hex('other-key', '{"id":1}');
    expect(service.safeCompare(sig1, sig2)).toBe(true);
    expect(service.safeCompare(sig1, sigOther)).toBe(false);
  });

  it('fails fast in production if ENCRYPTION_MASTER_KEY is missing or insecure', () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => new CryptoService(new ConfigService({}))).toThrow(
        'ENCRYPTION_MASTER_KEY',
      );
      expect(
        () =>
          new CryptoService(
            new ConfigService({
              ENCRYPTION_MASTER_KEY:
                '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            }),
          ),
      ).toThrow('ENCRYPTION_MASTER_KEY');
      const validProd = new CryptoService(
        new ConfigService({
          ENCRYPTION_MASTER_KEY:
            '9f8e7d6c5b4a3928172635445566778899aabbccddeeff001122334455667788',
        }),
      );
      expect(validProd.decrypt(validProd.encrypt('secret'))).toBe('secret');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
