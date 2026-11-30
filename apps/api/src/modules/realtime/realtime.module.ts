import { Global, Injectable, Logger, Module } from '@nestjs/common';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../../common/prisma/prisma.service';

@WebSocketGateway({
  cors: {
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin) return callback(null, true);
      const allowed = (process.env.CORS_ORIGINS || 'http://localhost:3000')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      callback(null, allowed.includes(origin));
    },
    credentials: true,
  },
  namespace: '/events',
})
@Injectable()
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server?: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const rawToken =
        (client.handshake.auth?.token as string) ||
        (client.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '') as string);
      if (!rawToken) {
        client.disconnect();
        return;
      }
      const devFallback = 'innov-maroc-dev-jwt-access-secret-key-change-in-production-2026';
      const envSecret = this.config.get<string>('JWT_ACCESS_SECRET')?.trim();
      if (process.env.NODE_ENV === 'production') {
        if (
          !envSecret ||
          envSecret === devFallback ||
          envSecret.includes('replace-') ||
          envSecret.length < 32
        ) {
          this.logger.error('JWT_ACCESS_SECRET must be securely configured in production');
          client.disconnect();
          return;
        }
      }
      const secret = envSecret || devFallback;
      const payload = await this.jwt.verifyAsync<{ sub: string; tv?: number; iat?: number }>(
        rawToken,
        { secret },
      );

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: {
          userRoles: {
            include: {
              role: { include: { rolePermissions: { include: { permission: true } } } },
            },
          },
        },
      });
      if (
        !user ||
        !user.isActive ||
        user.deletedAt ||
        (payload.tv !== undefined && payload.tv !== (user.tokenVersion ?? 0)) ||
        (user.passwordChangedAt &&
          typeof payload.iat === 'number' &&
          payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000)
      ) {
        client.disconnect();
        return;
      }

      client.join(`user:${user.id}`);
      for (const ur of user.userRoles) {
        client.join(`role:${ur.role.code}`);
        for (const rp of ur.role.rolePermissions) {
          client.join(`perm:${rp.permission.code}`);
        }
      }
    } catch {
      this.logger.debug('Rejected unauthenticated WebSocket client');
      client.disconnect();
    }
  }

  broadcastEvent(
    event: string,
    data: Record<string, unknown>,
    userId?: string,
    requiredPermissions?: string[],
  ): void {
    if (!this.server) return;
    if (userId) {
      this.server.to(`user:${userId}`).emit(event, data);
      return;
    }
    if (requiredPermissions && requiredPermissions.length > 0) {
      const rooms = [
        'role:SUPER_ADMIN',
        'role:COMPANY_OWNER',
        ...requiredPermissions.map((perm) => `perm:${perm}`),
      ];
      this.server.to(rooms).emit(event, data);
      return;
    }
    this.server.to(['role:SUPER_ADMIN', 'role:COMPANY_OWNER']).emit(event, data);
  }
}

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
