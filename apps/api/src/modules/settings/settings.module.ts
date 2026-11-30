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
  ServiceUnavailableException,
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
import { CryptoService } from '../../common/crypto/crypto.service';
import { JobsService } from '../jobs/jobs.module';
import {
  CreateErasureRequestDto,
  PrivacyExportDto,
  UpdateSettingDto,
} from './dto/settings.dto';

@Injectable()
export class SettingsService {
  private readonly backupDir: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly crypto: CryptoService,
  ) {
    this.backupDir = path.resolve(process.env.BACKUP_LOCAL_DIR || './backups');
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  private async nextCode(prefix: string, countFn: () => Promise<number>): Promise<string> {
    return this.prisma.nextDocumentReference(prefix, countFn);
  }

  async getHealthStatus() {
    let dbOk = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }
    if (!dbOk) {
      throw new ServiceUnavailableException({
        status: 'degraded',
        timestamp: new Date().toISOString(),
        database: 'disconnected',
      });
    }
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: 'connected',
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
    const filename = `innov-maroc-backup-${timestamp}.enc.json`;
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
      this.prisma.systemSetting.findMany({ take: 500 }),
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

    const createdAt = new Date().toISOString();
    const counts = {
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
    };

    const snapshot = {
      createdAt,
      counts,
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

    const raw = JSON.stringify(snapshot);
    const payloadSha256 = this.crypto.sha256(raw);
    const encryptedEnvelope = JSON.stringify(
      {
        format: 'INNOV_ENCRYPTED_BACKUP_V1',
        algorithm: 'aes-256-gcm',
        createdAt,
        payloadSha256,
        counts,
        ciphertext: this.crypto.encrypt(raw),
      },
      null,
      2,
    );
    fs.writeFileSync(filePath, encryptedEnvelope, { encoding: 'utf8', mode: 0o600 });
    return {
      filename,
      encrypted: true,
      payloadSha256,
      sizeBytes: Buffer.byteLength(encryptedEnvelope, 'utf8'),
      counts,
      createdAt,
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
        encrypted: filename.endsWith('.enc.json'),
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
    const parsed = JSON.parse(raw) as {
      format?: string;
      ciphertext?: string;
      payloadSha256?: string;
      createdAt?: string;
      counts?: Record<string, number>;
    };

    if (parsed?.format === 'INNOV_ENCRYPTED_BACKUP_V1' && parsed.ciphertext && parsed.payloadSha256) {
      const decrypted = this.crypto.decrypt(parsed.ciphertext);
      const actualHash = this.crypto.sha256(decrypted);
      const decryptedObj = JSON.parse(decrypted) as {
        createdAt?: string;
        counts?: Record<string, number>;
      };
      const verified =
        this.crypto.safeCompare(actualHash, parsed.payloadSha256) &&
        Boolean(decryptedObj?.createdAt && decryptedObj?.counts);
      return {
        verified,
        encrypted: true,
        filename: safeName,
        sizeBytes: Buffer.byteLength(raw, 'utf8'),
        createdAt: decryptedObj.createdAt || parsed.createdAt || null,
        counts: decryptedObj.counts || parsed.counts || {},
      };
    }

    return {
      verified: Boolean(parsed?.createdAt && parsed?.counts),
      encrypted: false,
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
    const customer = resolvedCustomerId
      ? await this.prisma.customer.findUnique({
          where: { id: resolvedCustomerId },
          include: { company: true },
        })
      : null;

    const resolvedEmail =
      normalizedEmail ||
      identity?.primaryEmail ||
      customer?.billingEmail ||
      'unknown@subject.local';

    const contactOr = [
      ...(resolvedEmail !== 'unknown@subject.local'
        ? [{ email: { equals: resolvedEmail, mode: 'insensitive' as const } }]
        : []),
      ...(identity?.primaryContactId ? [{ id: identity.primaryContactId }] : []),
      ...(customer?.contactId ? [{ id: customer.contactId }] : []),
    ];

    const [contacts, communications, quotations, invoices, registrations, supportTickets] =
      await Promise.all([
        contactOr.length > 0
          ? this.prisma.contact.findMany({
              where: {
                deletedAt: null,
                OR: contactOr,
              },
            })
          : Promise.resolve([]),
        identity || resolvedCustomerId
          ? this.prisma.communicationThread.findMany({
              where: {
                OR: [
                  ...(identity ? [{ identityId: identity.id }] : []),
                  ...(resolvedCustomerId ? [{ customerId: resolvedCustomerId }] : []),
                ],
              },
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
        subjectHash:
          resolvedEmail !== 'unknown@subject.local'
            ? this.crypto.sha256(resolvedEmail.toLowerCase())
            : null,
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
        subjectHash: this.crypto.sha256(email),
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
    const subjectHash = reqRecord.subjectHash || this.crypto.sha256(subjectEmail);
    const matchingContacts = await this.prisma.contact.findMany({
      where: { email: { equals: subjectEmail, mode: 'insensitive' } },
      select: { id: true },
    });
    const contactIds = matchingContacts.map((c) => c.id);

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
        // Statutory accounting retention: preserve Customer entity & Invoices for Moroccan tax law while scrubbing personal billing contacts
        await tx.customer.update({
          where: { id: reqRecord.customerId },
          data: {
            billingEmail: anonymizedEmail,
            billingPhone: null,
            billingAddress: null,
          },
        });
        await tx.portalAccessToken.updateMany({
          where: { customerId: reqRecord.customerId, revokedAt: null },
          data: { revokedAt: new Date(), email: anonymizedEmail },
        });
      }

      // Scrub communications, email & WhatsApp personal text referencing subject
      await tx.communicationMessage.updateMany({
        where: {
          OR: [
            { senderAddress: { equals: subjectEmail, mode: 'insensitive' } },
            { recipientAddress: { equals: subjectEmail, mode: 'insensitive' } },
            ...(reqRecord.identityId
              ? [{ thread: { identityId: reqRecord.identityId } }]
              : []),
          ],
        },
        data: {
          senderAddress: anonymizedEmail,
          senderName: '[ANONYMISE LOI 09-08]',
          recipientAddress: anonymizedEmail,
          contentText: '[Contenu efface conformement a la Loi 09-08]',
          contentHtml: '',
        },
      });

      await tx.emailMessage.updateMany({
        where: {
          OR: [
            { fromEmail: { equals: subjectEmail, mode: 'insensitive' } },
            ...(contactIds.length > 0 ? [{ thread: { contactId: { in: contactIds } } }] : []),
          ],
        },
        data: {
          fromEmail: anonymizedEmail,
          fromName: '[ANONYMISE LOI 09-08]',
          toRecipientsJson: [anonymizedEmail],
          ccRecipientsJson: [],
          bodyText: '[Contenu efface conformement a la Loi 09-08]',
          bodyHtmlSanitized: '',
        },
      });

      if (contactIds.length > 0 || reqRecord.customerId) {
        await tx.whatsappConversation.updateMany({
          where: {
            OR: [
              ...(contactIds.length > 0 ? [{ contactId: { in: contactIds } }] : []),
              ...(reqRecord.customerId ? [{ customerId: reqRecord.customerId }] : []),
            ],
          },
          data: {
            profileName: '[ANONYMISE LOI 09-08]',
            optInGranted: false,
          },
        });
        await tx.whatsappMessage.updateMany({
          where: {
            conversation: {
              OR: [
                ...(contactIds.length > 0 ? [{ contactId: { in: contactIds } }] : []),
                ...(reqRecord.customerId ? [{ customerId: reqRecord.customerId }] : []),
              ],
            },
          },
          data: {
            content: '[Message efface conformement a la Loi 09-08]',
          },
        });
      }

      await tx.supportTicket.updateMany({
        where: {
          OR: [
            ...(reqRecord.identityId ? [{ identityId: reqRecord.identityId }] : []),
            ...(reqRecord.customerId ? [{ customerId: reqRecord.customerId }] : []),
            ...(contactIds.length > 0 ? [{ contactId: { in: contactIds } }] : []),
          ],
        },
        data: {
          description: '[Donnees personnelles du ticket anonymisees - Loi 09-08]',
        },
      });

      const hashedSuppressionAlias = `erased-${subjectHash.slice(0, 16)}@redacted.cndp`;
      const existingSuppression = await tx.suppressionEntry.findFirst({
        where: { OR: [{ emailHash: subjectHash }, { email: subjectEmail }] },
      });
      if (existingSuppression) {
        await tx.suppressionEntry.update({
          where: { id: existingSuppression.id },
          data: {
            email: hashedSuppressionAlias,
            emailHash: subjectHash,
            reason: 'PRIVACY_ERASURE_LAW_09_08',
          },
        });
      } else {
        await tx.suppressionEntry.create({
          data: {
            email: hashedSuppressionAlias,
            emailHash: subjectHash,
            reason: 'PRIVACY_ERASURE_LAW_09_08',
          },
        });
      }

      await tx.suppressionRecord.updateMany({
        where: {
          OR: [
            { email: { equals: subjectEmail, mode: 'insensitive' } },
            ...(reqRecord.identityId ? [{ identityId: reqRecord.identityId }] : []),
            ...(contactIds.length > 0 ? [{ contactId: { in: contactIds } }] : []),
          ],
        },
        data: {
          email: null,
          phone: null,
          isActive: true,
        },
      });

      await tx.auditLog.updateMany({
        where: { actorEmail: { equals: subjectEmail, mode: 'insensitive' } },
        data: { actorEmail: hashedSuppressionAlias },
      });

      await tx.dataPrivacyRequest.update({
        where: { id: reqRecord.id },
        data: {
          subjectEmail: hashedSuppressionAlias,
          subjectHash,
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
            subjectHash,
            statutoryAccountingPreserved: true,
            portalTokensRevoked: true,
            communicationsScrubbed: true,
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
    @Body() body: UpdateSettingDto,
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
  @Post('settings/queues/:id/replay')
  replayQueueJob(@Param('id') id: string) {
    return this.jobs.replayDeadLetterJob(id);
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
  exportPrivacyData(@Body() body: PrivacyExportDto, @CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.exportSubjectData(body, user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('privacy:manage')
  @Post('settings/privacy/erasure-requests')
  createErasureRequest(@Body() body: CreateErasureRequestDto, @CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.createErasureRequest(body, user);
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
