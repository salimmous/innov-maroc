import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { ChangePasswordDto, LoginDto } from './dto/auth.dto';

@Injectable()
export class AuthService {
  private readonly failedLogins = new Map<string, { count: number; lockedUntil: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly crypto: CryptoService,
  ) {}

  private assertNotLockedOut(email: string): void {
    const entry = this.failedLogins.get(email);
    if (!entry) return;
    if (entry.lockedUntil > Date.now()) {
      throw new UnauthorizedException('Account temporarily locked due to repeated failed attempts');
    }
    if (Date.now() - entry.lockedUntil > 15 * 60 * 1000 && entry.lockedUntil > 0) {
      this.failedLogins.delete(email);
    }
  }

  private recordFailedLogin(email: string): void {
    const prev = this.failedLogins.get(email);
    const nextCount = (prev?.count || 0) + 1;
    const lockedUntil = nextCount >= 5 ? Date.now() + 5 * 60 * 1000 : prev?.lockedUntil || 0;
    this.failedLogins.set(email, { count: nextCount, lockedUntil });
  }

  async login(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    const email = dto.email.trim().toLowerCase();
    this.assertNotLockedOut(email);

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive || user.deletedAt) {
      this.recordFailedLogin(email);
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      this.recordFailedLogin(email);
      throw new UnauthorizedException('Invalid credentials');
    }

    let matchedTotpStep: number | null = null;
    if (user.mfaEnabled && user.mfaSecretEncrypted) {
      if (!dto.totpCode) {
        return {
          mfaRequired: true,
          accessToken: null,
          refreshToken: null,
          user: null,
        };
      }
      const secret = this.crypto.decrypt(user.mfaSecretEncrypted);
      const totpCheck = this.crypto.verifyTotpCodeWithStep(secret, dto.totpCode);
      if (
        !totpCheck.valid ||
        totpCheck.step === null ||
        (user.mfaLastUsedStep !== null && totpCheck.step <= user.mfaLastUsedStep)
      ) {
        this.recordFailedLogin(email);
        throw new UnauthorizedException('Invalid or replayed MFA verification code');
      }
      matchedTotpStep = totpCheck.step;
    }

    this.failedLogins.delete(email);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        ...(matchedTotpStep !== null ? { mfaLastUsedStep: matchedTotpStep } : {}),
      },
    });

    const tokens = await this.issueSessionTokens(
      user.id,
      user.email,
      user.tokenVersion ?? 0,
      ipAddress,
      userAgent,
    );
    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      mfaRequired: false,
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        preferredLanguage: user.preferredLanguage,
        mfaEnabled: user.mfaEnabled,
        roles,
        permissions,
      },
    };
  }

  async refresh(rawRefreshToken: string, ipAddress?: string, userAgent?: string) {
    const tokenHash = this.crypto.sha256(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !existing ||
      existing.revokedAt ||
      existing.expiresAt.getTime() < Date.now() ||
      !existing.user.isActive ||
      existing.user.deletedAt
    ) {
      throw new UnauthorizedException('Refresh token expired or revoked');
    }

    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    return this.issueSessionTokens(
      existing.user.id,
      existing.user.email,
      existing.user.tokenVersion ?? 0,
      ipAddress,
      userAgent,
    );
  }

  async logout(rawRefreshToken?: string, userId?: string) {
    if (rawRefreshToken) {
      const tokenHash = this.crypto.sha256(rawRefreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } else if (userId) {
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (userId) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
    }
    return { loggedOut: true };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        employee: { include: { department: true, primaryRole: true } },
        userRoles: {
          include: {
            role: {
              include: { rolePermissions: { include: { permission: true } } },
            },
          },
        },
      },
    });

    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissions = Array.from(
      new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      preferredLanguage: user.preferredLanguage,
      mfaEnabled: user.mfaEnabled,
      lastLoginAt: user.lastLoginAt,
      employee: user.employee,
      roles,
      permissions,
    };
  }

  async setupMfa(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.mfaEnabled) {
      throw new BadRequestException(
        'MFA is already active. Disable MFA with a valid TOTP code before re-initializing setup.',
      );
    }
    const secret = this.crypto.generateTotpSecret();
    const encrypted = this.crypto.encrypt(secret);
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaSecretEncrypted: encrypted, mfaEnabled: false },
    });
    return {
      secret,
      otpauthUri: this.crypto.buildOtpAuthUri(user.email, secret),
    };
  }

  async enableMfa(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaSecretEncrypted) {
      throw new BadRequestException('Initialize MFA setup first');
    }
    const secret = this.crypto.decrypt(user.mfaSecretEncrypted);
    const check = this.crypto.verifyTotpCodeWithStep(secret, code);
    if (!check.valid || check.step === null) {
      throw new BadRequestException('Invalid verification code');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaEnabled: true, mfaLastUsedStep: null },
    });
    return { mfaEnabled: true };
  }

  async disableMfa(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaEnabled || !user.mfaSecretEncrypted) {
      return { mfaEnabled: false };
    }
    const secret = this.crypto.decrypt(user.mfaSecretEncrypted);
    const check = this.crypto.verifyTotpCodeWithStep(secret, code);
    if (!check.valid || check.step === null) {
      throw new BadRequestException('Invalid verification code');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        mfaLastUsedStep: null,
      },
    });
    return { mfaEnabled: false };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const matches = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!matches) {
      throw new BadRequestException('Current password is incorrect');
    }
    const passwordHash = await bcrypt.hash(dto.newPassword, 12);
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        passwordChangedAt: new Date(),
        tokenVersion: { increment: 1 },
      },
    });
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { updated: true };
  }

  private async issueSessionTokens(
    userId: string,
    email: string,
    tokenVersion: number,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const devFallback = 'innov-maroc-dev-jwt-access-secret-key-change-in-production-2026';
    const configuredSecret = this.config.get<string>('JWT_ACCESS_SECRET')?.trim();
    if (process.env.NODE_ENV === 'production') {
      if (
        !configuredSecret ||
        configuredSecret === devFallback ||
        configuredSecret.includes('replace-') ||
        configuredSecret.length < 32
      ) {
        throw new Error('JWT_ACCESS_SECRET must be configured with a strong secret in production');
      }
    }
    const accessSecret = configuredSecret || devFallback;
    const accessTtl = this.config.get<string>('JWT_ACCESS_TTL') || '15m';

    const accessToken = await this.jwt.signAsync(
      { sub: userId, email, tv: tokenVersion },
      { secret: accessSecret, expiresIn: accessTtl as any },
    );

    const rawRefreshToken = randomBytes(48).toString('hex');
    const tokenHash = this.crypto.sha256(rawRefreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresAt: expiresAt.toISOString(),
    };
  }
}
