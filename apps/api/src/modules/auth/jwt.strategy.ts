import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthenticatedUser } from '../../common/decorators/auth.decorators';

interface JwtPayload {
  sub: string;
  email: string;
  tv?: number;
  iat?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const devFallback = 'innov-maroc-dev-jwt-access-secret-key-change-in-production-2026';
    const configuredSecret = config.get<string>('JWT_ACCESS_SECRET')?.trim();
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
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configuredSecret || devFallback,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive || user.deletedAt) {
      throw new UnauthorizedException('Account is inactive or revoked');
    }

    const tokenVersion = (user as { tokenVersion?: number }).tokenVersion ?? 0;
    if (payload.tv !== undefined && payload.tv !== tokenVersion) {
      throw new UnauthorizedException('Session has been revoked');
    }
    const passwordChangedAt = (user as { passwordChangedAt?: Date | null }).passwordChangedAt;
    if (
      passwordChangedAt &&
      typeof payload.iat === 'number' &&
      payload.iat * 1000 < passwordChangedAt.getTime() - 1000
    ) {
      throw new UnauthorizedException('Session invalidated by password change');
    }

    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissionSet = new Set<string>();
    for (const ur of user.userRoles) {
      for (const rp of ur.role.rolePermissions) {
        permissionSet.add(rp.permission.code);
      }
    }

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      roles,
      permissions: Array.from(permissionSet),
    };
  }
}
