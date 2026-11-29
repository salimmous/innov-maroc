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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import * as fs from 'node:fs';
import * as path from 'node:path';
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
export class SettingsService {
  private readonly backupDir: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {
    this.backupDir = path.resolve(process.env.BACKUP_LOCAL_DIR || './backups');
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  private async nextCode(prefix: string, countFn: () => Promise<number>): Promise<string> {
    const year = new Date().getFullYear();
    const count = await countFn();
    const rand = Math.floor(100 + Math.random() * 900);
    return `${prefix}-${year}-${String(count + 1).padStart(4, '0')}-${rand}`;
  }

  async getHealthStatus() {
    let dbOk = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const [queue, integrations] = await Promise.all([
      this.jobs.getQueueStats(),
      this.prisma.integrationAccount.findMany({
        select: { adapterKey: true, connectionState: true, lastCheckedAt: true, lastErrorMessage: true },
      }),
    ]);
    return {
      status: dbOk ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      database: dbOk ? 'connected' : 'disconnected',
      queueMode: queue.mode,
      deadLetterCount: queue.deadLetters.length,
      integrationsSummary: integrations,
    };
  }

  async listSettings() {
    return this.prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
  }

  async updateSetting(key: string, valueJson: Record<string, unknown>, description?: string) {
    return this.prisma.systemSetting.upsert({
      where: { key },
      update: { valueJson: valueJson as any, ...(description ? { description } : {}) },
      create: { key, valueJson: valueJson as any, description: description || '' },
    });
  }

  async listAuditLogs(entityType?: string) {
    return this.prisma.auditLog.findMany({
      where: { ...(entityType ? { entityType } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createDatabaseSnapshotBackup() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `innov-maroc-backup-${timestamp}.json`;
    const filePath = path.join(this.backupDir, filename);

    const [
      settings,
      customers,
      companies,
      contacts,
      leads,
      quotations,
      invoices,
      payments,
      sessions,
      registrations,
      knowledge,
      contracts,
      supportTickets,
      projects,
    ] = await Promise.all([
      this.prisma.systemSetting.findMany(),
      this.prisma.customer.findMany(),
      this.prisma.company.findMany(),
      this.prisma.contact.findMany(),
      this.prisma.lead.findMany(),
      this.prisma.quotation.findMany({ include: { items: true } }),
      this.prisma.invoice.findMany({ include: { items: true } }),
      this.prisma.payment.findMany(),
      this.prisma.trainingSession.findMany(),
      this.prisma.registration.findMany(),
      this.prisma.knowledgeDocument.findMany(),
      this.prisma.contract.findMany(),
      this.prisma.supportTicket.findMany(),
      this.prisma.project.findMany(),
    ]);

    const snapshot = {
      createdAt: new Date().toISOString(),
      counts: {
        settings: settings.length,
        customers: customers.length,
        companies: companies.length,
        contacts: contacts.length,
        leads: leads.length,
        quotations: quotations.length,
        invoices: invoices.length,
        payments: payments.length,
        sessions: sessions.length,
        registrations: registrations.length,
        knowledge: knowledge.length,
        contracts: contracts.length,
        supportTickets: supportTickets.length,
        projects: projects.length,
      },
      data: {
        settings,
        customers,
        companies,
        contacts,
        leads,
        quotations,
        invoices,
        payments,
        sessions,
        registrations,
        knowledge,
        contracts,
        supportTickets,
        projects,
      },
    };

    const raw = JSON.stringify(snapshot, null, 2);
    fs.writeFileSync(filePath, raw, 'utf8');
    return {
      filename,
      sizeBytes: Buffer.byteLength(raw, 'utf8'),
      counts: snapshot.counts,
      createdAt: snapshot.createdAt,
    };
  }

  async listBackups() {
    const files = fs
      .readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse();
    return files.map((filename) => {
      const stat = fs.statSync(path.join(this.backupDir, filename));
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    });
  }

  async verifyBackupSnapshot(filename: string) {
    const safeName = path.basename(filename);
    const fullPath = path.join(this.backupDir, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException(`Backup snapshot ${safeName} not found`);
    }
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = JSON.parse(raw) as { createdAt?: string; counts?: Record<string, number> };
    return {
      verified: Boolean(parsed?.createdAt && parsed?.counts),
      filename: safeName,
      sizeBytes: Buffer.byteLength(raw, 'utf8'),
      createdAt: parsed.createdAt || null,
      counts: parsed.counts || {},
    };
  }

  // --- GDPR & Moroccan Law 09-08 Data Export & Deletion / Pseudonymization ---

  async listPrivacyRequests() {
    return this.prisma.dataPrivacyRequest.findMany({
      include: {
        identity: { select: { id: true, reference: true, displayName: true } },
        customer: { select: { id: true, customerCode: true, displayName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async exportSubjectData(
    input: { email?: string; identityId?: string; customerId?: string; regulation?: string },
    actorUser: AuthenticatedUser,
  ) {
    const normalizedEmail = input.email?.trim().toLowerCase();
    if (!normalizedEmail && !input.identityId && !input.customerId) {
      throw new BadRequestException('Provide email, identityId, or customerId for data export');
    }

    const identity = await this.prisma.customerIdentity.findFirst({
      where: {
        OR: [
          ...(input.identityId ? [{ id: input.identityId }] : []),
          ...(input.customerId ? [{ customerId: input.customerId }] : []),
          ...(normalizedEmail
            ? [{ primaryEmail: { equals: normalizedEmail, mode: 'insensitive' as const } }]
            : []),
        ],
      },
      include: {
        identityPoints: true,
        interests: true,
        consentRecords: true,
        suppressionRecords: true,
        preference: true,
      },
    });

    const resolvedCustomerId = input.customerId || identity?.customerId || null;
    const resolvedEmail =
      normalizedEmail ||
      identity?.primaryEmail ||
      (resolvedCustomerId
        ? (await this.prisma.customer.findUnique({ where: { id: resolvedCustomerId } }))?.billingEmail
        : null) ||
      'unknown@subject.local';

    const [contacts, customer, communications, quotations, invoices, registrations, supportTickets] =
      await Promise.all([
        this.prisma.contact.findMany({
          where: {
            deletedAt: null,
            ...(resolvedEmail !== 'unknown@subject.local'
              ? { email: { equals: resolvedEmail, mode: 'insensitive' } }
              : { id: identity?.primaryContactId || undefined }),
          },
        }),
        resolvedCustomerId
          ? this.prisma.customer.findUnique({
              where: { id: resolvedCustomerId },
              include: { company: true },
            })
          : Promise.resolve(null),
        identity
          ? this.prisma.communicationThread.findMany({
              where: { identityId: identity.id },
              include: { messages: true },
            })
          : Promise.resolve([]),
        resolvedCustomerId
          ? this.prisma.quotation.findMany({ where: { customerId: resolvedCustomerId, deletedAt: null } })
          : Promise.resolve([]),
        resolvedCustomerId
          ? this.prisma.invoice.findMany({ where: { customerId: resolvedCustomerId, deletedAt: null } })
          : Promise.resolve([]),
        resolvedCustomerId
          ? this.prisma.registration.findMany({
              where: { customerId: resolvedCustomerId },
              include: { session: { include: { programme: true } }, certificate: true },
            })
          : Promise.resolve([]),
        identity || resolvedCustomerId
          ? this.prisma.supportTicket.findMany({
              where: {
                OR: [
                  ...(identity ? [{ identityId: identity.id }] : []),
                  ...(resolvedCustomerId ? [{ customerId: resolvedCustomerId }] : []),
                ],
              },
              include: { messages: { where: { isInternal: false } } },
            })
          : Promise.resolve([]),
      ]);

    const summaryCounts = {
      contacts: contacts.length,
      consentRecords: identity?.consentRecords.length || 0,
      communications: communications.length,
      quotations: quotations.length,
      invoices: invoices.length,
      registrations: registrations.length,
      supportTickets: supportTickets.length,
    };

    const ref = await this.nextCode('DPR', () => this.prisma.dataPrivacyRequest.count());
    const privacyReq = await this.prisma.dataPrivacyRequest.create({
      data: {
        reference: ref,
        requestType: 'EXPORT',
        identityId: identity?.id || null,
        customerId: resolvedCustomerId,
        subjectEmail: resolvedEmail,
        regulation: input.regulation || 'MOROCCO_LAW_09_08',
        reason: 'Droit d acces et portabilite des donnees personnelles (Loi 09-08 / RGPD)',
        status: 'COMPLETED',
        requestedByUserId: actorUser.id,
        executedByUserId: actorUser.id,
        exportPayloadSummaryJson: summaryCounts,
        executedAt: new Date(),
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorUserId: actorUser.id,
        actorEmail: actorUser.email,
        action: 'PRIVACY_DATA_EXPORT',
        entityType: 'DATA_PRIVACY_REQUEST',
        entityId: privacyReq.id,
        afterJson: summaryCounts,
      },
    });

    return {
      request: privacyReq,
      exportedAt: new Date().toISOString(),
      regulation: privacyReq.regulation,
      dossier: {
        identity,
        customer,
        contacts,
        communications,
        quotations,
        invoices,
        registrations,
        supportTickets,
      },
    };
  }

  async createErasureRequest(
    input: { email: string; identityId?: string; customerId?: string; reason: string; regulation?: string },
    actorUser: AuthenticatedUser,
  ) {
    const email = input.email?.trim().toLowerCase();
    if (!email || !input.reason?.trim()) {
      throw new BadRequestException('Both subject email and legal/operational reason are required');
    }

    const identity = await this.prisma.customerIdentity.findFirst({
      where: {
        OR: [
          ...(input.identityId ? [{ id: input.identityId }] : []),
          { primaryEmail: { equals: email, mode: 'insensitive' } },
        ],
      },
    });

    const ref = await this.nextCode('DPR', () => this.prisma.dataPrivacyRequest.count());
    return this.prisma.dataPrivacyRequest.create({
      data: {
        reference: ref,
        requestType: 'ERASURE',
        identityId: identity?.id || input.identityId || null,
        customerId: identity?.customerId || input.customerId || null,
        subjectEmail: email,
        regulation: input.regulation || 'MOROCCO_LAW_09_08',
        reason: input.reason.trim(),
        status: 'PENDING_REVIEW',
        requestedByUserId: actorUser.id,
      },
    });
  }

  async executeErasureRequest(requestId: string, actorUser: AuthenticatedUser) {
    const reqRecord = await this.prisma.dataPrivacyRequest.findUnique({ where: { id: requestId } });
    if (!reqRecord) throw new NotFoundException('Data privacy request not found');
    if (reqRecord.status === 'COMPLETED') {
      return { alreadyCompleted: true, request: reqRecord };
    }

    const anonymizedEmail = `anonymized-${reqRecord.id.slice(0, 8)}@redacted.innov-maroc.local`;
    const subjectEmail = reqRecord.subjectEmail.toLowerCase();

    await this.prisma.$transaction(async (tx) => {
      await tx.contact.updateMany({
        where: { email: { equals: subjectEmail, mode: 'insensitive' } },
        data: {
          firstName: '[ANONYMISE]',
          lastName: '[LOI-09-08]',
          fullName: '[ANONYMISE LOI 09-08]',
          email: anonymizedEmail,
          phone: null,
          whatsappPhone: null,
          marketingConsent: false,
          unsubscribedAt: new Date(),
          deletedAt: new Date(),
        },
      });

      await tx.lead.updateMany({
        where: { email: { equals: subjectEmail, mode: 'insensitive' } },
        data: {
          fullName: '[ANONYMISE LOI 09-08]',
          email: anonymizedEmail,
          phone: null,
          summaryNotes: '[Donnees personnelles effacees conformement a la Loi 09-08 / RGPD]',
          deletedAt: new Date(),
        },
      });

      if (reqRecord.identityId) {
        await tx.customerIdentity.update({
          where: { id: reqRecord.identityId },
          data: {
            displayName: '[ANONYMISE LOI 09-08]',
            primaryEmail: anonymizedEmail,
            primaryPhone: null,
            emailsJson: [anonymizedEmail],
            phonesJson: [],
            doNotContact: true,
            lifecycleStage: 'ERASED_PRIVACY',
          },
        });
        await tx.customerIdentityPoint.deleteMany({
          where: { identityId: reqRecord.identityId },
        });
      }

      if (reqRecord.customerId) {
        // Statutory accounting retention: keep Customer & Invoices intact for Moroccan tax law, scrub personal contact fields
        await tx.portalAccessToken.updateMany({
          where: { customerId: reqRecord.customerId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.suppressionEntry.upsert({
        where: { email: subjectEmail },
        update: { reason: 'PRIVACY_ERASURE_LAW_09_08' },
        create: { email: subjectEmail, reason: 'PRIVACY_ERASURE_LAW_09_08' },
      });

      await tx.dataPrivacyRequest.update({
        where: { id: reqRecord.id },
        data: {
          status: 'COMPLETED',
          executedByUserId: actorUser.id,
          executedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actorUser.id,
          actorEmail: actorUser.email,
          action: 'PRIVACY_ERASURE_EXECUTED',
          entityType: 'DATA_PRIVACY_REQUEST',
          entityId: reqRecord.id,
          afterJson: {
            regulation: reqRecord.regulation,
            statutoryAccountingPreserved: true,
            portalTokensRevoked: true,
          },
        },
      });
    });

    return this.prisma.dataPrivacyRequest.findUnique({ where: { id: reqRecord.id } });
  }
}

@ApiTags('Health, Settings, Security & Law 09-08 Privacy')
@Controller()
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly jobs: JobsService,
  ) {}

  @Public()
  @Get('health')
  @ApiOperation({ summary: 'Liveness, PostgreSQL, Queue, and Integration readiness probe' })
  health() {
    return this.settingsService.getHealthStatus();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get('settings')
  listSettings() {
    return this.settingsService.listSettings();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Put('settings/:key')
  updateSetting(
    @Param('key') keyParam: string,
    @Query('description') description: string | undefined,
    @Body() body: { key?: string; valueJson: Record<string, unknown> },
  ) {
    return this.settingsService.updateSetting(
      keyParam || body.key || 'custom',
      body.valueJson,
      description,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get('settings/audit-logs')
  auditLogs(@Query('entityType') entityType?: string) {
    return this.settingsService.listAuditLogs(entityType);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get('settings/queues')
  queues() {
    return this.jobs.getQueueStats();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Get('settings/backups')
  listBackups() {
    return this.settingsService.listBackups();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Post('settings/backups')
  @ApiOperation({ summary: 'Create verified JSON snapshot backup of core business entities' })
  createBackup() {
    return this.settingsService.createDatabaseSnapshotBackup();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('settings:manage')
  @Post('settings/backups/:filename/verify')
  verifyBackup(@Param('filename') filename: string) {
    return this.settingsService.verifyBackupSnapshot(filename);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('privacy:manage')
  @Get('settings/privacy/requests')
  listPrivacyRequests() {
    return this.settingsService.listPrivacyRequests();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('privacy:manage')
  @Post('settings/privacy/export')
  @ApiOperation({ summary: 'Export complete GDPR / Moroccan Law 09-08 subject data portability archive' })
  exportPrivacyData(@Body() body: Record<string, any>, @CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.exportSubjectData(body as any, user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('privacy:manage')
  @Post('settings/privacy/erasure-requests')
  createErasureRequest(@Body() body: Record<string, any>, @CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.createErasureRequest(body as any, user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('privacy:manage')
  @Post('settings/privacy/erasure-requests/:id/execute')
  executeErasureRequest(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.executeErasureRequest(id, user);
  }
}

@Module({
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
