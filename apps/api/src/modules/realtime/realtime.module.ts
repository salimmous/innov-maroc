import { Global, Injectable, Logger, Module } from '@nestjs/common';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: { origin: '*', credentials: true },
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
      const secret =
        this.config.get<string>('JWT_ACCESS_SECRET') ||
        'innov-maroc-dev-jwt-access-secret-key-change-in-production-2026';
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
