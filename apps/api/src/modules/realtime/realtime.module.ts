import { Global, Injectable, Logger, Module } from '@nestjs/common';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';

const WS_ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

@WebSocketGateway({
  cors: { origin: WS_ALLOWED_ORIGINS, credentials: true },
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
      const envSecret = this.config.get<string>('JWT_ACCESS_SECRET')?.trim();
      if (!envSecret && process.env.NODE_ENV === 'production') {
        this.logger.error('JWT_ACCESS_SECRET must be set in production');
        client.disconnect();
        return;
      }
      const secret =
        envSecret || 'innov-maroc-dev-jwt-access-secret-key-change-in-production-2026';
      const payload = await this.jwt.verifyAsync<{ sub: string }>(rawToken, { secret });
      client.join(`user:${payload.sub}`);
      client.join('org:innov-maroc');
    } catch {
      this.logger.debug('Rejected unauthenticated WebSocket client');
      client.disconnect();
    }
  }

  broadcastEvent(event: string, data: Record<string, unknown>, userId?: string): void {
    if (!this.server) return;
    if (userId) {
      this.server.to(`user:${userId}`).emit(event, data);
    } else {
      this.server.to('org:innov-maroc').emit(event, data);
    }
  }
}

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
