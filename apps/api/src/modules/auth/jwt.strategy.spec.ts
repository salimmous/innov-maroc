import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy production secret enforcement', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevJwtSecret = process.env.JWT_ACCESS_SECRET;

  beforeEach(() => {
    delete process.env.JWT_ACCESS_SECRET;
  });

  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevJwtSecret === undefined) {
      delete process.env.JWT_ACCESS_SECRET;
    } else {
      process.env.JWT_ACCESS_SECRET = prevJwtSecret;
    }
  });

  it('fails fast in production when JWT_ACCESS_SECRET is missing or uses a dev placeholder', () => {
    process.env.NODE_ENV = 'production';
    expect(() => new JwtStrategy(new ConfigService({}), {} as any)).toThrow(
      'JWT_ACCESS_SECRET',
    );
    expect(
      () =>
        new JwtStrategy(
          new ConfigService({
            JWT_ACCESS_SECRET:
              'innov-maroc-dev-jwt-access-secret-key-change-in-production-2026',
          }),
          {} as any,
        ),
    ).toThrow('JWT_ACCESS_SECRET');
    expect(
      () =>
        new JwtStrategy(
          new ConfigService({
            JWT_ACCESS_SECRET: 'replace-in-production-access-secret',
          }),
          {} as any,
        ),
    ).toThrow('JWT_ACCESS_SECRET');

    const ok = new JwtStrategy(
      new ConfigService({
        JWT_ACCESS_SECRET:
          'prod-strong-unique-access-secret-key-at-least-64-chars-long-2026',
      }),
      {} as any,
    );
    expect(ok).toBeDefined();
  });
});
