import {
  ArgumentsHost,
  CallHandler,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap, map } from 'rxjs';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../decorators/auth.decorators';

export interface ApiEnvelope<T = unknown> {
  success: boolean;
  data: T;
  meta?: Record<string, unknown>;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

@Injectable()
export class EnvelopeAndAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(EnvelopeAndAuditInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const requestId = (req.headers['x-request-id'] as string) || randomUUID();
    res.setHeader('x-request-id', requestId);

    const method: string = req.method;
    const url: string = req.originalUrl || req.url;
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

    return next.handle().pipe(
      tap((result) => {
        if (isMutating && !url.includes('/auth/refresh') && !url.includes('/health')) {
          const user: AuthenticatedUser | undefined = req.user;
          const sanitizedBody = this.redactSecrets(req.body);
          const entityId =
            (result && typeof result === 'object' && 'id' in result && typeof result.id === 'string'
              ? result.id
              : req.params?.id) || null;
          const segments = url.replace(/^\/api\/v1\//, '').split(/[/?]/);
          const entityType = segments[0] || 'system';

          this.prisma.auditLog
            .create({
              data: {
                actorUserId: user?.id ?? null,
                actorEmail: user?.email ?? null,
                action: `${method} ${url.split('?')[0]}`,
                entityType,
                entityId,
                afterJson: (sanitizedBody ?? {}) as any,
                ipAddress: req.ip || null,
                userAgent: (req.headers['user-agent'] as string) || null,
                requestId,
              },
            })
            .catch((err: Error) => {
              this.logger.warn(`Audit write failed: ${err.message}`);
            });
        }
      }),
      map((payload) => {
        if (payload && typeof payload === 'object' && 'success' in payload && 'data' in payload) {
          return payload;
        }
        if (
          payload &&
          typeof payload === 'object' &&
          'items' in payload &&
          'meta' in payload &&
          Array.isArray((payload as { items: unknown[] }).items)
        ) {
          const paged = payload as { items: unknown[]; meta: Record<string, unknown> };
          return {
            success: true,
            data: paged.items,
            meta: { ...paged.meta, requestId },
          };
        }
        return {
          success: true,
          data: payload ?? null,
          meta: { requestId },
        };
      }),
    );
  }

  private redactSecrets(input: unknown, depth = 0): Record<string, unknown> {
    if (!input || typeof input !== 'object' || Array.isArray(input) || depth > 8) {
      return {};
    }
    const sensitive =
      /password|secret|token|key|authorization|totp|passcode|verificationcode|secretcode|accesscode|authcode|credential|cookie|apikey/i;
    const piiFields = /^(?:phone|whatsappphone|billingphone|billingaddress|address|cin|rib|nationalid)$/i;
    const emailFields = /^(?:email|billingemail|subjectemail|contactemail|recipientemail)$/i;
    const maskEmail = (val: unknown): unknown => {
      if (typeof val !== 'string' || !val.includes('@')) return '[REDACTED_PII]';
      const [local, domain] = val.split('@');
      return `${local.slice(0, 1)}***@${domain}`;
    };
    const redactEntry = (key: string, val: unknown, level: number): unknown => {
      if (sensitive.test(key)) return '[REDACTED]';
      if (piiFields.test(key)) return '[REDACTED_PII]';
      if (emailFields.test(key)) return maskEmail(val);
      return redactValue(val, level);
    };
    const redactValue = (val: unknown, level: number): unknown => {
      if (level > 8 || val === null || val === undefined) return val;
      if (Array.isArray(val)) return val.map((item) => redactValue(item, level + 1));
      if (typeof val === 'object') {
        const nested: Record<string, unknown> = {};
        for (const [nk, nv] of Object.entries(val as Record<string, unknown>)) {
          nested[nk] = redactEntry(nk, nv, level + 1);
        }
        return nested;
      }
      return val;
    };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = redactEntry(k, v, depth + 1);
    }
    return out;
  }
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let details: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const obj = body as Record<string, unknown>;
        if (Array.isArray(obj.message)) {
          message = obj.message.join('; ');
          details = obj.message;
        } else if (typeof obj.message === 'string') {
          message = obj.message;
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled error on ${request?.method} ${request?.url}: ${exception.message}`,
        exception.stack,
      );
    }

    response.status(status).json({
      success: false,
      data: null,
      error: {
        code: `HTTP_${status}`,
        message,
        ...(details ? { details } : {}),
      },
    });
  }
}
