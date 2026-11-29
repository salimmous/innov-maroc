import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CampaignRecipientStatus,
  CampaignStatus,
  CampaignTriggerType,
  Prisma,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { JobsService } from '../jobs/jobs.module';

@Injectable()
export class MarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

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
    const suppressed = await this.prisma.suppressionEntry.findMany({ select: { email: true } });
    const suppressedSet = new Set(suppressed.map((s) => s.email.toLowerCase()));

    const where: Prisma.ContactWhereInput = {
      deletedAt: null,
      email: { not: null },
      unsubscribedAt: null,
      marketingConsent: true,
      ...(criteria.city ? { city: { equals: criteria.city, mode: 'insensitive' } } : {}),
      ...(criteria.country ? { country: { equals: criteria.country, mode: 'insensitive' } } : {}),
      ...(criteria.companyOnly ? { companyId: { not: null } } : {}),
    };

    const contacts = await this.prisma.contact.findMany({ where });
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

    await this.prisma.$transaction([
      this.prisma.campaignRecipient.update({
        where: { id: recipient.id },
        data: {
          status: CampaignRecipientStatus.UNSUBSCRIBED,
          unsubscribedAt: new Date(),
        },
      }),
      this.prisma.contact.update({
        where: { id: recipient.contactId },
        data: {
          marketingConsent: false,
          unsubscribedAt: new Date(),
        },
      }),
      this.prisma.suppressionEntry.upsert({
        where: { email: recipient.email.toLowerCase() },
        update: { reason: 'UNSUBSCRIBED', sourceCampaignId: recipient.campaignId },
        create: {
          email: recipient.email.toLowerCase(),
          reason: 'UNSUBSCRIBED',
          sourceCampaignId: recipient.campaignId,
        },
      }),
      this.prisma.campaign.update({
        where: { id: recipient.campaignId },
        data: { unsubscribedCount: { increment: 1 } },
      }),
    ]);

    return { unsubscribed: true, email: recipient.email };
  }

  async recordBounce(email: string, campaignId?: string) {
    const normalized = email.trim().toLowerCase();
    await this.prisma.suppressionEntry.upsert({
      where: { email: normalized },
      update: { reason: 'HARD_BOUNCE', sourceCampaignId: campaignId || null },
      create: {
        email: normalized,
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
    return this.prisma.suppressionEntry.findMany({ orderBy: { createdAt: 'desc' } });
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
  createSegment(@Body() body: Record<string, any>) {
    return this.marketingService.createSegment(body as any);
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
  createTemplate(@Body() body: Record<string, any>) {
    return this.marketingService.createTemplate(body as any);
  }

  @Get('campaigns')
  @RequirePermissions('marketing:read')
  listCampaigns() {
    return this.marketingService.listCampaigns();
  }

  @Post('campaigns')
  @RequirePermissions('marketing:write')
  createCampaign(
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.marketingService.createCampaign(body as any, user.id);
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

  @Post('bounces')
  @RequirePermissions('marketing:write')
  recordBounce(@Body() body: { email: string; campaignId?: string }) {
    return this.marketingService.recordBounce(body.email, body.campaignId);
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
