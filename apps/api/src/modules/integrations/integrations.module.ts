import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Injectable,
  Logger,
  Module,
  Optional,
  Param,
  Post,
  Query,
  RawBodyRequest,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AutomationTriggerType,
  IntegrationConnectionState,
  MessageDirection,
  WhatsappDeliveryStatus,
} from '@prisma/client';
import { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { CrmModule, CrmService } from '../crm/crm.module';
import { AutomationsModule, AutomationsService } from '../automations/automations.module';
import { CommunicationsModule, CommunicationsService } from '../communications/communications.module';
import { LifecycleModule, AcquisitionService } from '../lifecycle/lifecycle.module';
import { OutboxService } from '../jobs/jobs.module';
import {
  ConfigureAdapterDto,
  EnqueueOutboxDto,
  FacebookLeadWebhookDto,
  SignedInboundWebhookDto,
  WebsiteWebhookDto,
} from './dto/integrations.dto';

export interface IntegrationAdapter {
  readonly adapterKey: string;
  checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }>;
}

@Injectable()
export class MicrosoftGraphAdapter implements IntegrationAdapter {
  readonly adapterKey = 'MICROSOFT_GRAPH';

  constructor(private readonly config: ConfigService) {}

  getOAuthUrl(state: string): string {
    const clientId = this.config.get<string>('MS_GRAPH_CLIENT_ID');
    const redirectUri = this.config.get<string>('MS_GRAPH_REDIRECT_URI');
    const tenant = this.config.get<string>('MS_GRAPH_TENANT_ID') || 'common';
    if (!clientId || !redirectUri) {
      throw new BadRequestException(
        'MS_GRAPH_CLIENT_ID and MS_GRAPH_REDIRECT_URI must be configured to initiate OAuth 2.0',
      );
    }
    const scopes = encodeURIComponent('offline_access User.Read Mail.ReadWrite Mail.Send');
    return `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?client_id=${encodeURIComponent(clientId)}&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}&response_mode=query&scope=${scopes}&state=${encodeURIComponent(state)}`;
  }

  async exchangeAuthorizationCode(code: string): Promise<{
    accessToken: string;
    refreshToken: string | null;
    expiresAt: Date;
    tenantId: string;
  }> {
    const clientId = this.config.get<string>('MS_GRAPH_CLIENT_ID');
    const clientSecret = this.config.get<string>('MS_GRAPH_CLIENT_SECRET');
    const redirectUri = this.config.get<string>('MS_GRAPH_REDIRECT_URI');
    const tenant = this.config.get<string>('MS_GRAPH_TENANT_ID') || 'common';
    if (!clientId || !clientSecret || !redirectUri) {
      throw new BadRequestException('Microsoft Graph OAuth 2.0 credentials are incomplete');
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      scope: 'offline_access User.Read Mail.ReadWrite Mail.Send',
    });

    const resp = await fetch(
      `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      },
    );
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.access_token) {
      throw new BadRequestException(
        `Microsoft Graph OAuth exchange failed: ${data?.error_description || data?.error || resp.status}`,
      );
    }

    const expiresInSec = Number(data.expires_in || 3600);
    return {
      accessToken: String(data.access_token),
      refreshToken: data.refresh_token ? String(data.refresh_token) : null,
      expiresAt: new Date(Date.now() + expiresInSec * 1000),
      tenantId: tenant,
    };
  }

  async refreshOAuthToken(refreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string | null;
    expiresAt: Date;
  }> {
    const clientId = this.config.get<string>('MS_GRAPH_CLIENT_ID');
    const clientSecret = this.config.get<string>('MS_GRAPH_CLIENT_SECRET');
    const tenant = this.config.get<string>('MS_GRAPH_TENANT_ID') || 'common';
    if (!clientId || !clientSecret) {
      throw new BadRequestException('MS_GRAPH_CLIENT_ID and MS_GRAPH_CLIENT_SECRET required');
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      scope: 'offline_access User.Read Mail.ReadWrite Mail.Send',
    });

    const resp = await fetch(
      `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      },
    );
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.access_token) {
      throw new UnauthorizedException(
        `Microsoft Graph token refresh failed: ${data?.error_description || data?.error || resp.status}`,
      );
    }

    const expiresInSec = Number(data.expires_in || 3600);
    return {
      accessToken: String(data.access_token),
      refreshToken: data.refresh_token ? String(data.refresh_token) : null,
      expiresAt: new Date(Date.now() + expiresInSec * 1000),
    };
  }

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const clientId = this.config.get<string>('MS_GRAPH_CLIENT_ID');
    const clientSecret = this.config.get<string>('MS_GRAPH_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      return {
        state: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        details: 'Missing MS_GRAPH_CLIENT_ID or MS_GRAPH_CLIENT_SECRET environment variables',
      };
    }
    return {
      state: IntegrationConnectionState.AUTHENTICATION_REQUIRED,
      details: 'OAuth 2.0 application configured; connect a Microsoft 365 mailbox to activate delta sync',
    };
  }
}

@Injectable()
export class WhatsAppCloudAdapter implements IntegrationAdapter {
  readonly adapterKey = 'WHATSAPP_CLOUD';

  constructor(private readonly config: ConfigService) {}

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const token = this.config.get<string>('WHATSAPP_ACCESS_TOKEN');
    const phoneId = this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID');
    if (!token || !phoneId) {
      return {
        state: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        details: 'Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID for Cloud API',
      };
    }
    try {
      const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) {
        return {
          state: IntegrationConnectionState.AUTHENTICATION_REQUIRED,
          details: `WhatsApp Cloud API returned HTTP ${resp.status}`,
        };
      }
      return {
        state: IntegrationConnectionState.CONNECTED,
        details: 'Verified live WhatsApp Cloud API phone number endpoint',
      };
    } catch (err) {
      return {
        state: IntegrationConnectionState.SYNCHRONIZATION_ERROR,
        details: (err as Error).message,
      };
    }
  }
}

@Injectable()
export class FacebookLeadAdsAdapter implements IntegrationAdapter {
  readonly adapterKey = 'FACEBOOK_LEAD_ADS';

  constructor(private readonly config: ConfigService) {}

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const appId = this.config.get<string>('META_APP_ID');
    const pageToken = this.config.get<string>('META_PAGE_ACCESS_TOKEN');
    if (!appId || !pageToken) {
      return {
        state: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        details: 'Missing META_APP_ID or META_PAGE_ACCESS_TOKEN',
      };
    }
    return {
      state: IntegrationConnectionState.CONNECTED,
      details: 'Meta Lead Ads credentials configured',
    };
  }
}

@Injectable()
export class WebsiteWebhookAdapter implements IntegrationAdapter {
  readonly adapterKey = 'WEBSITE_WEBHOOK';

  constructor(private readonly config: ConfigService) {}

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const secret = this.config.get<string>('WEBSITE_WEBHOOK_SECRET');
    if (!secret) {
      return {
        state: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        details: 'Missing WEBSITE_WEBHOOK_SECRET for HMAC verification',
      };
    }
    return {
      state: IntegrationConnectionState.CONNECTED,
      details: 'Inbound webhook endpoint active with HMAC-SHA256 verification',
    };
  }
}

@Injectable()
export class EmailDeliveryAdapter implements IntegrationAdapter {
  readonly adapterKey = 'EMAIL_DELIVERY';

  constructor(private readonly config: ConfigService) {}

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const host = this.config.get<string>('SMTP_HOST');
    const user = this.config.get<string>('SMTP_USER');
    const pass = this.config.get<string>('SMTP_PASS');
    if (!host || !user || !pass) {
      return {
        state: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        details: 'Missing SMTP_HOST, SMTP_USER, or SMTP_PASS',
      };
    }
    try {
      const transporter = nodemailer.createTransport({
        host,
        port: Number(this.config.get<string>('SMTP_PORT') || 587),
        secure: this.config.get<string>('SMTP_SECURE') === 'true',
        auth: { user, pass },
      });
      await transporter.verify();
      return {
        state: IntegrationConnectionState.CONNECTED,
        details: `Verified SMTP connection to ${host}`,
      };
    } catch (err) {
      return {
        state: IntegrationConnectionState.SYNCHRONIZATION_ERROR,
        details: (err as Error).message,
      };
    }
  }
}

@Injectable()
export class PaymentProviderAdapter implements IntegrationAdapter {
  readonly adapterKey = 'PAYMENT_PROVIDER';

  constructor(private readonly config: ConfigService) {}

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const apiKey = this.config.get<string>('PAYMENT_PROVIDER_API_KEY');
    const webhookSecret = this.config.get<string>('PAYMENT_PROVIDER_WEBHOOK_SECRET');
    if (!apiKey || !webhookSecret) {
      return {
        state: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        details: 'Missing PAYMENT_PROVIDER_API_KEY or PAYMENT_PROVIDER_WEBHOOK_SECRET',
      };
    }
    return {
      state: IntegrationConnectionState.CONNECTED,
      details: 'Payment gateway credentials configured',
    };
  }
}

@Injectable()
export class NativeAutomationAdapter implements IntegrationAdapter {
  readonly adapterKey = 'NATIVE_AUTOMATION';

  constructor(private readonly config: ConfigService) {}

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const externalUrl = this.config.get<string>('OUTBOUND_WEBHOOK_BASE_URL')?.trim();
    return {
      state: IntegrationConnectionState.CONNECTED,
      details: externalUrl
        ? `Native workflow engine + transactional outbox active (external signed webhook -> ${externalUrl})`
        : 'Native workflow engine + transactional outbox active (in-process event bus & durable retries)',
    };
  }
}

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  private readonly adapters: Map<string, IntegrationAdapter>;
  private readonly ephemeralStateSecret = randomBytes(32).toString('hex');
  private readonly consumedOAuthNonces = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly config: ConfigService,
    private readonly crm: CrmService,
    private readonly automations: AutomationsService,
    public readonly outbox: OutboxService,
    public readonly msGraph: MicrosoftGraphAdapter,
    whatsapp: WhatsAppCloudAdapter,
    facebook: FacebookLeadAdsAdapter,
    website: WebsiteWebhookAdapter,
    email: EmailDeliveryAdapter,
    payment: PaymentProviderAdapter,
    nativeAutomation: NativeAutomationAdapter,
    @Optional() private readonly communications?: CommunicationsService,
  ) {
    this.adapters = new Map<string, IntegrationAdapter>([
      [msGraph.adapterKey, msGraph],
      [whatsapp.adapterKey, whatsapp],
      [facebook.adapterKey, facebook],
      [website.adapterKey, website],
      [email.adapterKey, email],
      [payment.adapterKey, payment],
      [nativeAutomation.adapterKey, nativeAutomation],
    ]);
  }

  private getOAuthStateSecret(): string {
    const secret =
      this.config.get<string>('MS_GRAPH_OAUTH_STATE_SECRET')?.trim() ||
      this.config.get<string>('JWT_ACCESS_SECRET')?.trim();
    if (!secret) {
      if (process.env.NODE_ENV === 'production') {
        throw new UnauthorizedException('JWT_ACCESS_SECRET or MS_GRAPH_OAUTH_STATE_SECRET required');
      }
      return this.ephemeralStateSecret;
    }
    return secret;
  }

  verifyChallengeToken(token: string | undefined, expected: string | undefined): boolean {
    if (!token || !expected) return false;
    return this.crypto.safeCompare(token, expected);
  }

  sha256Payload(raw: string): string {
    return this.crypto.sha256(raw);
  }

  async ensureNativeAccountExists() {
    await this.prisma.integrationAccount.upsert({
      where: { adapterKey: 'NATIVE_AUTOMATION' },
      update: {
        displayName: 'Native Workflow & Automation Engine',
        connectionState: IntegrationConnectionState.CONNECTED,
      },
      create: {
        adapterKey: 'NATIVE_AUTOMATION',
        displayName: 'Native Workflow & Automation Engine',
        connectionState: IntegrationConnectionState.CONNECTED,
      },
    });
    await this.prisma.integrationAccount.deleteMany({
      where: { adapterKey: 'N8N_AUTOMATION', events: { none: {} } },
    });
  }

  async listIntegrationsWithLiveCheck() {
    await this.ensureNativeAccountExists();
    const accounts = await this.prisma.integrationAccount.findMany({
      where: { adapterKey: { not: 'N8N_AUTOMATION' } },
      include: {
        _count: { select: { events: true } },
      },
      orderBy: { displayName: 'asc' },
    });

    const updated = [];
    for (const acc of accounts) {
      const adapter = this.adapters.get(acc.adapterKey);
      if (adapter && !acc.encryptedCredentialsText) {
        const probe = await adapter.checkStatus();
        const saved = await this.prisma.integrationAccount.update({
          where: { id: acc.id },
          data: {
            connectionState: probe.state,
            lastCheckedAt: new Date(),
            lastErrorMessage:
              probe.state === IntegrationConnectionState.CONNECTED ? null : probe.details,
          },
          include: { _count: { select: { events: true } } },
        });
        updated.push({
          ...saved,
          encryptedCredentialsText: undefined,
          webhookSecretHash: undefined,
          hasStoredCredentials: Boolean(saved.encryptedCredentialsText),
          statusDetails: probe.details,
        });
      } else {
        updated.push({
          ...acc,
          encryptedCredentialsText: undefined,
          webhookSecretHash: undefined,
          hasStoredCredentials: Boolean(acc.encryptedCredentialsText),
          statusDetails: acc.lastErrorMessage || 'Configured in encrypted vault',
        });
      }
    }

    return updated;
  }

  async configureAdapterCredentials(
    adapterKey: string,
    body: {
      publicConfig?: Record<string, unknown>;
      credentials?: Record<string, string>;
      webhookSecret?: string;
      disconnect?: boolean;
    },
    actorUserId?: string,
  ) {
    const account = await this.prisma.integrationAccount.findUnique({ where: { adapterKey } });
    if (!account) throw new BadRequestException(`Unknown adapter: ${adapterKey}`);

    const safeSelect = {
      id: true,
      adapterKey: true,
      displayName: true,
      connectionState: true,
      configPublicJson: true,
      lastCheckedAt: true,
      lastErrorMessage: true,
      updatedAt: true,
    };

    if (body.disconnect) {
      const disconnected = await this.prisma.integrationAccount.update({
        where: { adapterKey },
        data: {
          connectionState: IntegrationConnectionState.DISCONNECTED,
          encryptedCredentialsText: null,
          lastCheckedAt: new Date(),
        },
        select: safeSelect,
      });
      await this.prisma.auditLog
        .create({
          data: {
            actorUserId: actorUserId || null,
            action: 'INTEGRATION_ADAPTER_DISCONNECTED',
            entityType: 'IntegrationAccount',
            entityId: disconnected.id,
            afterJson: { adapterKey } as any,
          },
        })
        .catch(() => null);
      return { ...disconnected, hasStoredCredentials: false };
    }

    const encrypted = body.credentials
      ? this.crypto.encrypt(JSON.stringify(body.credentials))
      : account.encryptedCredentialsText;
    const webhookHash = body.webhookSecret
      ? this.crypto.sha256(body.webhookSecret)
      : account.webhookSecretHash;

    const hasCredentials = Boolean(encrypted);
    const saved = await this.prisma.integrationAccount.update({
      where: { adapterKey },
      data: {
        configPublicJson: (body.publicConfig ?? account.configPublicJson) as any,
        encryptedCredentialsText: encrypted,
        webhookSecretHash: webhookHash,
        connectionState: hasCredentials
          ? IntegrationConnectionState.AUTHENTICATION_REQUIRED
          : IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        lastCheckedAt: new Date(),
      },
      select: safeSelect,
    });
    await this.prisma.auditLog
      .create({
        data: {
          actorUserId: actorUserId || null,
          action: 'INTEGRATION_ADAPTER_CONFIGURED',
          entityType: 'IntegrationAccount',
          entityId: saved.id,
          afterJson: { adapterKey, hasStoredCredentials: hasCredentials } as any,
        },
      })
      .catch(() => null);
    return { ...saved, hasStoredCredentials: hasCredentials };
  }

  async recordIdempotentEvent(opts: {
    adapterKey: string;
    externalEventId: string;
    eventType: string;
    payload: Record<string, unknown>;
  }) {
    const account = await this.prisma.integrationAccount.findUniqueOrThrow({
      where: { adapterKey: opts.adapterKey },
    });

    const existing = await this.prisma.integrationEvent.findUnique({
      where: {
        adapterKey_externalEventId: {
          adapterKey: opts.adapterKey,
          externalEventId: opts.externalEventId,
        },
      },
    });

    if (existing) {
      return { duplicate: true, event: existing };
    }

    try {
      const event = await this.prisma.integrationEvent.create({
        data: {
          integrationAccountId: account.id,
          adapterKey: opts.adapterKey,
          externalEventId: opts.externalEventId,
          direction: MessageDirection.INBOUND,
          eventType: opts.eventType,
          payloadJson: opts.payload as any,
          status: 'RECEIVED',
        },
      });
      return { duplicate: false, event };
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        const raced = await this.prisma.integrationEvent.findUnique({
          where: {
            adapterKey_externalEventId: {
              adapterKey: opts.adapterKey,
              externalEventId: opts.externalEventId,
            },
          },
        });
        if (raced) return { duplicate: true, event: raced };
      }
      throw err;
    }
  }

  async handleWebsiteFormWebhook(
    signatureHeader: string | undefined,
    payload: {
      submissionId: string;
      formType?: string;
      fullName: string;
      email?: string;
      phone?: string;
      companyName?: string;
      city?: string;
      programmeCode?: string;
      categorySlug?: string;
      participantCount?: number;
      csfInterest?: boolean;
      message?: string;
    },
    rawBody?: string,
  ) {
    const secret = this.config.get<string>('WEBSITE_WEBHOOK_SECRET');
    if (!secret) {
      throw new BadRequestException('WEBSITE_WEBHOOK_SECRET is not configured');
    }

    const signedData = rawBody && rawBody.length > 0 ? rawBody : JSON.stringify(payload);
    const expectedSig = this.crypto.hmacSha256Hex(secret, signedData);
    if (!signatureHeader || !this.crypto.safeCompare(signatureHeader, expectedSig)) {
      throw new UnauthorizedException('Invalid website webhook HMAC signature');
    }

    const { duplicate, event } = await this.recordIdempotentEvent({
      adapterKey: 'WEBSITE_WEBHOOK',
      externalEventId: payload.submissionId,
      eventType: payload.formType || 'CONTACT_OR_DEVIS_FORM',
      payload: payload as unknown as Record<string, unknown>,
    });

    if (duplicate) {
      return { deduplicated: true, eventId: event.id };
    }

    let interestedCategoryId: string | undefined;
    let interestedProgrammeId: string | undefined;

    if (payload.programmeCode) {
      const prog = await this.prisma.trainingProgramme.findFirst({
        where: { reference: payload.programmeCode.toUpperCase(), deletedAt: null },
      });
      if (prog) {
        interestedProgrammeId = prog.id;
        interestedCategoryId = prog.categoryId;
      }
    } else if (payload.categorySlug) {
      const cat = await this.prisma.trainingCategory.findUnique({
        where: { slug: payload.categorySlug },
      });
      if (cat) interestedCategoryId = cat.id;
    }

    const existingDupes = await this.crm.detectDuplicates(payload.email, payload.phone);
    const { lead } = await this.crm.createLead({
      fullName: payload.fullName,
      email: payload.email,
      phone: payload.phone,
      companyName: payload.companyName,
      city: payload.city,
      sourceCode: 'WEBSITE',
      interestedCategoryId,
      interestedProgrammeId,
      participantCount: payload.participantCount,
      csfInterest: payload.csfInterest,
      summaryNotes: payload.message || '',
      externalSubmissionId: payload.submissionId,
    });

    const leadEventPayload = {
      leadId: lead.id,
      reference: lead.reference,
      fullName: lead.fullName,
      email: lead.email,
      phone: lead.phone,
      companyName: lead.companyName,
      participantCount: lead.participantCount,
      summaryNotes: lead.summaryNotes,
      source: 'WEBSITE',
      isDuplicate: existingDupes.length > 0,
      eventKey: payload.submissionId,
      correlationId: payload.submissionId,
    };

    await this.automations.triggerEvent(
      AutomationTriggerType.NEW_WEBSITE_LEAD,
      payload.submissionId,
      leadEventPayload,
      { trustedSystem: true, correlationId: payload.submissionId },
    );

    await this.prisma.integrationEvent.update({
      where: { id: event.id },
      data: { status: 'PROCESSED', processedAt: new Date() },
    });

    await this.outbox.enqueue({
      aggregateType: 'Lead',
      aggregateId: lead.id,
      eventType: 'LEAD_CREATED',
      idempotencyKey: `lead-created:${payload.submissionId}`,
      destination: 'NATIVE_AUTOMATION',
      payload: leadEventPayload,
    });

    return { deduplicated: false, leadId: lead.id, reference: lead.reference };
  }

  verifyWhatsappSignature(signatureHeader: string | undefined, rawBody: string): void {
    const appSecret =
      this.config.get<string>('WHATSAPP_APP_SECRET')?.trim() ||
      this.config.get<string>('META_APP_SECRET')?.trim();
    if (!appSecret) {
      throw new UnauthorizedException('WHATSAPP_APP_SECRET or META_APP_SECRET is not configured');
    }
    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
      throw new UnauthorizedException('Missing x-hub-signature-256 HMAC header');
    }
    const providedHex = signatureHeader.slice('sha256='.length);
    const expectedHex = this.crypto.hmacSha256Hex(appSecret, rawBody);
    if (!this.crypto.safeCompare(providedHex, expectedHex)) {
      throw new UnauthorizedException('Invalid WhatsApp Cloud webhook HMAC signature');
    }
  }

  verifyGraphClientState(clientState: string | undefined): void {
    const expected = this.config.get<string>('MS_GRAPH_WEBHOOK_CLIENT_STATE')?.trim();
    if (!expected) {
      throw new UnauthorizedException('MS_GRAPH_WEBHOOK_CLIENT_STATE is not configured');
    }
    if (!clientState || !this.crypto.safeCompare(clientState, expected)) {
      throw new UnauthorizedException('Invalid Microsoft Graph subscription clientState');
    }
  }

  async handleSignedInboundWebhook(
    signatureHeader: string | undefined,
    payload: {
      eventId: string;
      workflowName?: string;
      actionType: string;
      data?: Record<string, any>;
    },
    rawBody?: string,
  ) {
    const secret =
      this.config.get<string>('INBOUND_WEBHOOK_SECRET')?.trim() ||
      this.config.get<string>('WEBSITE_WEBHOOK_SECRET')?.trim();
    if (!secret) {
      throw new BadRequestException('INBOUND_WEBHOOK_SECRET is not configured');
    }
    const payloadToSign = rawBody && rawBody.length > 0 ? rawBody : JSON.stringify(payload);
    const expectedSig = this.crypto.hmacSha256Hex(secret, payloadToSign);
    if (!signatureHeader || !this.crypto.safeCompare(signatureHeader, expectedSig)) {
      throw new UnauthorizedException('Invalid inbound webhook HMAC signature');
    }
    if (!payload.eventId || !payload.actionType) {
      throw new BadRequestException('eventId and actionType are required');
    }

    await this.ensureNativeAccountExists();
    const { duplicate, event } = await this.recordIdempotentEvent({
      adapterKey: 'NATIVE_AUTOMATION',
      externalEventId: payload.eventId,
      eventType: payload.actionType,
      payload: payload as unknown as Record<string, unknown>,
    });

    if (duplicate) {
      return { deduplicated: true, eventId: event.id };
    }

    await this.prisma.auditLog.create({
      data: {
        action: 'SIGNED_INBOUND_EVENT_VERIFIED',
        entityType: 'IntegrationEvent',
        entityId: event.id,
        afterJson: {
          externalEventId: payload.eventId,
          workflowName: payload.workflowName || 'signed-inbound',
          actionType: payload.actionType,
        },
      },
    });

    await this.prisma.integrationEvent.update({
      where: { id: event.id },
      data: { status: 'PROCESSED', processedAt: new Date() },
    });

    return {
      deduplicated: false,
      eventId: event.id,
      actionType: payload.actionType,
      status: 'PROCESSED',
    };
  }

  async handleFacebookLeadWebhook(payload: {
    leadgenId: string;
    fullName: string;
    email?: string;
    phone?: string;
    companyName?: string;
    city?: string;
    notes?: string;
  }) {
    const { duplicate, event } = await this.recordIdempotentEvent({
      adapterKey: 'FACEBOOK_LEAD_ADS',
      externalEventId: payload.leadgenId,
      eventType: 'LEADGEN_FORM',
      payload: payload as unknown as Record<string, unknown>,
    });

    if (duplicate) {
      return { deduplicated: true, eventId: event.id };
    }

    const { lead } = await this.crm.createLead({
      fullName: payload.fullName,
      email: payload.email,
      phone: payload.phone,
      companyName: payload.companyName,
      city: payload.city,
      sourceCode: 'FACEBOOK_LEAD_ADS',
      summaryNotes: payload.notes || '',
      externalSubmissionId: payload.leadgenId,
    });

    await this.automations.triggerEvent(
      AutomationTriggerType.NEW_FACEBOOK_LEAD,
      payload.leadgenId,
      { leadId: lead.id, email: lead.email, fullName: lead.fullName, source: 'FACEBOOK_LEAD_ADS' },
      { trustedSystem: true, correlationId: payload.leadgenId },
    );

    await this.prisma.integrationEvent.update({
      where: { id: event.id },
      data: { status: 'PROCESSED', processedAt: new Date() },
    });

    return { deduplicated: false, leadId: lead.id };
  }

  getSignedGraphOAuthUrl(state: string, mailboxEmail?: string) {
    const stateSecret = this.getOAuthStateSecret();
    const payloadStr = Buffer.from(
      JSON.stringify({
        s: state,
        m: mailboxEmail?.trim().toLowerCase() || undefined,
        nonce: randomBytes(12).toString('hex'),
        ts: Date.now(),
      }),
    ).toString('base64url');
    const sig = this.crypto.hmacSha256Hex(stateSecret, payloadStr);
    const signedState = `${payloadStr}.${sig}`;
    return { url: this.msGraph.getOAuthUrl(signedState) };
  }

  async completeGraphOAuthCallback(code: string, signedState: string) {
    if (!code || !signedState || !signedState.includes('.')) {
      throw new BadRequestException('Missing or invalid OAuth code/state');
    }
    const stateSecret = this.getOAuthStateSecret();
    const [payloadStr, sig] = signedState.split('.');
    const expectedSig = this.crypto.hmacSha256Hex(stateSecret, payloadStr);
    if (!sig || !this.crypto.safeCompare(sig, expectedSig)) {
      throw new UnauthorizedException('Invalid OAuth state HMAC signature');
    }

    let stateObj: { m?: string; ts?: number; nonce?: string } = {};
    try {
      stateObj = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Malformed OAuth state payload');
    }

    if (!stateObj.ts || Date.now() - Number(stateObj.ts) > 10 * 60_000) {
      throw new UnauthorizedException('OAuth state expired; restart connection flow');
    }
    const nonce = stateObj.nonce || payloadStr;
    const nowMs = Date.now();
    for (const [k, exp] of this.consumedOAuthNonces.entries()) {
      if (exp < nowMs) this.consumedOAuthNonces.delete(k);
    }
    if (this.consumedOAuthNonces.has(nonce)) {
      throw new UnauthorizedException('OAuth state nonce already used');
    }
    this.consumedOAuthNonces.set(nonce, nowMs + 15 * 60_000);

    const tokenData = await this.msGraph.exchangeAuthorizationCode(code);
    let mailboxEmail = stateObj.m;
    let displayName = 'Microsoft 365 Mailbox';

    const meResp = await fetch('https://graph.microsoft.com/v1.0/me', {
      headers: { Authorization: `Bearer ${tokenData.accessToken}` },
    }).catch(() => null);
    if (meResp && meResp.ok) {
      const meJson: any = await meResp.json().catch(() => ({}));
      const authenticatedEmail = String(meJson.mail || meJson.userPrincipalName || '')
        .trim()
        .toLowerCase();
      if (mailboxEmail && authenticatedEmail && authenticatedEmail !== mailboxEmail) {
        throw new UnauthorizedException('Microsoft 365 account does not match requested mailbox');
      }
      if (!mailboxEmail && authenticatedEmail) {
        mailboxEmail = authenticatedEmail;
      }
      if (meJson.displayName) displayName = String(meJson.displayName);
    }

    if (!mailboxEmail) {
      throw new BadRequestException('Unable to determine connected Microsoft 365 email address');
    }

    const account = await this.prisma.emailAccount.upsert({
      where: { emailAddress: mailboxEmail },
      update: {
        tenantId: tokenData.tenantId,
        encryptedAccessToken: this.crypto.encrypt(tokenData.accessToken),
        ...(tokenData.refreshToken
          ? { encryptedRefreshToken: this.crypto.encrypt(tokenData.refreshToken) }
          : {}),
        tokenExpiresAt: tokenData.expiresAt,
        connectionState: IntegrationConnectionState.CONNECTED,
        lastError: null,
        lastSyncedAt: new Date(),
      },
      create: {
        emailAddress: mailboxEmail,
        displayName,
        tenantId: tokenData.tenantId,
        encryptedAccessToken: this.crypto.encrypt(tokenData.accessToken),
        encryptedRefreshToken: tokenData.refreshToken
          ? this.crypto.encrypt(tokenData.refreshToken)
          : null,
        tokenExpiresAt: tokenData.expiresAt,
        connectionState: IntegrationConnectionState.CONNECTED,
      },
    });

    return {
      connected: true,
      mailboxId: account.id,
      emailAddress: account.emailAddress,
      tokenExpiresAt: account.tokenExpiresAt,
    };
  }

  async processWhatsappWebhookPayload(body: Record<string, any>) {
    const entries = Array.isArray(body?.entry) ? body.entry : [];
    let processedStatuses = 0;
    let processedMessages = 0;

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
        for (const st of statuses) {
          const eventId = `${st.id || 'wamid'}:${st.status || 'status'}`;
          const { duplicate } = await this.recordIdempotentEvent({
            adapterKey: 'WHATSAPP_CLOUD',
            externalEventId: eventId,
            eventType: `STATUS_${String(st.status || 'UNKNOWN').toUpperCase()}`,
            payload: st,
          });
          const upper = String(st.status || '').toUpperCase();
          if (
            st.id &&
            this.communications &&
            (upper === 'SENT' || upper === 'DELIVERED' || upper === 'READ' || upper === 'FAILED')
          ) {
            await this.communications
              .updateWhatsAppDeliveryReceipt({
                waMessageId: String(st.id),
                status: upper as 'SENT' | 'DELIVERED' | 'READ' | 'FAILED',
              })
              .catch(() => null);
          }
          if (!duplicate) processedStatuses++;
        }

        const messages = Array.isArray(change?.value?.messages) ? change.value.messages : [];
        const contacts = Array.isArray(change?.value?.contacts) ? change.value.contacts : [];
        for (const msg of messages) {
          const waMessageId = String(msg?.id || '').trim();
          const waPhone = String(msg?.from || '').trim();
          const textBody =
            msg?.text?.body ||
            msg?.button?.text ||
            msg?.interactive?.button_reply?.title ||
            msg?.interactive?.list_reply?.title ||
            (msg?.type ? `[${String(msg.type).toUpperCase()}]` : '');
          if (!waMessageId || !waPhone || !textBody) continue;

          const { duplicate, event } = await this.recordIdempotentEvent({
            adapterKey: 'WHATSAPP_CLOUD',
            externalEventId: `msg:${waMessageId}`,
            eventType: `INBOUND_MESSAGE_${String(msg.type || 'TEXT').toUpperCase()}`,
            payload: msg,
          });
          if (!duplicate && this.communications) {
            const matchedContact = contacts.find((c: any) => c?.wa_id === waPhone) || contacts[0];
            await this.communications.ingestInboundWhatsAppMessage({
              waMessageId,
              waPhone,
              profileName: matchedContact?.profile?.name ? String(matchedContact.profile.name) : undefined,
              content: String(textBody),
              messageType: msg.type ? String(msg.type).toUpperCase() : 'TEXT',
            });
            await this.prisma.integrationEvent
              .update({
                where: { id: event.id },
                data: { status: 'PROCESSED', processedAt: new Date() },
              })
              .catch(() => null);
            processedMessages++;
          }
        }
      }
    }

    return { received: true, processedStatuses, processedMessages };
  }

  async processFacebookLeadsWebhookPayload(body: Record<string, any>) {
    const entries = Array.isArray(body?.entry) ? body.entry : [];
    if (entries.length === 0 && body?.leadgenId && body?.fullName) {
      return this.handleFacebookLeadWebhook(body as any);
    }

    const results = [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const val = change?.value || {};
        const leadgenId = String(val.leadgen_id || val.leadgenId || '').trim();
        if (!leadgenId) continue;

        const fieldMap = new Map<string, string>();
        if (Array.isArray(val.field_data)) {
          for (const f of val.field_data) {
            if (f?.name && Array.isArray(f?.values) && f.values[0]) {
              fieldMap.set(String(f.name).toLowerCase(), String(f.values[0]));
            }
          }
        }

        const res = await this.handleFacebookLeadWebhook({
          leadgenId,
          fullName:
            fieldMap.get('full_name') ||
            fieldMap.get('fullname') ||
            String(val.full_name || val.fullName || `Lead Meta ${leadgenId.slice(-6)}`),
          email: fieldMap.get('email') || val.email,
          phone: fieldMap.get('phone_number') || fieldMap.get('phone') || val.phone,
          companyName: fieldMap.get('company_name') || val.companyName,
          city: fieldMap.get('city') || val.city,
          notes: val.form_id ? `Facebook Leadgen Form ${val.form_id}` : undefined,
        });
        results.push(res);
      }
    }

    return { received: true, count: results.length, results };
  }

  async syncMatchingMailboxForGraphNotification(item: Record<string, any>) {
    if (!this.communications) return;
    const tenantId = item?.tenantId ? String(item.tenantId) : undefined;
    const mailbox = await this.prisma.emailAccount.findFirst({
      where: {
        connectionState: IntegrationConnectionState.CONNECTED,
        encryptedAccessToken: { not: null },
        ...(tenantId ? { tenantId } : {}),
      },
      orderBy: { lastSyncedAt: 'asc' },
    });
    if (mailbox) {
      await this.communications.syncMailboxDelta(mailbox.id).catch((err) => {
        this.logger.warn(`Graph webhook delta sync failed for ${mailbox.emailAddress}: ${(err as Error).message}`);
      });
    }
  }

  async refreshMailboxOAuthToken(mailboxId: string) {
    const mailbox = await this.prisma.emailAccount.findUnique({ where: { id: mailboxId } });
    if (!mailbox) throw new BadRequestException('Mailbox not found');
    if (!mailbox.encryptedRefreshToken) {
      throw new BadRequestException('Mailbox has no stored refresh token; re-authorize via OAuth');
    }

    try {
      const decryptedRefresh = this.crypto.decrypt(mailbox.encryptedRefreshToken);
      const refreshed = await this.msGraph.refreshOAuthToken(decryptedRefresh);
      const updated = await this.prisma.emailAccount.update({
        where: { id: mailbox.id },
        data: {
          encryptedAccessToken: this.crypto.encrypt(refreshed.accessToken),
          ...(refreshed.refreshToken
            ? { encryptedRefreshToken: this.crypto.encrypt(refreshed.refreshToken) }
            : {}),
          tokenExpiresAt: refreshed.expiresAt,
          connectionState: IntegrationConnectionState.CONNECTED,
          lastError: null,
        },
        select: {
          id: true,
          emailAddress: true,
          connectionState: true,
          tokenExpiresAt: true,
        },
      });
      return updated;
    } catch (err) {
      await this.prisma.emailAccount.update({
        where: { id: mailbox.id },
        data: {
          connectionState: IntegrationConnectionState.AUTHENTICATION_REQUIRED,
          lastError: (err as Error).message,
        },
      });
      throw err;
    }
  }

  async listIntegrationEvents(adapterKey?: string) {
    return this.prisma.integrationEvent.findMany({
      where: { ...(adapterKey ? { adapterKey } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}

@ApiTags('Integrations & Webhooks')
@Controller('integrations')
export class IntegrationsController {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly acquisitionService: AcquisitionService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('website/newsletter')
  @HttpCode(200)
  @ApiOperation({ summary: 'Direct innov-maroc.com /api/newsletter Restez informe adapter' })
  websiteNewsletter(@Body() body: Record<string, any>) {
    return this.acquisitionService.submitRestezInformeForm(body as any);
  }

  @Public()
  @Post('website/rdv')
  @HttpCode(200)
  @ApiOperation({ summary: 'Direct innov-maroc.com /api/rdv Prendre Rendez-vous adapter' })
  websiteRdv(@Body() body: Record<string, any>) {
    return this.acquisitionService.submitPrendreRdvForm(body as any);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get()
  @ApiOperation({ summary: 'List all 6 integration adapters with honest live connection states' })
  list() {
    return this.integrationsService.listIntegrationsWithLiveCheck();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Post(':adapterKey/configure')
  configure(
    @Param('adapterKey') adapterKey: string,
    @Body() body: ConfigureAdapterDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.integrationsService.configureAdapterCredentials(adapterKey, body, user?.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get('events')
  listEvents(@Query('adapterKey') adapterKey?: string) {
    return this.integrationsService.listIntegrationEvents(adapterKey);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get('microsoft-graph/oauth-url')
  getGraphOAuthUrl(
    @Query('state') state = 'innov-outlook-connect',
    @Query('mailboxEmail') mailboxEmail?: string,
  ) {
    return this.integrationsService.getSignedGraphOAuthUrl(state, mailboxEmail);
  }

  @Public()
  @Get('microsoft-graph/callback')
  @ApiOperation({ summary: 'OAuth 2.0 authorization code callback storing encrypted Graph tokens' })
  graphOAuthCallback(
    @Query('code') code: string,
    @Query('state') state: string,
  ) {
    return this.integrationsService.completeGraphOAuthCallback(code, state);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Post('microsoft-graph/refresh/:mailboxId')
  @ApiOperation({ summary: 'Refresh stored Microsoft Graph OAuth 2.0 access token' })
  refreshGraphMailbox(@Param('mailboxId') mailboxId: string) {
    return this.integrationsService.refreshMailboxOAuthToken(mailboxId);
  }

  @Public()
  @Post('webhooks/website')
  @HttpCode(200)
  @ApiOperation({ summary: 'HMAC-verified website lead webhook for innov-maroc.com forms' })
  websiteWebhook(
    @Headers('x-innov-signature') signature: string | undefined,
    @Body() body: WebsiteWebhookDto,
    @Req() req: RawBodyRequest<Request>,
  ) {
    return this.integrationsService.handleWebsiteFormWebhook(
      signature,
      body,
      req.rawBody?.toString('utf8'),
    );
  }

  @Public()
  @Get('webhooks/whatsapp')
  verifyWhatsappWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
    @Res() res: Response,
  ) {
    const expected = this.config.get<string>('WHATSAPP_WEBHOOK_VERIFY_TOKEN');
    if (mode === 'subscribe' && this.integrationsService.verifyChallengeToken(token, expected)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(String(challenge ?? ''));
      return;
    }
    res.status(403).json({ error: 'WhatsApp webhook verification token mismatch' });
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get('outbox')
  @ApiOperation({ summary: 'Inspect Transactional Outbox events and delivery counts' })
  getOutbox(@Query('status') status?: string) {
    return this.integrationsService.outbox.getOutboxOverview(status);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Post('outbox/enqueue')
  @ApiOperation({ summary: 'Enqueue an idempotent Transactional Outbox event for native or external signed dispatch' })
  enqueueOutbox(@Body() body: EnqueueOutboxDto) {
    return this.integrationsService.outbox.enqueue({
      aggregateType: body.aggregateType,
      aggregateId: body.aggregateId,
      eventType: body.eventType,
      idempotencyKey: body.idempotencyKey,
      destination: body.destination,
      payload: body.payload || {},
    });
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Post('outbox/dispatch')
  @ApiOperation({ summary: 'Trigger immediate delivery attempt for due Transactional Outbox events' })
  dispatchOutbox() {
    return this.integrationsService.outbox.dispatchPending(25);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Post('outbox/:id/replay')
  @ApiOperation({ summary: 'Replay a FAILED or DEAD_LETTER Transactional Outbox event' })
  replayOutbox(@Param('id') id: string) {
    return this.integrationsService.outbox.replayDeadLetter(id);
  }

  @Public()
  @Post('webhooks/signed')
  @HttpCode(200)
  @ApiOperation({ summary: 'HMAC-verified idempotent inbound callback endpoint for signed automation webhooks' })
  signedWebhook(
    @Headers('x-innov-signature') signature: string | undefined,
    @Body() body: SignedInboundWebhookDto,
    @Req() req: RawBodyRequest<Request>,
  ) {
    return this.integrationsService.handleSignedInboundWebhook(
      signature,
      body,
      req.rawBody?.toString('utf8'),
    );
  }

  @Public()
  @Post('webhooks/whatsapp')
  @HttpCode(200)
  @ApiOperation({ summary: 'Official WhatsApp Cloud API webhook with HMAC-SHA256 verification and idempotency' })
  async handleWhatsappCloudWebhook(
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Body() body: Record<string, any>,
    @Req() req: RawBodyRequest<Request>,
  ) {
    const rawStr = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    this.integrationsService.verifyWhatsappSignature(signature, rawStr);
    return this.integrationsService.processWhatsappWebhookPayload(body || {});
  }

  @Public()
  @Get('webhooks/facebook-leads')
  verifyMetaWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
    @Res() res: Response,
  ) {
    const expected = this.config.get<string>('META_WEBHOOK_VERIFY_TOKEN');
    if (mode === 'subscribe' && this.integrationsService.verifyChallengeToken(token, expected)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(String(challenge ?? ''));
      return;
    }
    res.status(403).json({ error: 'Meta webhook verification token mismatch' });
  }

  @Public()
  @Post('webhooks/facebook-leads')
  @HttpCode(200)
  @ApiOperation({ summary: 'Meta Facebook Lead Ads webhook with X-Hub-Signature-256 verification and lead capture' })
  handleFacebookLeadsWebhook(
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Body() body: FacebookLeadWebhookDto,
    @Req() req: RawBodyRequest<Request>,
  ) {
    const rawStr = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body);
    this.integrationsService.verifyWhatsappSignature(signature, rawStr);
    return this.integrationsService.processFacebookLeadsWebhookPayload(body as any);
  }

  @Public()
  @Post('webhooks/microsoft-graph')
  async graphSubscriptionWebhook(
    @Query('validationToken') validationToken: string | undefined,
    @Body() body: Record<string, any>,
    @Res() res: Response,
  ) {
    if (validationToken) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(String(validationToken));
      return;
    }
    const notifications = Array.isArray(body?.value) ? body.value : [];
    for (const item of notifications) {
      this.integrationsService.verifyGraphClientState(item.clientState);
      const resourceKey =
        item.resourceData?.id ||
        item.resource ||
        this.integrationsService.sha256Payload(JSON.stringify(item));
      const eventId = `${String(item.subscriptionId || 'sub')}:${String(resourceKey)}`;
      const { duplicate } = await this.integrationsService.recordIdempotentEvent({
        adapterKey: 'MICROSOFT_GRAPH',
        externalEventId: eventId,
        eventType: String(item.changeType || 'created'),
        payload: item,
      });
      if (!duplicate) {
        await this.integrationsService.syncMatchingMailboxForGraphNotification(item);
      }
    }
    res.status(202).json({ accepted: true });
  }
}

@Module({
  imports: [CrmModule, AutomationsModule, LifecycleModule, CommunicationsModule],
  controllers: [IntegrationsController],
  providers: [
    MicrosoftGraphAdapter,
    WhatsAppCloudAdapter,
    FacebookLeadAdsAdapter,
    WebsiteWebhookAdapter,
    EmailDeliveryAdapter,
    PaymentProviderAdapter,
    NativeAutomationAdapter,
    IntegrationsService,
  ],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
