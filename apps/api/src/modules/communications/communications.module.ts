import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ActivityType,
  ApprovalStatus,
  AutomationTriggerType,
  EmailLifecycleStatus,
  IntegrationConnectionState,
  MessageDirection,
  PriorityLevel,
  Prisma,
  TaskType,
  WhatsappConversationState,
  WhatsappDeliveryStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { CrmModule, CrmService } from '../crm/crm.module';
import { AiModule, AiOrchestratorService } from '../ai/ai.module';
import { AutomationsModule, AutomationsService } from '../automations/automations.module';
import {
  LifecycleModule,
  IdentityService,
  FollowUpService,
} from '../lifecycle/lifecycle.module';
import { RealtimeGateway } from '../realtime/realtime.module';
import {
  AddWhatsappNoteDto,
  ApproveEmailDraftDto,
  ComposeOutlookDto,
  CreateWhatsappTemplateDto,
  IngestOutlookDto,
  IngestWhatsappDto,
  RegisterMailboxDto,
  RegisterWhatsappAccountDto,
  SendWhatsappDto,
  TakeoverWhatsappDto,
  UpdateOutlookThreadDto,
  UpdateWhatsappConversationDto,
  WhatsappReceiptDto,
} from './dto/communications.dto';

const ALLOWED_SAFE_HTML_TAGS = new Set([
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'a',
  'blockquote', 'pre', 'code', 'div', 'span', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'hr',
]);

@Injectable()
export class CommunicationsService {
  private readonly logger = new Logger(CommunicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crm: CrmService,
    private readonly ai: AiOrchestratorService,
    private readonly automations: AutomationsService,
    private readonly identityService: IdentityService,
    private readonly followUpService: FollowUpService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly crypto?: CryptoService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private async getValidGraphToken(mailbox: {
    id: string;
    tenantId: string | null;
    encryptedAccessToken: string | null;
    encryptedRefreshToken: string | null;
    tokenExpiresAt: Date | null;
  }): Promise<string> {
    if (!this.crypto || !mailbox.encryptedAccessToken) {
      throw new UnauthorizedException('Microsoft Graph access token unavailable');
    }

    const needsRefresh =
      mailbox.tokenExpiresAt &&
      mailbox.tokenExpiresAt.getTime() < Date.now() + 60_000 &&
      Boolean(mailbox.encryptedRefreshToken);

    if (!needsRefresh) {
      return this.crypto.decrypt(mailbox.encryptedAccessToken);
    }

    const clientId = this.config?.get<string>('MS_GRAPH_CLIENT_ID');
    const clientSecret = this.config?.get<string>('MS_GRAPH_CLIENT_SECRET');
    const tenant = mailbox.tenantId || this.config?.get<string>('MS_GRAPH_TENANT_ID') || 'common';
    if (!clientId || !clientSecret || !mailbox.encryptedRefreshToken) {
      throw new UnauthorizedException('Microsoft Graph token expired and cannot be refreshed');
    }

    const refreshToken = this.crypto.decrypt(mailbox.encryptedRefreshToken);
    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      scope: 'offline_access User.Read Mail.ReadWrite Mail.Send',
    });

    const resp = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.access_token) {
      await this.prisma.emailAccount.update({
        where: { id: mailbox.id },
        data: {
          connectionState: IntegrationConnectionState.AUTHENTICATION_REQUIRED,
          lastError: `Token refresh failed (${resp.status})`,
        },
      });
      throw new UnauthorizedException('Microsoft Graph token refresh failed; re-authorize OAuth');
    }

    const newAccess = String(data.access_token);
    await this.prisma.emailAccount.update({
      where: { id: mailbox.id },
      data: {
        encryptedAccessToken: this.crypto.encrypt(newAccess),
        ...(data.refresh_token
          ? { encryptedRefreshToken: this.crypto.encrypt(String(data.refresh_token)) }
          : {}),
        tokenExpiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000),
        connectionState: IntegrationConnectionState.CONNECTED,
        lastError: null,
      },
    });
    return newAccess;
  }

  private async dispatchGraphMail(opts: {
    mailbox: {
      id: string;
      tenantId: string | null;
      encryptedAccessToken: string | null;
      encryptedRefreshToken: string | null;
      tokenExpiresAt: Date | null;
    };
    toRecipients: string[];
    ccRecipients?: string[];
    subject: string;
    bodyText: string;
  }): Promise<void> {
    const token = await this.getValidGraphToken(opts.mailbox);
    const resp = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          subject: opts.subject,
          body: { contentType: 'Text', content: opts.bodyText },
          toRecipients: opts.toRecipients.map((address) => ({ emailAddress: { address } })),
          ...(opts.ccRecipients?.length
            ? { ccRecipients: opts.ccRecipients.map((address) => ({ emailAddress: { address } })) }
            : {}),
        },
        saveToSentItems: true,
      }),
    });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new BadRequestException(
        `Microsoft Graph sendMail failed (${resp.status}): ${errBody.slice(0, 180)}`,
      );
    }
  }

  private canAccessAllMailboxes(user?: AuthenticatedUser): boolean {
    if (!user) return true;
    return (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('settings:manage')
    );
  }

  private assertMailboxAccess(
    mailbox: { mailboxType?: string | null; userId?: string | null },
    user?: AuthenticatedUser,
  ): void {
    if (!user || this.canAccessAllMailboxes(user)) return;
    if (mailbox.mailboxType === 'EMPLOYEE' && mailbox.userId && mailbox.userId !== user.id) {
      throw new ForbiddenException('Access restricted to the assigned employee mailbox owner');
    }
  }

  private sanitizeHtml(raw: string): string {
    if (!raw) return '';
    // Strip executable blocks first including nested/malformed script, style, svg, iframe, object
    let cleaned = raw
      .replace(/<\s*(script|style|iframe|object|embed|applet|form|svg|math|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|style|iframe|object|embed|applet|form|svg|math|meta|link|base)[^>]*\/?>/gi, '');

    // Keep only allowlisted formatting tags and sanitize hrefs; strip all event handlers and other attributes
    cleaned = cleaned.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (match, rawTag: string, attrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_SAFE_HTML_TAGS.has(tag)) {
        return '';
      }
      if (match.startsWith('</')) {
        return `</${tag}>`;
      }
      if (tag === 'a') {
        const hrefMatch = attrs.match(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const href = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
        const safeHref = /^(https?:|mailto:|tel:)/i.test(href) ? href.replace(/"/g, '&quot;') : '#';
        return `<a href="${safeHref}" rel="noopener noreferrer" target="_blank">`;
      }
      return tag === 'br' || tag === 'hr' ? `<${tag}>` : `<${tag}>`;
    });

    return cleaned.trim();
  }

  private stripReplyPrefix(subject: string): string {
    return subject.replace(/^(re|tr|fw|fwd)\s*:\s*/gi, '').trim();
  }

  private async ensureCommAccount(channel: 'EMAIL' | 'WHATSAPP', addressOrPhone: string) {
    const accountKey = channel === 'EMAIL' ? 'OUTLOOK_SHARED' : 'WHATSAPP_OFFICIAL';
    return this.prisma.communicationAccount.upsert({
      where: { accountKey },
      update: { lastSyncedAt: new Date() },
      create: {
        accountKey,
        channel,
        provider: channel === 'EMAIL' ? 'MICROSOFT_GRAPH' : 'WHATSAPP_CLOUD',
        displayName:
          channel === 'EMAIL'
            ? 'Boite Unifiee Outlook INNOV MAROC'
            : 'WhatsApp Business INNOV MAROC',
        addressOrPhone,
        connectionState: IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
      },
    });
  }

  async getUnifiedInboxSummary(
    filters?: {
      mailboxId?: string;
      folder?: string;
      assignedEmployeeId?: string;
      whatsappAccountId?: string;
    },
    user?: AuthenticatedUser,
  ) {
    const fullAccess = this.canAccessAllMailboxes(user);
    const mailboxAccessFilter =
      !fullAccess && user
        ? { OR: [{ mailboxType: { not: 'EMPLOYEE' } }, { userId: user.id }, { userId: null }] }
        : {};
    const threadAccessFilter =
      !fullAccess && user
        ? {
            emailAccount: {
              OR: [{ mailboxType: { not: 'EMPLOYEE' } }, { userId: user.id }, { userId: null }],
            },
          }
        : {};

    const [emailAccounts, whatsappAccounts, outlookThreads, waConversations, unifiedThreads] =
      await Promise.all([
        this.prisma.emailAccount.findMany({
          where: mailboxAccessFilter,
          select: {
            id: true,
            emailAddress: true,
            displayName: true,
            mailboxType: true,
            provider: true,
            tenantId: true,
            userId: true,
            departmentId: true,
            connectionState: true,
            lastSyncedAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { emailAddress: 'asc' },
        }),
        this.prisma.whatsappAccount.findMany({
          select: {
            id: true,
            phoneNumberId: true,
            displayPhoneNumber: true,
            businessName: true,
            wabaId: true,
            connectionState: true,
            createdAt: true,
            updatedAt: true,
            templates: true,
          },
          orderBy: { displayPhoneNumber: 'asc' },
        }),
        this.prisma.emailThread.findMany({
          where: {
            ...threadAccessFilter,
            ...(filters?.mailboxId ? { emailAccountId: filters.mailboxId } : {}),
            ...(filters?.folder ? { folder: filters.folder } : {}),
            ...(filters?.assignedEmployeeId
              ? { assignedEmployeeId: filters.assignedEmployeeId }
              : {}),
          },
          include: {
            emailAccount: {
              select: { id: true, emailAddress: true, displayName: true, mailboxType: true, connectionState: true },
            },
            contact: { select: { id: true, fullName: true, email: true } },
            customer: { select: { id: true, customerCode: true, displayName: true } },
            lead: { select: { id: true, reference: true, status: true } },
            messages: { include: { attachments: true }, orderBy: { receivedAt: 'desc' }, take: 8 },
          },
          orderBy: { lastMessageAt: 'desc' },
          take: 50,
        }),
        this.prisma.whatsappConversation.findMany({
          where: {
            ...(filters?.whatsappAccountId ? { whatsappAccountId: filters.whatsappAccountId } : {}),
            ...(filters?.assignedEmployeeId ? { assignedToId: filters.assignedEmployeeId } : {}),
          },
          include: {
            whatsappAccount: { select: { id: true, displayPhoneNumber: true, businessName: true, connectionState: true } },
            contact: { select: { id: true, fullName: true, phone: true } },
            customer: { select: { id: true, customerCode: true, displayName: true } },
            lead: { select: { id: true, reference: true, status: true } },
            assignedTo: { select: { id: true, firstName: true, lastName: true } },
            messages: { orderBy: { createdAt: 'desc' }, take: 12 },
            internalNotes: { orderBy: { createdAt: 'desc' }, take: 5 },
          },
          orderBy: { lastMessageAt: 'desc' },
          take: 50,
        }),
        this.prisma.communicationThread.findMany({
          include: {
            identity: { select: { id: true, reference: true, displayName: true } },
            messages: { orderBy: { occurredAt: 'desc' }, take: 3 },
          },
          orderBy: { lastMessageAt: 'desc' },
          take: 50,
        }),
      ]);

    return {
      emailAccounts,
      whatsappAccounts,
      outlookThreads,
      whatsappConversations: waConversations,
      unifiedThreads,
    };
  }

  // --- Outlook Multi-Mailbox Architecture (Microsoft Graph) ---

  async listOutlookMailboxes(user?: AuthenticatedUser) {
    const fullAccess = this.canAccessAllMailboxes(user);
    return this.prisma.emailAccount.findMany({
      where:
        !fullAccess && user
          ? { OR: [{ mailboxType: { not: 'EMPLOYEE' } }, { userId: user.id }, { userId: null }] }
          : undefined,
      select: {
        id: true,
        emailAddress: true,
        displayName: true,
        mailboxType: true,
        provider: true,
        tenantId: true,
        userId: true,
        departmentId: true,
        connectionState: true,
        lastSyncedAt: true,
        createdAt: true,
        updatedAt: true,
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        _count: { select: { threads: true } },
      },
      orderBy: { emailAddress: 'asc' },
    });
  }

  async registerOutlookMailbox(input: {
    emailAddress: string;
    displayName: string;
    mailboxType?: 'COMPANY' | 'SHARED' | 'EMPLOYEE';
    userId?: string;
    departmentId?: string;
    tenantId?: string;
  }) {
    const emailAddress = input.emailAddress?.trim().toLowerCase();
    if (!emailAddress || !emailAddress.includes('@')) {
      throw new BadRequestException('Valid mailbox emailAddress is required');
    }
    const graphConfigured = Boolean(
      process.env.MS_GRAPH_CLIENT_ID && process.env.MS_GRAPH_CLIENT_SECRET,
    );
    return this.prisma.emailAccount.upsert({
      where: { emailAddress },
      update: {
        displayName: input.displayName?.trim() || emailAddress,
        mailboxType: input.mailboxType || 'SHARED',
        isSharedInbox: (input.mailboxType || 'SHARED') !== 'EMPLOYEE',
        userId: input.userId || null,
        departmentId: input.departmentId || null,
        tenantId: input.tenantId || null,
      },
      create: {
        emailAddress,
        displayName: input.displayName?.trim() || emailAddress,
        mailboxType: input.mailboxType || 'SHARED',
        isSharedInbox: (input.mailboxType || 'SHARED') !== 'EMPLOYEE',
        userId: input.userId || null,
        departmentId: input.departmentId || null,
        tenantId: input.tenantId || null,
        connectionState: graphConfigured
          ? IntegrationConnectionState.AUTHENTICATION_REQUIRED
          : IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
      },
    });
  }

  async updateOutlookThreadMetadata(
    threadId: string,
    input: {
      folder?: 'INBOX' | 'SENT' | 'DRAFTS' | 'ARCHIVE';
      categories?: string[];
      assignedEmployeeId?: string | null;
    },
    user?: AuthenticatedUser,
  ) {
    const thread = await this.prisma.emailThread.findUnique({
      where: { id: threadId },
      include: { emailAccount: { select: { mailboxType: true, userId: true } } },
    });
    if (!thread) throw new NotFoundException('Outlook thread not found');
    this.assertMailboxAccess(thread.emailAccount, user);
    return this.prisma.emailThread.update({
      where: { id: threadId },
      data: {
        ...(input.folder ? { folder: input.folder } : {}),
        ...(input.categories ? { categoriesJson: input.categories } : {}),
        ...(input.assignedEmployeeId !== undefined
          ? { assignedEmployeeId: input.assignedEmployeeId }
          : {}),
      },
    });
  }

  async composeOrReplyOutlookEmail(
    input: {
      mailboxId?: string;
      threadId?: string;
      forwardFromMessageId?: string;
      toEmail: string;
      ccEmails?: string[];
      subject: string;
      bodyText: string;
      saveAsDraft?: boolean;
    },
    user: AuthenticatedUser,
  ) {
    const toEmail = input.toEmail?.trim().toLowerCase();
    if (!toEmail || !input.subject?.trim()) {
      throw new BadRequestException('toEmail and subject are required');
    }

    let mailbox = input.mailboxId
      ? await this.prisma.emailAccount.findUnique({ where: { id: input.mailboxId } })
      : await this.prisma.emailAccount.findFirst({ orderBy: { createdAt: 'asc' } });

    if (!mailbox) {
      mailbox = await this.registerOutlookMailbox({
        emailAddress: 'contact@innov-maroc.com',
        displayName: 'Boite Unifiee INNOV MAROC',
        mailboxType: 'SHARED',
      });
    }
    this.assertMailboxAccess(mailbox, user);

    const hasOffer = this.ai.containsCommercialCommitment(input.bodyText || '');
    const canApproveOffer =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('communications:approve_offer');

    if (hasOffer && !input.saveAsDraft && !canApproveOffer) {
      throw new ForbiddenException(
        'Commercial offers require communications:approve_offer permission before sending',
      );
    }

    const resolvedIdentity = await this.identityService.resolveOrCreateIdentity({
      email: toEmail,
      channel: 'EMAIL',
      isMarketingOnly: false,
    });

    const existingThread = input.threadId
      ? await this.prisma.emailThread.findUnique({ where: { id: input.threadId } })
      : null;

    let bodyFinal = input.bodyText || '';
    if (input.forwardFromMessageId) {
      const orig = await this.prisma.emailMessage.findUnique({
        where: { id: input.forwardFromMessageId },
      });
      if (orig) {
        bodyFinal = `${bodyFinal}\n\n--- Message transfere ---\nDe: ${orig.fromEmail}\nObjet: ${orig.subject}\n\n${orig.bodyText}`;
      }
    }

    const graphConnected =
      !input.saveAsDraft &&
      mailbox.connectionState === IntegrationConnectionState.CONNECTED &&
      Boolean(mailbox.encryptedAccessToken);

    if (graphConnected) {
      await this.dispatchGraphMail({
        mailbox,
        toRecipients: [toEmail],
        ccRecipients: input.ccEmails || [],
        subject: input.subject.trim(),
        bodyText: bodyFinal,
      });
    }

    const { thread, message } = await this.prisma.$transaction(async (tx) => {
      const savedThread = !existingThread
        ? await tx.emailThread.create({
            data: {
              emailAccountId: mailbox.id,
              graphConversationId: `outbound-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
              subject: input.subject.trim(),
              snippet: bodyFinal.slice(0, 180),
              folder: graphConnected ? 'SENT' : 'DRAFTS',
              lifecycleStatus: graphConnected
                ? EmailLifecycleStatus.SENT
                : EmailLifecycleStatus.AI_DRAFT_READY,
              assignedEmployeeId: user.id,
              contactId: resolvedIdentity.contact?.id || null,
              customerId: resolvedIdentity.customerId,
              isAnswered: graphConnected,
            },
          })
        : await tx.emailThread.update({
            where: { id: existingThread.id },
            data: {
              snippet: bodyFinal.slice(0, 180),
              folder: graphConnected ? 'SENT' : existingThread.folder,
              lifecycleStatus: graphConnected
                ? EmailLifecycleStatus.WAITING_FOR_CUSTOMER
                : EmailLifecycleStatus.APPROVED,
              isAnswered: graphConnected,
              lastMessageAt: new Date(),
            },
          });

      const savedMessage = await tx.emailMessage.create({
        data: {
          threadId: savedThread.id,
          direction: graphConnected ? MessageDirection.OUTBOUND : MessageDirection.DRAFT,
          folder: graphConnected ? 'SENT' : 'DRAFTS',
          fromEmail: mailbox.emailAddress,
          fromName: mailbox.displayName,
          toRecipientsJson: [toEmail],
          ccRecipientsJson: input.ccEmails || [],
          subject: input.subject.trim(),
          bodyText: bodyFinal,
          isRead: true,
          isDraft: !graphConnected,
          containsOffer: hasOffer,
          approvalStatus: input.saveAsDraft ? ApprovalStatus.PENDING_APPROVAL : ApprovalStatus.APPROVED,
          approvedById: input.saveAsDraft ? null : user.id,
          approvedAt: input.saveAsDraft ? null : new Date(),
          sentAt: graphConnected ? new Date() : null,
        },
      });

      return { thread: savedThread, message: savedMessage };
    });

    return {
      thread,
      message,
      dispatchedViaGraph: graphConnected,
      statusNote: graphConnected
        ? 'Message transmitted via Microsoft Graph'
        : input.saveAsDraft
          ? 'Saved in mailbox DRAFTS folder'
          : 'Approved and stored in DRAFTS/OUTBOX; connect Microsoft 365 OAuth token to transmit over Graph API',
    };
  }

  async syncMailboxDelta(mailboxId: string, user?: AuthenticatedUser) {
    const mailbox = await this.prisma.emailAccount.findUnique({ where: { id: mailboxId } });
    if (!mailbox) throw new NotFoundException('Mailbox not found');
    this.assertMailboxAccess(mailbox, user);

    if (!mailbox.encryptedAccessToken) {
      return {
        mailboxId: mailbox.id,
        emailAddress: mailbox.emailAddress,
        synced: false,
        connectionState: mailbox.connectionState,
        deltaLink: mailbox.deltaLink,
        message:
          'Microsoft Graph OAuth 2.0 token not yet authorized for this mailbox. Authorize via /api/v1/integrations/microsoft-graph/oauth-url.',
      };
    }

    const token = await this.getValidGraphToken(mailbox);
    const deltaUrl =
      mailbox.deltaLink ||
      'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$top=20';

    const resp = await fetch(deltaUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const deltaJson: any = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      await this.prisma.emailAccount.update({
        where: { id: mailbox.id },
        data: {
          connectionState: IntegrationConnectionState.SYNCHRONIZATION_ERROR,
          lastError: `Delta sync HTTP ${resp.status}`,
        },
      });
      throw new BadRequestException(`Microsoft Graph delta sync failed (${resp.status})`);
    }

    const rawMessages = Array.isArray(deltaJson?.value) ? deltaJson.value : [];
    let ingestedCount = 0;
    let skippedCount = 0;
    for (const item of rawMessages) {
      const graphMessageId = item?.id ? String(item.id) : '';
      const fromAddress = item?.from?.emailAddress?.address
        ? String(item.from.emailAddress.address).trim().toLowerCase()
        : '';
      if (!graphMessageId || !fromAddress || fromAddress === mailbox.emailAddress.toLowerCase()) {
        skippedCount++;
        continue;
      }
      const isHtml = String(item?.body?.contentType || '').toLowerCase() === 'html';
      const bodyRaw = String(item?.body?.content || item?.bodyPreview || '');
      const bodyText = isHtml
        ? String(item?.bodyPreview || bodyRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
        : bodyRaw;
      const res = await this.ingestInboundOutlookEmail({
        mailboxEmail: mailbox.emailAddress,
        graphMessageId,
        graphConversationId: item?.conversationId ? String(item.conversationId) : undefined,
        fromEmail: fromAddress,
        fromName: item?.from?.emailAddress?.name ? String(item.from.emailAddress.name) : undefined,
        subject: String(item?.subject || '(Sans objet)'),
        bodyText,
        bodyHtml: isHtml ? bodyRaw : undefined,
      }).catch((err) => {
        this.logger.warn(`Delta ingest skipped for message ${graphMessageId}: ${(err as Error).message}`);
        return null;
      });
      if (res && !res.deduplicated) ingestedCount++;
    }

    const newDeltaLink = deltaJson?.['@odata.deltaLink'] || deltaJson?.['@odata.nextLink'] || mailbox.deltaLink;
    const updated = await this.prisma.emailAccount.update({
      where: { id: mailbox.id },
      data: {
        lastSyncedAt: new Date(),
        deltaLink: newDeltaLink ? String(newDeltaLink) : null,
        connectionState: IntegrationConnectionState.CONNECTED,
        lastError: null,
      },
    });
    return {
      mailboxId: updated.id,
      emailAddress: updated.emailAddress,
      synced: true,
      fetchedCount: rawMessages.length,
      ingestedCount,
      skippedCount,
      connectionState: updated.connectionState,
      lastSyncedAt: updated.lastSyncedAt,
    };
  }

  /**
   * Section 5: Email AI Agent & Central Communication Intelligence
   * - Matches existing CustomerIdentity / Contact / Customer / Thread (never treats every email as a new lead!)
   * - Tracks full EmailLifecycleStatus (RECEIVED -> ... -> AI_DRAFT_READY -> PENDING_APPROVAL / CUSTOMER_REPLIED / ESCALATED)
   * - Stops active scheduled follow-ups immediately when customer replies or declines!
   */
  async ingestInboundOutlookEmail(input: {
    mailboxEmail?: string;
    graphMessageId: string;
    graphConversationId?: string;
    fromEmail: string;
    fromName?: string;
    subject: string;
    bodyText: string;
    bodyHtml?: string;
    simulateAiUnavailable?: boolean;
  }) {
    const existingMsg = await this.prisma.emailMessage.findUnique({
      where: { graphMessageId: input.graphMessageId },
    });
    if (existingMsg) {
      return { deduplicated: true, messageId: existingMsg.id, threadId: existingMsg.threadId };
    }

    const mailboxAddress = (input.mailboxEmail || 'contact@innov-maroc.com').toLowerCase();
    const account = await this.prisma.emailAccount.upsert({
      where: { emailAddress: mailboxAddress },
      update: { lastSyncedAt: new Date() },
      create: {
        emailAddress: mailboxAddress,
        displayName: 'Boite Unifiee INNOV MAROC',
        connectionState: process.env.MS_GRAPH_CLIENT_ID
          ? IntegrationConnectionState.AUTHENTICATION_REQUIRED
          : IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
      },
    });

    const senderEmail = input.fromEmail.trim().toLowerCase();

    // Resolve Unified Customer Identity first
    const resolvedIdentity = await this.identityService.resolveOrCreateIdentity({
      email: senderEmail,
      contactName: input.fromName || senderEmail.split('@')[0],
      channel: 'EMAIL',
      isMarketingOnly: false,
    });

    let contact = resolvedIdentity.contact;
    let lead = await this.prisma.lead.findFirst({
      where: {
        email: { equals: senderEmail, mode: 'insensitive' },
        deletedAt: null,
        status: { not: 'MERGED' },
      },
      orderBy: { createdAt: 'desc' },
    });

    const customerId = resolvedIdentity.customerId || lead?.customerId || null;

    // Detect existing thread by graphConversationId OR normalized subject for same contact/customer
    const baseSubject = this.stripReplyPrefix(input.subject);
    let existingThread = input.graphConversationId
      ? await this.prisma.emailThread.findUnique({
          where: {
            emailAccountId_graphConversationId: {
              emailAccountId: account.id,
              graphConversationId: input.graphConversationId,
            },
          },
        })
      : null;

    if (!existingThread && (contact?.id || customerId)) {
      existingThread = await this.prisma.emailThread.findFirst({
        where: {
          emailAccountId: account.id,
          OR: [
            ...(contact?.id ? [{ contactId: contact.id }] : []),
            ...(customerId ? [{ customerId }] : []),
          ],
          subject: { contains: baseSubject, mode: 'insensitive' },
        },
        orderBy: { lastMessageAt: 'desc' },
      });
    }

    const isReplyToExisting = Boolean(existingThread || /^re\s*:/i.test(input.subject.trim()));
    const openOpportunity = customerId
      ? await this.prisma.opportunity.findFirst({
          where: { customerId, status: 'OPEN', deletedAt: null },
          orderBy: { updatedAt: 'desc' },
        })
      : null;

    let aiOut: Record<string, any> = {};
    let aiDegraded = false;

    try {
      if (input.simulateAiUnavailable) {
        throw new Error('AI_PROVIDER_TEMPORARILY_UNAVAILABLE');
      }
      const aiExec = await this.ai.executeAgent('email-agent', {
        senderName: input.fromName || contact?.fullName || senderEmail.split('@')[0],
        fromEmail: senderEmail,
        subject: input.subject,
        bodyText: input.bodyText,
        channel: 'EMAIL',
      });
      aiOut = (aiExec.outputStructuredJson as Record<string, any>) || {};
    } catch (err) {
      aiDegraded = true;
      aiOut = {
        intent: 'NEEDS_HUMAN_REVIEW',
        escalateToHuman: true,
        nextAction: `Analyse manuelle requise (${(err as Error).message})`,
        threadSummary: input.bodyText.slice(0, 220),
        suggestedReply: '',
      };
    }

    // Only create a new Lead if the sender is NOT already an existing customer and has no lead yet!
    if (!customerId && !lead) {
      const created = await this.crm.createLead({
        fullName: input.fromName || contact?.fullName || senderEmail.split('@')[0],
        email: senderEmail,
        sourceCode: 'OUTLOOK',
        interestedCategoryId: aiOut.matchedCategoryId || undefined,
        interestedProgrammeId: aiOut.recommendedProgrammes?.[0]?.id || undefined,
        summaryNotes: `Email Outlook: ${input.subject}\n${input.bodyText.slice(0, 500)}`,
      });
      lead = created.lead;
      if (lead?.contactId && !contact) {
        contact = await this.prisma.contact.findUnique({
          where: { id: lead.contactId },
          include: { customer: true, company: { include: { customer: true } } },
        });
      }
    }

    const assignee =
      lead?.ownerId ||
      resolvedIdentity.identity.assignedEmployeeId ||
      (await this.prisma.user.findFirst({ where: { isActive: true, deletedAt: null } }))?.id ||
      null;

    const lifecycleStatus: EmailLifecycleStatus = aiDegraded
      ? EmailLifecycleStatus.NEEDS_HUMAN_REVIEW
      : aiOut.escalateToHuman
        ? EmailLifecycleStatus.ESCALATED
        : isReplyToExisting
          ? EmailLifecycleStatus.CUSTOMER_REPLIED
          : EmailLifecycleStatus.PENDING_APPROVAL;

    const convId =
      existingThread?.graphConversationId ||
      input.graphConversationId ||
      `conv-${input.graphMessageId}`;

    const thread = await this.prisma.emailThread.upsert({
      where: {
        emailAccountId_graphConversationId: {
          emailAccountId: account.id,
          graphConversationId: convId,
        },
      },
      update: {
        snippet: input.bodyText.slice(0, 180),
        category: aiOut.matchedCategoryName || existingThread?.category || null,
        aiIntent: aiOut.intent || null,
        aiSuggestedAction: aiOut.nextAction || null,
        aiSummary: aiOut.threadSummary || null,
        lifecycleStatus,
        assignedEmployeeId: assignee,
        relatedOpportunityId: openOpportunity?.id || null,
        relatedProgrammeId: aiOut.recommendedProgrammes?.[0]?.id || null,
        unreadCount: { increment: 1 },
        isAnswered: false,
        contactId: contact?.id || null,
        customerId,
        leadId: lead?.id || null,
        lastMessageAt: new Date(),
      },
      create: {
        emailAccountId: account.id,
        graphConversationId: convId,
        subject: input.subject,
        snippet: input.bodyText.slice(0, 180),
        category: aiOut.matchedCategoryName || null,
        aiIntent: aiOut.intent || null,
        aiSuggestedAction: aiOut.nextAction || null,
        aiSummary: aiOut.threadSummary || null,
        lifecycleStatus,
        assignedEmployeeId: assignee,
        relatedOpportunityId: openOpportunity?.id || null,
        relatedProgrammeId: aiOut.recommendedProgrammes?.[0]?.id || null,
        unreadCount: 1,
        isAnswered: false,
        contactId: contact?.id || null,
        customerId,
        leadId: lead?.id || null,
      },
    });

    const inboundMsg = await this.prisma.emailMessage.create({
      data: {
        threadId: thread.id,
        graphMessageId: input.graphMessageId,
        direction: MessageDirection.INBOUND,
        fromEmail: senderEmail,
        fromName: input.fromName || null,
        toRecipientsJson: [mailboxAddress],
        subject: input.subject,
        bodyText: input.bodyText,
        bodyHtmlSanitized: input.bodyHtml ? this.sanitizeHtml(input.bodyHtml) : '',
        isRead: false,
        isDraft: false,
        aiAnalysisJson: aiOut,
      },
    });

    let draftMsg = null;
    const draftReplyText = String(aiOut.suggestedReply || '');
    if (!aiDegraded && draftReplyText) {
      draftMsg = await this.prisma.emailMessage.create({
        data: {
          threadId: thread.id,
          direction: MessageDirection.DRAFT,
          fromEmail: mailboxAddress,
          fromName: 'INNOV MAROC',
          toRecipientsJson: [senderEmail],
          subject: input.subject.startsWith('Re:') ? input.subject : `Re: ${input.subject}`,
          bodyText: draftReplyText,
          isRead: true,
          isDraft: true,
          containsOffer: this.ai.containsCommercialCommitment(draftReplyText),
          approvalStatus: ApprovalStatus.PENDING_APPROVAL,
        },
      });
    }

    // Mirror into Central Communication Intelligence tables
    const commAccount = await this.ensureCommAccount('EMAIL', mailboxAddress);
    const commThread = await this.prisma.communicationThread.upsert({
      where: {
        communicationAccountId_externalThreadKey: {
          communicationAccountId: commAccount.id,
          externalThreadKey: convId,
        },
      },
      update: {
        status: lifecycleStatus,
        emailLifecycleStatus: lifecycleStatus,
        identityId: resolvedIdentity.identity.id,
        customerId,
        contactId: contact?.id || null,
        leadId: lead?.id || null,
        relatedOpportunityId: openOpportunity?.id || null,
        assignedEmployeeId: assignee,
        emailThreadId: thread.id,
        aiIntent: aiOut.intent || null,
        aiUrgency: aiOut.escalateToHuman ? PriorityLevel.CRITICAL : PriorityLevel.HIGH,
        aiSummary: aiOut.threadSummary || null,
        aiSuggestedAction: aiOut.nextAction || null,
        unreadCount: { increment: 1 },
        isAnswered: false,
        lastMessageAt: new Date(),
      },
      create: {
        communicationAccountId: commAccount.id,
        channel: 'EMAIL',
        externalThreadKey: convId,
        subject: input.subject,
        status: lifecycleStatus,
        emailLifecycleStatus: lifecycleStatus,
        identityId: resolvedIdentity.identity.id,
        customerId,
        contactId: contact?.id || null,
        leadId: lead?.id || null,
        relatedOpportunityId: openOpportunity?.id || null,
        assignedEmployeeId: assignee,
        emailThreadId: thread.id,
        aiIntent: aiOut.intent || null,
        aiUrgency: aiOut.escalateToHuman ? PriorityLevel.CRITICAL : PriorityLevel.HIGH,
        aiSummary: aiOut.threadSummary || null,
        aiSuggestedAction: aiOut.nextAction || null,
        unreadCount: 1,
        isAnswered: false,
        firstInboundAt: new Date(),
      },
    });

    await this.prisma.communicationMessage.create({
      data: {
        threadId: commThread.id,
        externalMessageId: `email:${input.graphMessageId}`,
        channel: 'EMAIL',
        direction: MessageDirection.INBOUND,
        senderAddress: senderEmail,
        senderName: input.fromName || null,
        recipientAddress: mailboxAddress,
        subject: input.subject,
        contentText: input.bodyText,
        contentHtml: input.bodyHtml ? this.sanitizeHtml(input.bodyHtml) : '',
        deliveryStatus: 'RECEIVED',
        aiClassificationJson: aiOut as Prisma.InputJsonValue,
        assignedEmployeeId: assignee,
        relatedOpportunityId: openOpportunity?.id || null,
      },
    });

    // Scenario 6: Stop any scheduled follow-up sequence immediately when customer replies or declines!
    const customerDeclined = /\b(pas interesse|annuler|declinons|ne plus me contacter|stop)\b/i.test(
      input.bodyText,
    );
    const stopResult = await this.followUpService.stopActiveFollowUps({
      identityId: resolvedIdentity.identity.id,
      customerId,
      leadId: lead?.id || null,
      opportunityId: openOpportunity?.id || null,
      stopReason: customerDeclined ? 'CUSTOMER_DECLINED' : 'CUSTOMER_REPLIED',
    });

    // If no existing sequence was stopped and customer did not decline, schedule follow-up tracking
    let scheduledSequenceCount = 0;
    if (stopResult.stoppedCount === 0 && !customerDeclined) {
      const seq = await this.followUpService.scheduleSequence({
        ruleCode: 'COMMERCIAL_STANDARD_SEQUENCE',
        identityId: resolvedIdentity.identity.id,
        customerId,
        leadId: lead?.id || null,
        opportunityId: openOpportunity?.id || null,
        assignedEmployeeId: assignee,
        channelOverride: 'EMAIL',
        contextSummary: `Email Outlook "${input.subject}"`,
      });
      scheduledSequenceCount = seq.scheduled;
    }

    const followUpTask = await this.prisma.task.create({
      data: {
        title: aiDegraded
          ? `Revue manuelle email Outlook (IA indisponible): ${input.subject}`
          : `Repondre email Outlook: ${input.subject}`,
        description: aiOut.nextAction || 'Verifier et approuver le brouillon IA',
        taskType: TaskType.EMAIL,
        priority:
          aiDegraded || aiOut.escalateToHuman ? PriorityLevel.CRITICAL : PriorityLevel.HIGH,
        assigneeId: assignee,
        dueAt: new Date(Date.now() + 12 * 3600 * 1000),
        leadId: lead?.id || null,
        customerId,
        contactId: contact?.id || null,
      },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.EMAIL_IN,
        summary: `Inbound email "${input.subject}" (${lifecycleStatus})`,
        leadId: lead?.id || null,
        contactId: contact?.id || null,
        customerId,
      },
    });

    await this.identityService.appendTimelineEvent({
      identityId: resolvedIdentity.identity.id,
      customerId,
      leadId: lead?.id || null,
      opportunityId: openOpportunity?.id || null,
      eventCategory: 'COMMUNICATION',
      eventType: 'OUTLOOK_EMAIL_RECEIVED',
      title: `Email entrant Outlook : ${input.subject}`,
      description: `Statut: ${lifecycleStatus} | Relances arretees: ${stopResult.stoppedCount}`,
    });

    await this.automations.triggerEvent(
      isReplyToExisting ? AutomationTriggerType.CUSTOMER_REPLY : AutomationTriggerType.INCOMING_EMAIL,
      input.graphMessageId,
      {
        fromEmail: senderEmail,
        fromName: input.fromName,
        subject: input.subject,
        bodyText: input.bodyText,
        leadId: lead?.id,
        customerId,
        opportunityId: openOpportunity?.id || null,
      },
      { trustedSystem: true, correlationId: input.graphMessageId },
    );

    this.realtime.broadcastEvent(
      'comms:email_received',
      {
        threadId: thread.id,
        subject: thread.subject,
        fromEmail: senderEmail,
      },
      undefined,
      ['communications:read'],
    );

    return {
      deduplicated: false,
      degradedMode: aiDegraded,
      threadId: thread.id,
      lifecycleStatus,
      identityId: resolvedIdentity.identity.id,
      customerId,
      inboundMessageId: inboundMsg.id,
      aiDraftMessageId: draftMsg?.id || null,
      followUpTaskId: followUpTask.id,
      stoppedFollowUpsCount: stopResult.stoppedCount,
      scheduledFollowUpsCount: scheduledSequenceCount,
      leadId: lead?.id || null,
      aiAnalysis: aiOut,
    };
  }

  async approveAndSendEmailDraft(
    messageId: string,
    editedBodyText: string | undefined,
    user: AuthenticatedUser,
  ) {
    const draft = await this.prisma.emailMessage.findUnique({
      where: { id: messageId },
      include: { thread: { include: { emailAccount: true } } },
    });
    if (!draft || !draft.isDraft) {
      throw new NotFoundException('Draft email not found');
    }
    this.assertMailboxAccess(draft.thread.emailAccount, user);

    const finalBody = editedBodyText !== undefined ? editedBodyText : draft.bodyText;
    const hasOffer = this.ai.containsCommercialCommitment(finalBody);

    const canApproveOffer =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('communications:approve_offer');

    if ((hasOffer || draft.approvalStatus === ApprovalStatus.PENDING_APPROVAL) && !canApproveOffer) {
      throw new ForbiddenException(
        'Commercial offers or AI-drafted commitments require communications:approve_offer authorization',
      );
    }

    const graphConnected =
      draft.thread.emailAccount.connectionState === IntegrationConnectionState.CONNECTED &&
      Boolean(draft.thread.emailAccount.encryptedAccessToken);

    if (graphConnected) {
      const toRecipients = Array.isArray(draft.toRecipientsJson)
        ? draft.toRecipientsJson.map(String).filter(Boolean)
        : [];
      if (toRecipients.length > 0) {
        await this.dispatchGraphMail({
          mailbox: draft.thread.emailAccount,
          toRecipients,
          ccRecipients: Array.isArray(draft.ccRecipientsJson)
            ? draft.ccRecipientsJson.map(String).filter(Boolean)
            : [],
          subject: draft.subject,
          bodyText: finalBody,
        });
      }
    }

    const nextLifecycle: EmailLifecycleStatus = graphConnected
      ? EmailLifecycleStatus.WAITING_FOR_CUSTOMER
      : EmailLifecycleStatus.APPROVED;

    const updated = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailMessage.updateMany({
        where: { id: draft.id, isDraft: true },
        data: {
          bodyText: finalBody,
          containsOffer: hasOffer,
          approvalStatus: ApprovalStatus.APPROVED,
          approvedById: user.id,
          approvedAt: new Date(),
          isDraft: !graphConnected,
          direction: graphConnected ? MessageDirection.OUTBOUND : MessageDirection.DRAFT,
          sentAt: graphConnected ? new Date() : null,
        },
      });
      if (claimed.count === 0) {
        throw new BadRequestException('Draft was already approved or sent');
      }

      await tx.emailThread.update({
        where: { id: draft.threadId },
        data: {
          lifecycleStatus: nextLifecycle,
          isAnswered: graphConnected,
          unreadCount: graphConnected ? 0 : draft.thread.unreadCount,
        },
      });

      await tx.communicationThread.updateMany({
        where: { emailThreadId: draft.threadId },
        data: {
          status: nextLifecycle,
          emailLifecycleStatus: nextLifecycle,
          isAnswered: graphConnected,
          firstRespondedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: 'EMAIL_DRAFT_APPROVED',
          entityType: 'EmailMessage',
          entityId: draft.id,
          afterJson: { graphConnected, lifecycleStatus: nextLifecycle, containsOffer: hasOffer } as any,
        },
      });

      return tx.emailMessage.findUniqueOrThrow({ where: { id: draft.id } });
    });

    return {
      message: updated,
      threadLifecycleStatus: nextLifecycle,
      dispatchedViaGraph: graphConnected,
      dispatchNote: graphConnected
        ? 'Dispatched via connected Microsoft Graph mailbox'
        : 'Approved and locked; connect Microsoft 365 OAuth mailbox in Settings > Integrations to transmit over Graph API',
    };
  }

  /**
   * Section 6: WhatsApp AI Agent with full Customer 360 Context & Follow-up Recalculation
   */
  async ingestInboundWhatsAppMessage(input: {
    waMessageId: string;
    waPhone: string;
    profileName?: string;
    content: string;
    messageType?: string;
    mediaUrl?: string;
  }) {
    const existing = await this.prisma.whatsappMessage.findUnique({
      where: { waMessageId: input.waMessageId },
    });
    if (existing) {
      return { deduplicated: true, messageId: existing.id };
    }

    const waAccount = await this.prisma.whatsappAccount.upsert({
      where: { phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || 'pending-phone-number-id' },
      update: { lastWebhookAt: new Date() },
      create: {
        phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || 'pending-phone-number-id',
        displayPhoneNumber: '+212 660 034 951',
        businessName: 'INNOV MAROC',
        connectionState: process.env.WHATSAPP_ACCESS_TOKEN
          ? IntegrationConnectionState.CONNECTED
          : IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
      },
    });

    const normalizedPhone =
      this.identityService.normalizePhone(input.waPhone) || input.waPhone.trim();

    // Resolve Unified Identity across phones/contacts/customers
    const resolvedIdentity = await this.identityService.resolveOrCreateIdentity({
      phone: normalizedPhone,
      contactName: input.profileName,
      channel: 'WHATSAPP',
      isMarketingOnly: false,
    });

    let contact = resolvedIdentity.contact;
    let lead = await this.prisma.lead.findFirst({
      where: { phone: normalizedPhone, deletedAt: null, status: { not: 'MERGED' } },
      orderBy: { createdAt: 'desc' },
    });
    const customerId = resolvedIdentity.customerId || lead?.customerId || null;

    // Retrieve unified Customer 360 context for WhatsApp AI Agent (Section 6)
    const [prevEmailsCount, prevQuotesCount, prevRegsCount, openInvoicesCount, openTasksCount, interests] =
      await Promise.all([
        contact?.id || customerId
          ? this.prisma.emailThread.count({
              where: {
                OR: [
                  ...(contact?.id ? [{ contactId: contact.id }] : []),
                  ...(customerId ? [{ customerId }] : []),
                ],
              },
            })
          : Promise.resolve(0),
        customerId
          ? this.prisma.quotation.count({ where: { customerId, deletedAt: null } })
          : Promise.resolve(0),
        customerId
          ? this.prisma.registration.count({ where: { customerId } })
          : Promise.resolve(0),
        customerId
          ? this.prisma.invoice.count({
              where: { customerId, balanceDueMad: { gt: 0 }, deletedAt: null },
            })
          : Promise.resolve(0),
        customerId || lead?.id
          ? this.prisma.task.count({
              where: {
                deletedAt: null,
                status: { in: ['TODO', 'IN_PROGRESS'] },
                OR: [
                  ...(customerId ? [{ customerId }] : []),
                  ...(lead?.id ? [{ leadId: lead.id }] : []),
                ],
              },
            })
          : Promise.resolve(0),
        this.prisma.leadInterest.findMany({
          where: { identityId: resolvedIdentity.identity.id },
          take: 5,
        }),
      ]);

    const customerContext = {
      identityReference: resolvedIdentity.identity.reference,
      matchedBy: resolvedIdentity.matchedBy,
      customerId,
      previousEmailsCount: prevEmailsCount,
      existingQuotationsCount: prevQuotesCount,
      trainingRegistrationsCount: prevRegsCount,
      openInvoicesCount,
      openTasksCount,
      interests: interests.map((i) => i.label),
    };

    const aiExec = await this.ai.executeAgent('whatsapp-agent', {
      profileName: input.profileName || contact?.fullName,
      waPhone: normalizedPhone,
      text: input.content,
      channel: 'WHATSAPP',
      customerContext,
    });
    const aiOut = (aiExec.outputStructuredJson as Record<string, any>) || {};

    if (!customerId && !lead) {
      const created = await this.crm.createLead({
        fullName: input.profileName || contact?.fullName || `WhatsApp ${normalizedPhone}`,
        phone: normalizedPhone,
        sourceCode: 'WHATSAPP',
        interestedCategoryId: aiOut.matchedCategoryId || undefined,
        summaryNotes: `WhatsApp: ${input.content}`,
      });
      lead = created.lead;
      if (lead?.contactId && !contact) {
        contact = await this.prisma.contact.findUnique({
          where: { id: lead.contactId },
          include: { customer: true, company: { include: { customer: true } } },
        });
      }
    }

    const assignee =
      lead?.ownerId ||
      resolvedIdentity.identity.assignedEmployeeId ||
      (await this.prisma.user.findFirst({ where: { isActive: true, deletedAt: null } }))?.id ||
      null;

    const windowExpires = new Date(Date.now() + 24 * 3600 * 1000);
    const conversation = await this.prisma.whatsappConversation.upsert({
      where: {
        whatsappAccountId_waPhone: {
          whatsappAccountId: waAccount.id,
          waPhone: normalizedPhone,
        },
      },
      update: {
        profileName: input.profileName || undefined,
        state: WhatsappConversationState.WAITING_FOR_EMPLOYEE,
        detectedLanguage: aiOut.detectedLanguage || 'FR',
        customerWindowExpiresAt: windowExpires,
        unreadCount: { increment: 1 },
        assignedToId: assignee || undefined,
        contactId: contact?.id || undefined,
        customerId: customerId || undefined,
        leadId: lead?.id || undefined,
        lastMessageAt: new Date(),
      },
      create: {
        whatsappAccountId: waAccount.id,
        waPhone: normalizedPhone,
        profileName: input.profileName || null,
        state: WhatsappConversationState.NEW,
        detectedLanguage: aiOut.detectedLanguage || 'FR',
        customerWindowExpiresAt: windowExpires,
        unreadCount: 1,
        assignedToId: assignee,
        contactId: contact?.id || null,
        customerId,
        leadId: lead?.id || null,
      },
    });

    const inbound = await this.prisma.whatsappMessage.create({
      data: {
        conversationId: conversation.id,
        waMessageId: input.waMessageId,
        direction: MessageDirection.INBOUND,
        messageType: input.messageType || 'TEXT',
        content: input.content,
        mediaUrl: input.mediaUrl || null,
        deliveryStatus: WhatsappDeliveryStatus.DELIVERED,
      },
    });

    const aiDraft = await this.prisma.whatsappMessage.create({
      data: {
        conversationId: conversation.id,
        direction: MessageDirection.DRAFT,
        messageType: 'TEXT',
        content: String(aiOut.suggestedReply || ''),
        aiGenerated: true,
        approvalStatus: ApprovalStatus.PENDING_APPROVAL,
        deliveryStatus: WhatsappDeliveryStatus.QUEUED,
      },
    });

    // Mirror into Central Communication Intelligence
    const commAccount = await this.ensureCommAccount('WHATSAPP', '+212660034951');
    const commThread = await this.prisma.communicationThread.upsert({
      where: {
        communicationAccountId_externalThreadKey: {
          communicationAccountId: commAccount.id,
          externalThreadKey: normalizedPhone,
        },
      },
      update: {
        status: 'WAITING_FOR_EMPLOYEE',
        identityId: resolvedIdentity.identity.id,
        customerId,
        contactId: contact?.id || null,
        leadId: lead?.id || null,
        assignedEmployeeId: assignee,
        whatsappConversationId: conversation.id,
        unreadCount: { increment: 1 },
        isAnswered: false,
        lastMessageAt: new Date(),
      },
      create: {
        communicationAccountId: commAccount.id,
        channel: 'WHATSAPP',
        externalThreadKey: normalizedPhone,
        subject: `WhatsApp ${input.profileName || normalizedPhone}`,
        status: 'WAITING_FOR_EMPLOYEE',
        identityId: resolvedIdentity.identity.id,
        customerId,
        contactId: contact?.id || null,
        leadId: lead?.id || null,
        assignedEmployeeId: assignee,
        whatsappConversationId: conversation.id,
        unreadCount: 1,
        isAnswered: false,
        firstInboundAt: new Date(),
      },
    });

    await this.prisma.communicationMessage.create({
      data: {
        threadId: commThread.id,
        externalMessageId: `wa:${input.waMessageId}`,
        channel: 'WHATSAPP',
        direction: MessageDirection.INBOUND,
        senderAddress: normalizedPhone,
        senderName: input.profileName || null,
        recipientAddress: '+212660034951',
        contentText: input.content,
        deliveryStatus: 'DELIVERED',
        aiClassificationJson: aiOut as Prisma.InputJsonValue,
        assignedEmployeeId: assignee,
      },
    });

    // Scenario 4 & 6: Recalculate / stop scheduled follow-ups upon WhatsApp reply!
    const stopResult = await this.followUpService.stopActiveFollowUps({
      identityId: resolvedIdentity.identity.id,
      customerId,
      leadId: lead?.id || null,
      stopReason: 'CUSTOMER_REPLIED',
      recalculateNextActionText: `Repondre au message WhatsApp (${aiOut.detectedLanguage || 'FR'}) dans la fenetre 24h`,
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.WHATSAPP_IN,
        summary: `Inbound WhatsApp from ${normalizedPhone} (${aiOut.detectedLanguage || 'FR'})`,
        leadId: lead?.id || null,
        contactId: contact?.id || null,
        customerId: conversation.customerId,
      },
    });

    await this.identityService.appendTimelineEvent({
      identityId: resolvedIdentity.identity.id,
      customerId,
      leadId: lead?.id || null,
      eventCategory: 'COMMUNICATION',
      eventType: 'WHATSAPP_MESSAGE_RECEIVED',
      title: `Message WhatsApp recu de ${input.profileName || normalizedPhone} (${aiOut.detectedLanguage || 'FR'})`,
      description: input.content.slice(0, 180),
      metadata: {
        stoppedFollowUpsCount: stopResult.stoppedCount,
        retrievedEmailsContext: prevEmailsCount,
        retrievedQuotesContext: prevQuotesCount,
      },
    });

    await this.automations.triggerEvent(
      AutomationTriggerType.INCOMING_WHATSAPP,
      input.waMessageId,
      {
        waPhone: normalizedPhone,
        profileName: input.profileName,
        text: input.content,
        leadId: lead?.id,
        customerId,
      },
      { trustedSystem: true, correlationId: input.waMessageId },
    );

    this.realtime.broadcastEvent(
      'comms:whatsapp_received',
      {
        conversationId: conversation.id,
        waPhone: normalizedPhone,
      },
      undefined,
      ['communications:read'],
    );

    return {
      deduplicated: false,
      conversationId: conversation.id,
      identityId: resolvedIdentity.identity.id,
      matchedBy: resolvedIdentity.matchedBy,
      customerId,
      customerContext,
      stoppedFollowUpsCount: stopResult.stoppedCount,
      inboundMessageId: inbound.id,
      aiDraftMessageId: aiDraft.id,
      aiAnalysis: aiOut,
    };
  }

  async sendOrQueueWhatsAppReply(
    conversationId: string,
    body: { content: string; templateName?: string },
    user: AuthenticatedUser,
  ) {
    const convo = await this.prisma.whatsappConversation.findUnique({
      where: { id: conversationId },
      include: { whatsappAccount: true },
    });
    if (!convo) throw new NotFoundException('WhatsApp conversation not found');

    const windowOpen =
      convo.customerWindowExpiresAt &&
      convo.customerWindowExpiresAt.getTime() > Date.now();
    if (!windowOpen && !body.templateName) {
      throw new BadRequestException(
        'WhatsApp 24-hour customer service window has expired. Select an approved HSM message template.',
      );
    }

    if (this.ai.containsCommercialCommitment(body.content)) {
      const allowed =
        user.roles.includes('SUPER_ADMIN') ||
        user.roles.includes('COMPANY_OWNER') ||
        user.permissions.includes('communications:approve_offer');
      if (!allowed) {
        throw new ForbiddenException(
          'Sending financial offers on WhatsApp requires communications:approve_offer permission',
        );
      }
    }

    const waToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneNumberId = convo.whatsappAccount.phoneNumberId;
    const cloudConnected =
      convo.whatsappAccount.connectionState === IntegrationConnectionState.CONNECTED &&
      Boolean(waToken) &&
      Boolean(phoneNumberId) &&
      !phoneNumberId.startsWith('pending-');

    if (!cloudConnected || !waToken) {
      throw new BadRequestException(
        'WhatsApp Cloud API credentials are not connected (CONFIGURATION_INCOMPLETE). Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID before live dispatch.',
      );
    }

    const toPhone = convo.waPhone.replace(/[^\d+]/g, '').replace(/^\+/, '');
    const waPayload = body.templateName
      ? {
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'template',
          template: {
            name: body.templateName,
            language: { code: 'fr' },
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'text',
          text: { body: body.content },
        };

    const waResp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(waPayload),
      },
    );
    const waJson: any = await waResp.json().catch(() => ({}));
    if (!waResp.ok) {
      await this.prisma.whatsappMessage.create({
        data: {
          conversationId: convo.id,
          direction: MessageDirection.OUTBOUND,
          messageType: body.templateName ? 'TEMPLATE' : 'TEXT',
          templateName: body.templateName || null,
          content: body.content,
          deliveryStatus: WhatsappDeliveryStatus.FAILED,
          approvalStatus: ApprovalStatus.APPROVED,
        },
      });
      throw new BadRequestException(
        `WhatsApp Cloud API delivery failed (${waResp.status}): ${waJson?.error?.message || 'provider error'}`,
      );
    }

    const msg = await this.prisma.$transaction(async (tx) => {
      const created = await tx.whatsappMessage.create({
        data: {
          conversationId: convo.id,
          waMessageId: waJson?.messages?.[0]?.id ? String(waJson.messages[0].id) : null,
          direction: MessageDirection.OUTBOUND,
          messageType: body.templateName ? 'TEMPLATE' : 'TEXT',
          templateName: body.templateName || null,
          content: body.content,
          deliveryStatus: WhatsappDeliveryStatus.SENT,
          approvalStatus: ApprovalStatus.APPROVED,
          sentAt: new Date(),
        },
      });

      await tx.whatsappConversation.update({
        where: { id: convo.id },
        data: {
          state: WhatsappConversationState.WAITING_FOR_CUSTOMER,
          unreadCount: 0,
          lastMessageAt: new Date(),
        },
      });

      return created;
    });

    return msg;
  }

  async updateWhatsAppState(
    conversationId: string,
    body: { state?: WhatsappConversationState; assignedToId?: string },
  ) {
    return this.prisma.whatsappConversation.update({
      where: { id: conversationId },
      data: {
        ...(body.state ? { state: body.state } : {}),
        ...(body.assignedToId !== undefined ? { assignedToId: body.assignedToId } : {}),
      },
    });
  }

  async listWhatsAppAccounts() {
    return this.prisma.whatsappAccount.findMany({
      select: {
        id: true,
        phoneNumberId: true,
        displayPhoneNumber: true,
        businessName: true,
        wabaId: true,
        connectionState: true,
        createdAt: true,
        updatedAt: true,
        templates: true,
        _count: { select: { conversations: true } },
      },
      orderBy: { displayPhoneNumber: 'asc' },
    });
  }

  async registerWhatsAppAccount(input: {
    phoneNumberId: string;
    displayPhoneNumber: string;
    businessName?: string;
    wabaId?: string;
  }) {
    if (!input.phoneNumberId?.trim() || !input.displayPhoneNumber?.trim()) {
      throw new BadRequestException('phoneNumberId and displayPhoneNumber are required');
    }
    return this.prisma.whatsappAccount.upsert({
      where: { phoneNumberId: input.phoneNumberId.trim() },
      update: {
        displayPhoneNumber: input.displayPhoneNumber.trim(),
        businessName: input.businessName?.trim() || 'INNOV MAROC',
        wabaId: input.wabaId || null,
      },
      create: {
        phoneNumberId: input.phoneNumberId.trim(),
        displayPhoneNumber: input.displayPhoneNumber.trim(),
        businessName: input.businessName?.trim() || 'INNOV MAROC',
        wabaId: input.wabaId || null,
        connectionState: process.env.WHATSAPP_ACCESS_TOKEN
          ? IntegrationConnectionState.CONNECTED
          : IntegrationConnectionState.CONFIGURATION_INCOMPLETE,
      },
    });
  }

  async createWhatsAppTemplate(input: {
    whatsappAccountId?: string;
    name: string;
    language?: string;
    category?: string;
    bodyTemplate: string;
    variables?: string[];
  }) {
    if (!input.name?.trim() || !input.bodyTemplate?.trim()) {
      throw new BadRequestException('Template name and bodyTemplate are required');
    }
    let accId = input.whatsappAccountId;
    if (!accId) {
      const firstAcc = await this.prisma.whatsappAccount.findFirst();
      if (!firstAcc) {
        const createdAcc = await this.registerWhatsAppAccount({
          phoneNumberId: 'pending-phone-number-id',
          displayPhoneNumber: '+212 660 034 951',
        });
        accId = createdAcc.id;
      } else {
        accId = firstAcc.id;
      }
    }
    return this.prisma.whatsappTemplate.upsert({
      where: {
        whatsappAccountId_name_language: {
          whatsappAccountId: accId,
          name: input.name.trim().toLowerCase(),
          language: input.language || 'fr',
        },
      },
      update: {
        category: input.category || 'UTILITY',
        bodyTemplate: input.bodyTemplate.trim(),
        variablesJson: input.variables || [],
      },
      create: {
        whatsappAccountId: accId,
        name: input.name.trim().toLowerCase(),
        language: input.language || 'fr',
        category: input.category || 'UTILITY',
        bodyTemplate: input.bodyTemplate.trim(),
        variablesJson: input.variables || [],
      },
    });
  }

  async toggleWhatsAppHumanTakeover(
    conversationId: string,
    active: boolean,
    actorUser: AuthenticatedUser,
  ) {
    const convo = await this.prisma.whatsappConversation.findUnique({
      where: { id: conversationId },
    });
    if (!convo) throw new NotFoundException('WhatsApp conversation not found');

    const updated = await this.prisma.whatsappConversation.update({
      where: { id: conversationId },
      data: {
        humanTakeover: Boolean(active),
        assignedToId: convo.assignedToId || actorUser.id,
      },
    });

    if (active) {
      await this.followUpService.stopActiveFollowUps({
        customerId: convo.customerId,
        leadId: convo.leadId,
        stopReason: 'HUMAN_TAKEOVER',
        actorUserId: actorUser.id,
      });
    }

    return updated;
  }

  async addWhatsAppInternalNote(
    conversationId: string,
    content: string,
    authorId: string,
  ) {
    if (!content?.trim()) {
      throw new BadRequestException('Note content is required');
    }
    const convo = await this.prisma.whatsappConversation.findUnique({
      where: { id: conversationId },
    });
    if (!convo) throw new NotFoundException('WhatsApp conversation not found');

    return this.prisma.note.create({
      data: {
        content: content.trim(),
        isInternal: true,
        authorId,
        whatsappConversationId: conversationId,
        customerId: convo.customerId,
        leadId: convo.leadId,
        contactId: convo.contactId,
      },
    });
  }

  async updateWhatsAppDeliveryReceipt(input: {
    waMessageId: string;
    status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  }) {
    const msg = await this.prisma.whatsappMessage.findUnique({
      where: { waMessageId: input.waMessageId },
    });
    if (!msg) return { updated: false, reason: 'message_not_found' };

    const updated = await this.prisma.whatsappMessage.update({
      where: { id: msg.id },
      data: {
        deliveryStatus: input.status as WhatsappDeliveryStatus,
        ...(input.status === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
        ...(input.status === 'READ'
          ? { deliveredAt: msg.deliveredAt || new Date(), readAt: new Date() }
          : {}),
      },
    });
    return { updated: true, message: updated };
  }
}

@ApiTags('Unified Communications (Outlook Multi-Mailbox & WhatsApp Cloud)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('communications')
export class CommunicationsController {
  constructor(
    private readonly commsService: CommunicationsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('inbox')
  @RequirePermissions('communications:read')
  @ApiOperation({ summary: 'Unified Inbox with mailbox, folder, WABA number, and employee filters' })
  inbox(
    @CurrentUser() user: AuthenticatedUser,
    @Query('mailboxId') mailboxId?: string,
    @Query('folder') folder?: string,
    @Query('assignedEmployeeId') assignedEmployeeId?: string,
    @Query('whatsappAccountId') whatsappAccountId?: string,
  ) {
    return this.commsService.getUnifiedInboxSummary(
      {
        mailboxId,
        folder,
        assignedEmployeeId,
        whatsappAccountId,
      },
      user,
    );
  }

  @Get('outlook/mailboxes')
  @RequirePermissions('communications:read')
  listMailboxes(@CurrentUser() user: AuthenticatedUser) {
    return this.commsService.listOutlookMailboxes(user);
  }

  @Post('outlook/mailboxes')
  @RequirePermissions('settings:manage')
  registerMailbox(@Body() body: RegisterMailboxDto) {
    return this.commsService.registerOutlookMailbox(body);
  }

  @Post('outlook/mailboxes/:id/sync-delta')
  @RequirePermissions('communications:send')
  syncMailbox(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.commsService.syncMailboxDelta(id, user);
  }

  @Post('outlook/compose')
  @RequirePermissions('communications:send')
  composeEmail(@Body() body: ComposeOutlookDto, @CurrentUser() user: AuthenticatedUser) {
    return this.commsService.composeOrReplyOutlookEmail(body, user);
  }

  @Patch('outlook/threads/:id')
  @RequirePermissions('communications:send')
  updateOutlookThread(
    @Param('id') id: string,
    @Body() body: UpdateOutlookThreadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.commsService.updateOutlookThreadMetadata(id, body, user);
  }

  @Post('outlook/ingest')
  @RequirePermissions('communications:send')
  @ApiOperation({ summary: 'Process inbound Outlook email through unified identity, AI lifecycle & follow-up engine' })
  async ingestEmail(@Body() body: IngestOutlookDto, @CurrentUser() user: AuthenticatedUser) {
    const result = await this.commsService.ingestInboundOutlookEmail(body);
    await this.prisma.auditLog
      .create({
        data: {
          actorUserId: user.id,
          action: 'MANUAL_OUTLOOK_INGEST',
          entityType: 'EmailMessage',
          entityId: result.inboundMessageId,
          afterJson: { graphMessageId: body.graphMessageId, fromEmail: body.fromEmail } as any,
        },
      })
      .catch(() => null);
    return result;
  }

  @Post('outlook/drafts/:id/approve')
  @RequirePermissions('communications:send')
  approveEmailDraft(
    @Param('id') id: string,
    @Body() body: ApproveEmailDraftDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.commsService.approveAndSendEmailDraft(id, body?.bodyText, user);
  }

  @Get('whatsapp/accounts')
  @RequirePermissions('communications:read')
  listWaAccounts() {
    return this.commsService.listWhatsAppAccounts();
  }

  @Post('whatsapp/accounts')
  @RequirePermissions('settings:manage')
  registerWaAccount(@Body() body: RegisterWhatsappAccountDto) {
    return this.commsService.registerWhatsAppAccount(body);
  }

  @Post('whatsapp/templates')
  @RequirePermissions('communications:send')
  createWaTemplate(@Body() body: CreateWhatsappTemplateDto) {
    return this.commsService.createWhatsAppTemplate(body);
  }

  @Post('whatsapp/ingest')
  @RequirePermissions('communications:send')
  @ApiOperation({ summary: 'Process inbound WhatsApp message with Customer 360 context & multilingual FR/AR/Darija/EN AI' })
  async ingestWhatsApp(@Body() body: IngestWhatsappDto, @CurrentUser() user: AuthenticatedUser) {
    const result = await this.commsService.ingestInboundWhatsAppMessage(body);
    await this.prisma.auditLog
      .create({
        data: {
          actorUserId: user.id,
          action: 'MANUAL_WHATSAPP_INGEST',
          entityType: 'WhatsappMessage',
          entityId: result.inboundMessageId || null,
          afterJson: { waMessageId: body.waMessageId, waPhone: body.waPhone } as any,
        },
      })
      .catch(() => null);
    return result;
  }

  @Post('whatsapp/conversations/:id/send')
  @RequirePermissions('communications:send')
  sendWhatsApp(
    @Param('id') id: string,
    @Body() body: SendWhatsappDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.commsService.sendOrQueueWhatsAppReply(id, body, user);
  }

  @Post('whatsapp/conversations/:id/takeover')
  @RequirePermissions('communications:send')
  takeoverWhatsApp(
    @Param('id') id: string,
    @Body() body: TakeoverWhatsappDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.commsService.toggleWhatsAppHumanTakeover(id, Boolean(body?.active), user);
  }

  @Post('whatsapp/conversations/:id/notes')
  @RequirePermissions('communications:send')
  addWhatsAppNote(
    @Param('id') id: string,
    @Body() body: AddWhatsappNoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.commsService.addWhatsAppInternalNote(id, body.content, user.id);
  }

  @Post('whatsapp/receipts')
  @RequirePermissions('communications:send')
  updateWaReceipt(@Body() body: WhatsappReceiptDto) {
    return this.commsService.updateWhatsAppDeliveryReceipt(body);
  }

  @Patch('whatsapp/conversations/:id')
  @RequirePermissions('communications:send')
  updateConversation(
    @Param('id') id: string,
    @Body() body: UpdateWhatsappConversationDto,
  ) {
    return this.commsService.updateWhatsAppState(id, body);
  }
}

@Module({
  imports: [CrmModule, AiModule, AutomationsModule, LifecycleModule],
  controllers: [CommunicationsController],
  providers: [CommunicationsService],
  exports: [CommunicationsService],
})
export class CommunicationsModule {}
