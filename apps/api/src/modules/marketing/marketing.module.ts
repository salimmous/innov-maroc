import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  OnModuleInit,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CampaignRecipientStatus,
  CampaignStatus,
  CampaignTriggerType,
  Prisma,
} from '@prisma/client';
import { Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { JobsService } from '../jobs/jobs.module';
import {
  CreateCampaignDto,
  CreateMarketingSegmentDto,
  CreateMarketingTemplateDto,
  RecordBounceDto,
} from './dto/marketing.dto';

function escapeHtmlText(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

@Injectable()
export class MarketingService implements OnModuleInit {
  private readonly logger = new Logger(MarketingService.name);
  private isSweepingScheduled = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs.registerHandler('campaigns', 'dispatch_campaign', async (payload) => {
      const campaignId = String(payload.campaignId || '');
      if (!campaignId) return;
      await this.dispatchCampaignBySmtp(campaignId);
    });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async dispatchDueScheduledCampaigns(): Promise<{ dispatched: number }> {
    if (this.isSweepingScheduled) return { dispatched: 0 };
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim());
    if (!smtpConfigured) return { dispatched: 0 };

    this.isSweepingScheduled = true;
    try {
      const due = await this.prisma.campaign.findMany({
        where: { status: CampaignStatus.SCHEDULED, scheduledAt: { lte: new Date() } },
        take: 10,
      });
      let dispatched = 0;
      for (const camp of due) {
        const claimed = await this.prisma.campaign.updateMany({
          where: { id: camp.id, status: CampaignStatus.SCHEDULED },
          data: { status: CampaignStatus.SENDING },
        });
        if (claimed.count === 0) continue;
        await this.jobs.enqueue({
          queueName: 'campaigns',
          jobName: 'dispatch_campaign',
          idempotencyKey: `campaign-send-${camp.id}`,
          payload: { campaignId: camp.id },
        });
        dispatched++;
      }
      return { dispatched };
    } finally {
      this.isSweepingScheduled = false;
    }
  }

  private async dispatchCampaignBySmtp(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      include: {
        template: true,
        recipients: {
          where: { status: CampaignRecipientStatus.QUEUED },
          include: { contact: { select: { fullName: true } } },
        },
      },
    });
    if (!campaign) return;

    const smtpHost = process.env.SMTP_HOST?.trim();
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    if (!smtpHost || !smtpUser) {
      throw new Error('SMTP credentials not configured for campaign delivery');
    }

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: smtpUser, pass: smtpPass || '' },
    });

    const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(
      /\/$/,
      '',
    );
    const fromEmail = process.env.SMTP_FROM_EMAIL || 'contact@innov-maroc.com';
    const fromName = process.env.SMTP_FROM_NAME || 'INNOV MAROC';

    let delivered = 0;
    let bounced = 0;

    for (const recipient of campaign.recipients) {
      const unsubscribeUrl = `${apiBase}/marketing/unsubscribe/${recipient.unsubscribeToken}`;
      const rawHtml =
        campaign.template?.bodyHtml ||
        `<p>Bonjour {{fullName}},</p><p>${escapeHtmlText(campaign.subject)}</p><p><a href="{{unsubscribeUrl}}">Se desabonner</a></p>`;
      const rawText =
        campaign.template?.bodyText ||
        `Bonjour {{fullName}}, ${campaign.subject}. Desabonnement: {{unsubscribeUrl}}`;

      const safeNameHtml = escapeHtmlText(recipient.contact?.fullName || 'Client');
      const htmlOut = rawHtml
        .replace(/\{\{\s*fullName\s*\}\}/g, safeNameHtml)
        .replace(/\{\{\s*unsubscribeUrl\s*\}\}/g, unsubscribeUrl);
      const textOut = rawText
        .replace(/\{\{\s*fullName\s*\}\}/g, recipient.contact?.fullName || 'Client')
        .replace(/\{\{\s*unsubscribeUrl\s*\}\}/g, unsubscribeUrl);

      try {
        await transporter.sendMail({
          from: `"${fromName}" <${fromEmail}>`,
          to: recipient.email,
          subject: campaign.template?.subject || campaign.subject,
          html: htmlOut,
          text: textOut,
          headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>` },
        });
        await this.prisma.campaignRecipient.update({
          where: { id: recipient.id },
          data: { status: CampaignRecipientStatus.SENT, sentAt: new Date() },
        });
        delivered++;
      } catch (err) {
        this.logger.warn(`Failed SMTP delivery to ${recipient.email}: ${(err as Error).message}`);
        await this.prisma.campaignRecipient.update({
          where: { id: recipient.id },
          data: { status: CampaignRecipientStatus.BOUNCED, bouncedAt: new Date() },
        });
        bounced++;
      }
    }

    await this.prisma.campaign.update({
      where: { id: campaign.id },
      data: {
        status: CampaignStatus.SENT,
        sentAt: new Date(),
        deliveredCount: { increment: delivered },
        bouncedCount: { increment: bounced },
      },
    });
  }

  async getAnalytics() {
    const [campaignsCount, segmentsCount, suppressionCount, recipientStats] = await Promise.all([
      this.prisma.campaign.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.marketingSegment.count(),
      this.prisma.suppressionEntry.count(),
      this.prisma.campaignRecipient.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const byStatus = recipientStats.reduce<Record<string, number>>((acc, row) => {
      acc[row.status] = row._count._all;
      return acc;
    }, {});

    return {
      campaignsByStatus: campaignsCount.reduce<Record<string, number>>(
        (acc, r) => ({ ...acc, [r.status]: r._count._all }),
        {},
      ),
      segmentsCount,
      suppressionCount,
      recipientsByStatus: byStatus,
    };
  }

  async listSegments() {
    return this.prisma.marketingSegment.findMany({
      include: { _count: { select: { campaigns: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createSegment(input: {
    name: string;
    description?: string;
    filterCriteria?: { city?: string; country?: string; companyOnly?: boolean };
    consentRequired?: boolean;
  }) {
    return this.prisma.marketingSegment.create({
      data: {
        name: input.name.trim(),
        description: input.description || '',
        filterCriteriaJson: input.filterCriteria || {},
        consentRequired: input.consentRequired !== false,
      },
    });
  }

  async resolveEligibleContacts(segmentId?: string) {
    const segment = segmentId
      ? await this.prisma.marketingSegment.findUnique({ where: { id: segmentId } })
      : null;
    const criteria = (segment?.filterCriteriaJson as Record<string, any>) || {};
    const [suppressed, suppressedRecords] = await Promise.all([
      this.prisma.suppressionEntry.findMany({ select: { email: true } }),
      this.prisma.suppressionRecord.findMany({
        where: { isActive: true, email: { not: null } },
        select: { email: true },
      }),
    ]);
    const suppressedSet = new Set([
      ...suppressed.map((s) => s.email.toLowerCase()),
      ...suppressedRecords.map((r) => String(r.email || '').toLowerCase()).filter(Boolean),
    ]);

    const memberRefs = Array.isArray(criteria.memberContactIds)
      ? criteria.memberContactIds.map(String).filter(Boolean)
      : [];
    const uuidRefs = memberRefs.filter((r) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r),
    );
    const emailRefs = memberRefs.filter((r) => r.includes('@'));

    const where: Prisma.ContactWhereInput = {
      deletedAt: null,
      email: { not: null },
      unsubscribedAt: null,
      ...(segment?.consentRequired === false ? {} : { marketingConsent: true }),
      ...(criteria.city ? { city: { equals: criteria.city, mode: 'insensitive' } } : {}),
      ...(criteria.country ? { country: { equals: criteria.country, mode: 'insensitive' } } : {}),
      ...(criteria.companyOnly ? { companyId: { not: null } } : {}),
      ...(memberRefs.length > 0
        ? {
            OR: [
              ...(uuidRefs.length > 0 ? [{ id: { in: uuidRefs } }] : []),
              ...(emailRefs.length > 0 ? [{ email: { in: emailRefs, mode: 'insensitive' as const } }] : []),
            ],
          }
        : {}),
    };

    const contacts = await this.prisma.contact.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    return contacts.filter((c) => c.email && !suppressedSet.has(c.email.toLowerCase()));
  }

  async listTemplates() {
    return this.prisma.marketingTemplate.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async createTemplate(input: {
    name: string;
    subject: string;
    bodyHtml: string;
    bodyText?: string;
    variables?: string[];
  }) {
    return this.prisma.marketingTemplate.create({
      data: {
        name: input.name.trim(),
        subject: input.subject.trim(),
        bodyHtml: input.bodyHtml,
        bodyText: input.bodyText || '',
        variablesJson: input.variables || ['fullName', 'unsubscribeUrl'],
      },
    });
  }

  async listCampaigns() {
    return this.prisma.campaign.findMany({
      include: {
        segment: true,
        template: true,
        category: true,
        _count: { select: { recipients: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createCampaign(
    input: {
      name: string;
      subject: string;
      segmentId?: string;
      templateId?: string;
      categoryId?: string;
      triggerType?: CampaignTriggerType;
      scheduledAt?: string;
    },
    creatorId: string,
  ) {
    const eligible = await this.resolveEligibleContacts(input.segmentId);

    const campaign = await this.prisma.campaign.create({
      data: {
        name: input.name.trim(),
        subject: input.subject.trim(),
        segmentId: input.segmentId || null,
        templateId: input.templateId || null,
        categoryId: input.categoryId || null,
        triggerType: input.triggerType || CampaignTriggerType.MANUAL,
        status: input.scheduledAt ? CampaignStatus.SCHEDULED : CampaignStatus.DRAFT,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        totalRecipients: eligible.length,
        createdById: creatorId,
        recipients: {
          create: eligible.map((contact) => ({
            contactId: contact.id,
            email: contact.email!,
            status: CampaignRecipientStatus.QUEUED,
            unsubscribeToken: randomBytes(24).toString('hex'),
          })),
        },
      },
      include: { segment: true, template: true },
    });

    return campaign;
  }

  async launchCampaign(campaignId: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      include: { recipients: true, template: true },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    if (!smtpConfigured) {
      throw new BadRequestException(
        'SMTP delivery credentials are not configured (SMTP_HOST/SMTP_USER). Campaign remains in DRAFT/SCHEDULED state.',
      );
    }

    await this.prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: CampaignStatus.SENDING },
    });

    await this.jobs.enqueue({
      queueName: 'campaigns',
      jobName: 'dispatch_campaign',
      idempotencyKey: `campaign-send-${campaign.id}`,
      payload: { campaignId: campaign.id },
    });

    return { campaignId: campaign.id, status: CampaignStatus.SENDING };
  }

  async unsubscribeByToken(token: string) {
    const recipient = await this.prisma.campaignRecipient.findUnique({
      where: { unsubscribeToken: token },
    });
    if (!recipient) throw new NotFoundException('Invalid unsubscribe token');

    const normalizedEmail = recipient.email.toLowerCase();
    const emailHash = createHash('sha256').update(normalizedEmail).digest('hex');
    const alreadyUnsubscribed = recipient.status === CampaignRecipientStatus.UNSUBSCRIBED;

    await this.prisma.$transaction(async (tx) => {
      if (!alreadyUnsubscribed) {
        await tx.campaignRecipient.update({
          where: { id: recipient.id },
          data: {
            status: CampaignRecipientStatus.UNSUBSCRIBED,
            unsubscribedAt: new Date(),
          },
        });
        await tx.campaign.update({
          where: { id: recipient.campaignId },
          data: { unsubscribedCount: { increment: 1 } },
        });
      }

      await tx.contact.update({
        where: { id: recipient.contactId },
        data: {
          marketingConsent: false,
          unsubscribedAt: new Date(),
        },
      });

      await tx.suppressionEntry.upsert({
        where: { email: normalizedEmail },
        update: { reason: 'UNSUBSCRIBED', sourceCampaignId: recipient.campaignId, emailHash },
        create: {
          email: normalizedEmail,
          emailHash,
          reason: 'UNSUBSCRIBED',
          sourceCampaignId: recipient.campaignId,
        },
      });

      const existingSupRec = await tx.suppressionRecord.findFirst({
        where: { email: { equals: normalizedEmail, mode: 'insensitive' }, isActive: true },
      });
      if (!existingSupRec) {
        await tx.suppressionRecord.create({
          data: {
            contactId: recipient.contactId,
            email: normalizedEmail,
            scope: 'MARKETING_ONLY',
            reason: 'MARKETING_UNSUBSCRIBE',
            sourceChannel: 'ONE_CLICK_UNSUBSCRIBE',
            transactionalExempt: true,
            isActive: true,
          },
        });
      }

      await tx.customerPreference.updateMany({
        where: {
          identity: {
            primaryEmail: { equals: normalizedEmail, mode: 'insensitive' },
          },
        },
        data: { doNotContactMarketing: true },
      });
    });

    return { unsubscribed: true, email: recipient.email };
  }

  async recordBounce(email: string, campaignId?: string) {
    const normalized = email.trim().toLowerCase();
    const emailHash = createHash('sha256').update(normalized).digest('hex');
    await this.prisma.suppressionEntry.upsert({
      where: { email: normalized },
      update: { reason: 'HARD_BOUNCE', sourceCampaignId: campaignId || null, emailHash },
      create: {
        email: normalized,
        emailHash,
        reason: 'HARD_BOUNCE',
        sourceCampaignId: campaignId || null,
      },
    });
    if (campaignId) {
      await this.prisma.campaignRecipient.updateMany({
        where: { campaignId, email: normalized },
        data: { status: CampaignRecipientStatus.BOUNCED, bouncedAt: new Date() },
      });
      await this.prisma.campaign.update({
        where: { id: campaignId },
        data: { bouncedCount: { increment: 1 } },
      });
    }
    return { suppressed: true, email: normalized };
  }

  async listSuppressionList() {
    return this.prisma.suppressionEntry.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }
}

@ApiTags('Email Marketing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('marketing')
export class MarketingController {
  constructor(private readonly marketingService: MarketingService) {}

  @Get('segments')
  @RequirePermissions('marketing:read')
  listSegments() {
    return this.marketingService.listSegments();
  }

  @Post('segments')
  @RequirePermissions('marketing:write')
  createSegment(@Body() body: CreateMarketingSegmentDto) {
    return this.marketingService.createSegment(body);
  }

  @Get('segments/preview')
  @RequirePermissions('marketing:read')
  async previewSegment(@Query('segmentId') segmentId?: string) {
    const contacts = await this.marketingService.resolveEligibleContacts(segmentId);
    return { count: contacts.length, sample: contacts.slice(0, 10) };
  }

  @Get('templates')
  @RequirePermissions('marketing:read')
  listTemplates() {
    return this.marketingService.listTemplates();
  }

  @Post('templates')
  @RequirePermissions('marketing:write')
  createTemplate(@Body() body: CreateMarketingTemplateDto) {
    return this.marketingService.createTemplate(body);
  }

  @Get('campaigns')
  @RequirePermissions('marketing:read')
  listCampaigns() {
    return this.marketingService.listCampaigns();
  }

  @Post('campaigns')
  @RequirePermissions('marketing:write')
  createCampaign(
    @Body() body: CreateCampaignDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.marketingService.createCampaign(body, user.id);
  }

  @Post('campaigns/:id/launch')
  @RequirePermissions('marketing:write')
  @ApiOperation({ summary: 'Launch marketing campaign via verified SMTP adapter' })
  launch(@Param('id') id: string) {
    return this.marketingService.launchCampaign(id);
  }

  @Get('suppression-list')
  @RequirePermissions('marketing:read')
  suppressionList() {
    return this.marketingService.listSuppressionList();
  }

  @Get('analytics')
  @RequirePermissions('marketing:read')
  analytics() {
    return this.marketingService.getAnalytics();
  }

  @Post('bounces')
  @RequirePermissions('marketing:write')
  recordBounce(@Body() body: RecordBounceDto) {
    return this.marketingService.recordBounce(body.email, body.campaignId);
  }

  @Public()
  @Get('unsubscribe/:token')
  @ApiOperation({ summary: 'One-click email unsubscribe link (GET landing confirmation)' })
  async unsubscribeViaGet(@Param('token') token: string, @Res() res: Response) {
    const result = await this.marketingService.unsubscribeByToken(token);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(
      `<!DOCTYPE html><html lang="fr"><body style="font-family:sans-serif;max-width:520px;margin:48px auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;"><h2>Desabonnement confirme</h2><p>L'adresse <strong>${escapeHtmlText(result.email)}</strong> a ete retiree des listes marketing conformement a la Loi 09-08.</p></body></html>`,
    );
  }

  @Public()
  @Post('unsubscribe/:token')
  @ApiOperation({ summary: 'Public one-click unsubscribe endpoint enforcing consent revocation' })
  unsubscribe(@Param('token') token: string) {
    return this.marketingService.unsubscribeByToken(token);
  }
}

@Module({
  controllers: [MarketingController],
  providers: [MarketingService],
  exports: [MarketingService],
})
export class MarketingModule {}
