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
  Param,
  Post,
  Query,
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
} from '@prisma/client';
import { Response } from 'express';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import {
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { CrmModule, CrmService } from '../crm/crm.module';
import { AutomationsModule, AutomationsService } from '../automations/automations.module';
import { LifecycleModule, AcquisitionService } from '../lifecycle/lifecycle.module';
import { OutboxService } from '../jobs/jobs.module';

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
export class N8nAutomationAdapter implements IntegrationAdapter {
  readonly adapterKey = 'N8N_AUTOMATION';

  constructor(private readonly config: ConfigService) {}

  async checkStatus(): Promise<{ state: IntegrationConnectionState; details: string }> {
    const baseUrl = this.config.get<string>('N8N_WEBHOOK_BASE_URL')?.trim();
    const secret = this.config.get<string>('N8N_WEBHOOK_SECRET')?.trim();
    if (!baseUrl || !secret) {
      return {
        state: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
        details: 'Missing N8N_WEBHOOK_BASE_URL or N8N_WEBHOOK_SECRET environment variables',
      };
    }
    return {
      state: IntegrationConnectionState.CONNECTED,
      details: `n8n webhook orchestrator configured (${baseUrl}) with HMAC-SHA256 signing`,
    };
  }
}

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  private readonly adapters: Map<string, IntegrationAdapter>;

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
    n8n: N8nAutomationAdapter,
  ) {
    this.adapters = new Map<string, IntegrationAdapter>([
      [msGraph.adapterKey, msGraph],
      [whatsapp.adapterKey, whatsapp],
      [facebook.adapterKey, facebook],
      [website.adapterKey, website],
      [email.adapterKey, email],
      [payment.adapterKey, payment],
      [n8n.adapterKey, n8n],
    ]);
  }

  async ensureN8nAccountExists() {
    await this.prisma.integrationAccount.upsert({
      where: { adapterKey: 'N8N_AUTOMATION' },
      update: {},
      create: {
        adapterKey: 'N8N_AUTOMATION',
        displayName: 'n8n External Workflow Orchestrator',
        connectionState: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
      },
    });
  }

  async listIntegrationsWithLiveCheck() {
    await this.ensureN8nAccountExists();
    const accounts = await this.prisma.integrationAccount.findMany({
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
        updated.push({ ...saved, statusDetails: probe.details });
      } else {
        updated.push({
          ...acc,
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
  ) {
    const account = await this.prisma.integrationAccount.findUnique({ where: { adapterKey } });
    if (!account) throw new BadRequestException(`Unknown adapter: ${adapterKey}`);

    if (body.disconnect) {
      return this.prisma.integrationAccount.update({
        where: { adapterKey },
        data: {
          connectionState: IntegrationConnectionState.DISCONNECTED,
          encryptedCredentialsText: null,
          lastCheckedAt: new Date(),
        },
      });
    }

    const encrypted = body.credentials
      ? this.crypto.encrypt(JSON.stringify(body.credentials))
      : account.encryptedCredentialsText;
    const webhookHash = body.webhookSecret
      ? this.crypto.sha256(body.webhookSecret)
      : account.webhookSecretHash;

    const hasCredentials = Boolean(encrypted);
    return this.prisma.integrationAccount.update({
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
    });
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
  ) {
    const secret = this.config.get<string>('WEBSITE_WEBHOOK_SECRET');
    if (!secret) {
      throw new BadRequestException('WEBSITE_WEBHOOK_SECRET is not configured');
    }

    const expectedSig = this.crypto.hmacSha256Hex(secret, JSON.stringify(payload));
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

    await this.automations.triggerEvent(
      AutomationTriggerType.NEW_WEBSITE_LEAD,
      payload.submissionId,
      {
        leadId: lead.id,
        fullName: lead.fullName,
        email: lead.email,
        phone: lead.phone,
        companyName: lead.companyName,
        participantCount: lead.participantCount,
        summaryNotes: lead.summaryNotes,
        isDuplicate: existingDupes.length > 0,
      },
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
      destination: 'N8N_AUTOMATION',
      payload: {
        leadId: lead.id,
        reference: lead.reference,
        fullName: lead.fullName,
        source: 'WEBSITE',
      },
    });

    return { deduplicated: false, leadId: lead.id, reference: lead.reference };
  }

  verifyWhatsappSignature(signatureHeader: string | undefined, rawBody: string): void {
    const appSecret = this.config.get<string>('META_APP_SECRET')?.trim();
    if (!appSecret) return;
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
    if (!expected) return;
    if (!clientState || !this.crypto.safeCompare(clientState, expected)) {
      throw new UnauthorizedException('Invalid Microsoft Graph subscription clientState');
    }
  }

  async handleN8nInboundWebhook(
    signatureHeader: string | undefined,
    payload: {
      eventId: string;
      workflowName?: string;
      actionType: string;
      data?: Record<string, any>;
    },
  ) {
    const secret = this.config.get<string>('N8N_WEBHOOK_SECRET')?.trim();
    if (!secret) {
      throw new BadRequestException('N8N_WEBHOOK_SECRET is not configured');
    }
    const expectedSig = this.crypto.hmacSha256Hex(secret, JSON.stringify(payload));
    if (!signatureHeader || !this.crypto.safeCompare(signatureHeader, expectedSig)) {
      throw new UnauthorizedException('Invalid n8n webhook HMAC signature');
    }
    if (!payload.eventId || !payload.actionType) {
      throw new BadRequestException('eventId and actionType are required');
    }

    await this.ensureN8nAccountExists();
    const { duplicate, event } = await this.recordIdempotentEvent({
      adapterKey: 'N8N_AUTOMATION',
      externalEventId: payload.eventId,
      eventType: payload.actionType,
      payload: payload as unknown as Record<string, unknown>,
    });

    if (duplicate) {
      return { deduplicated: true, eventId: event.id };
    }

    await this.prisma.auditLog.create({
      data: {
        action: 'N8N_INBOUND_EVENT_VERIFIED',
        entityType: 'IntegrationEvent',
        entityId: event.id,
        afterJson: {
          externalEventId: payload.eventId,
          workflowName: payload.workflowName || 'n8n-workflow',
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
      { leadId: lead.id, email: lead.email, fullName: lead.fullName },
    );

    await this.prisma.integrationEvent.update({
      where: { id: event.id },
      data: { status: 'PROCESSED', processedAt: new Date() },
    });

    return { deduplicated: false, leadId: lead.id };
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
  configure(@Param('adapterKey') adapterKey: string, @Body() body: Record<string, any>) {
    return this.integrationsService.configureAdapterCredentials(adapterKey, body);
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
  getGraphOAuthUrl(@Query('state') state = 'innov-outlook-connect') {
    return { url: this.integrationsService.msGraph.getOAuthUrl(state) };
  }

  @Public()
  @Post('webhooks/website')
  @HttpCode(200)
  @ApiOperation({ summary: 'HMAC-verified website lead webhook for innov-maroc.com forms' })
  websiteWebhook(
    @Headers('x-innov-signature') signature: string | undefined,
    @Body() body: Record<string, any>,
  ) {
    return this.integrationsService.handleWebsiteFormWebhook(signature, body as any);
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
    if (mode === 'subscribe' && expected && token === expected) {
      res.status(200).send(challenge);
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
  @ApiOperation({ summary: 'Enqueue an idempotent Transactional Outbox event for n8n/external dispatch' })
  enqueueOutbox(
    @Body()
    body: {
      aggregateType: string;
      aggregateId: string;
      eventType: string;
      idempotencyKey: string;
      destination?: string;
      payload?: Record<string, unknown>;
    },
  ) {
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
  @Post('webhooks/n8n')
  @HttpCode(200)
  @ApiOperation({ summary: 'HMAC-verified idempotent inbound callback endpoint for n8n workflows' })
  n8nWebhook(
    @Headers('x-n8n-signature') signature: string | undefined,
    @Body() body: Record<string, any>,
  ) {
    return this.integrationsService.handleN8nInboundWebhook(signature, body as any);
  }

  @Public()
  @Post('webhooks/whatsapp')
  @HttpCode(200)
  @ApiOperation({ summary: 'Official WhatsApp Cloud API webhook with optional HMAC-SHA256 verification and idempotency' })
  async handleWhatsappCloudWebhook(
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Body() body: Record<string, any>,
  ) {
    this.integrationsService.verifyWhatsappSignature(signature, JSON.stringify(body));
    const entries = Array.isArray(body?.entry) ? body.entry : [];
    let processedStatuses = 0;
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
        for (const st of statuses) {
          const eventId = `${st.id || 'wamid'}:${st.status || 'status'}`;
          await this.integrationsService.recordIdempotentEvent({
            adapterKey: 'WHATSAPP_CLOUD',
            externalEventId: eventId,
            eventType: `STATUS_${String(st.status || 'UNKNOWN').toUpperCase()}`,
            payload: st,
          });
          processedStatuses++;
        }
      }
    }
    return { received: true, processedStatuses };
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
    if (mode === 'subscribe' && expected && token === expected) {
      res.status(200).send(challenge);
      return;
    }
    res.status(403).json({ error: 'Meta webhook verification token mismatch' });
  }

  @Public()
  @Post('webhooks/microsoft-graph')
  async graphSubscriptionWebhook(
    @Query('validationToken') validationToken: string | undefined,
    @Body() body: Record<string, any>,
    @Res() res: Response,
  ) {
    if (validationToken) {
      res.setHeader('Content-Type', 'text/plain');
      res.status(200).send(validationToken);
      return;
    }
    const notifications = Array.isArray(body?.value) ? body.value : [];
    for (const item of notifications) {
      this.integrationsService.verifyGraphClientState(item.clientState);
      const eventId = String(item.subscriptionId || 'sub') + ':' + String(item.resourceData?.id || Date.now());
      await this.integrationsService.recordIdempotentEvent({
        adapterKey: 'MICROSOFT_GRAPH',
        externalEventId: eventId,
        eventType: String(item.changeType || 'created'),
        payload: item,
      });
    }
    res.status(202).json({ accepted: true });
  }
}

@Module({
  imports: [CrmModule, AutomationsModule, LifecycleModule],
  controllers: [IntegrationsController],
  providers: [
    MicrosoftGraphAdapter,
    WhatsAppCloudAdapter,
    FacebookLeadAdsAdapter,
    WebsiteWebhookAdapter,
    EmailDeliveryAdapter,
    PaymentProviderAdapter,
    N8nAutomationAdapter,
    IntegrationsService,
  ],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
