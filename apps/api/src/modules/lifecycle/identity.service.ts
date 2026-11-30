import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ContractStatus, FollowUpTaskStatus, LanguageCode, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OutboxService } from '../jobs/jobs.module';

export interface IdentityResolutionInput {
  email?: string | null;
  phone?: string | null;
  companyName?: string | null;
  contactName?: string | null;
  position?: string | null;
  channel?: string;
  isMarketingOnly?: boolean;
  lifecycleStage?: string;
  assignedEmployeeId?: string | null;
  externalThreadKey?: string | null;
}

@Injectable()
export class IdentityService {
  private isSweepingRetentionTriggers = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_9AM)
  async sweepInactiveCustomersAndExpiringContracts(): Promise<{
    inactiveQueued: number;
    contractsQueued: number;
  }> {
    if (this.isSweepingRetentionTriggers || !this.outbox) {
      return { inactiveQueued: 0, contractsQueued: 0 };
    }
    this.isSweepingRetentionTriggers = true;
    try {
      const now = new Date();
      const monthKey = now.toISOString().slice(0, 7);
      const inactiveCutoff = new Date(now.getTime() - 60 * 24 * 3600 * 1000);
      const expiringCutoff = new Date(now.getTime() + 30 * 24 * 3600 * 1000);

      const [inactiveCustomers, expiringContracts] = await Promise.all([
        this.prisma.customer.findMany({
          where: {
            deletedAt: null,
            lastInteractionAt: { lt: inactiveCutoff },
          },
          select: {
            id: true,
            customerCode: true,
            displayName: true,
            billingEmail: true,
            accountManagerId: true,
            lastInteractionAt: true,
          },
          take: 50,
        }),
        this.prisma.contract.findMany({
          where: {
            status: ContractStatus.ACTIVE,
            endDate: { gte: now, lte: expiringCutoff },
          },
          select: {
            id: true,
            reference: true,
            title: true,
            customerId: true,
            endDate: true,
          },
          take: 50,
        }),
      ]);

      let inactiveQueued = 0;
      for (const cust of inactiveCustomers) {
        await this.outbox.enqueue({
          aggregateType: 'Customer',
          aggregateId: cust.id,
          eventType: 'CUSTOMER_INACTIVE',
          idempotencyKey: `customer-inactive:${cust.id}:${monthKey}`,
          destination: 'NATIVE_AUTOMATION',
          payload: {
            customerId: cust.id,
            customerCode: cust.customerCode,
            displayName: cust.displayName,
            email: cust.billingEmail,
            ownerId: cust.accountManagerId,
            lastInteractionAt: cust.lastInteractionAt?.toISOString() || null,
          },
        });
        inactiveQueued++;
      }

      let contractsQueued = 0;
      for (const ctr of expiringContracts) {
        await this.outbox.enqueue({
          aggregateType: 'Contract',
          aggregateId: ctr.id,
          eventType: 'CONTRACT_EXPIRING',
          idempotencyKey: `contract-expiring:${ctr.id}:${monthKey}`,
          destination: 'NATIVE_AUTOMATION',
          payload: {
            contractId: ctr.id,
            reference: ctr.reference,
            title: ctr.title,
            customerId: ctr.customerId,
            endDate: ctr.endDate?.toISOString() || null,
          },
        });
        contractsQueued++;
      }

      return { inactiveQueued, contractsQueued };
    } finally {
      this.isSweepingRetentionTriggers = false;
    }
  }

  normalizeEmail(email?: string | null): string | null {
    if (!email) return null;
    const cleaned = email.trim().toLowerCase();
    return cleaned.includes('@') ? cleaned : null;
  }

  normalizePhone(phone?: string | null): string | null {
    if (!phone) return null;
    const digits = phone.replace(/[^\d+]/g, '');
    if (!digits) return null;
    if (digits.startsWith('00212') && digits.length >= 14) {
      return `+212${digits.slice(5)}`;
    }
    if (digits.startsWith('0') && digits.length === 10) {
      return `+212${digits.slice(1)}`;
    }
    if (digits.startsWith('212') && digits.length === 12) {
      return `+${digits}`;
    }
    return digits.startsWith('+') ? digits : `+${digits}`;
  }

  private async nextIdentityRef(): Promise<string> {
    return this.prisma.nextDocumentReference('IDN', () =>
      this.prisma.customerIdentity.count(),
    );
  }

  /**
   * 5-tier Unified Customer Identity resolution:
   * 1. Exact verified email (IdentityPoint -> Contact -> Customer)
   * 2. Exact normalized phone
   * 3. Existing linked communication thread/account
   * 4. Company + contact matching (ambiguous matches create DuplicateCandidate - NEVER auto-merged)
   * 5. Unresolved / new unified identity creation
   */
  async resolveOrCreateIdentity(input: IdentityResolutionInput) {
    const email = this.normalizeEmail(input.email);
    const phone = this.normalizePhone(input.phone);
    const channel = input.channel || 'WEBSITE';
    const companyTrimmed = input.companyName?.trim() || null;

    let matchedBy:
      | 'EXACT_EMAIL'
      | 'EXACT_PHONE'
      | 'LINKED_COMMUNICATION'
      | 'EXISTING_CONTACT'
      | 'NEW_IDENTITY' = 'NEW_IDENTITY';

    let identity = null;

    // Rule 1: Exact email point
    if (email) {
      const emailPoint = await this.prisma.customerIdentityPoint.findUnique({
        where: { pointType_normalizedValue: { pointType: 'EMAIL', normalizedValue: email } },
        include: { identity: true },
      });
      if (emailPoint && !emailPoint.identity.mergedIntoIdentityId) {
        identity = emailPoint.identity;
        matchedBy = 'EXACT_EMAIL';
      }
    }

    // Rule 2: Exact normalized phone point
    if (!identity && phone) {
      const phonePoint = await this.prisma.customerIdentityPoint.findUnique({
        where: { pointType_normalizedValue: { pointType: 'PHONE', normalizedValue: phone } },
        include: { identity: true },
      });
      if (phonePoint && !phonePoint.identity.mergedIntoIdentityId) {
        identity = phonePoint.identity;
        matchedBy = 'EXACT_PHONE';
      }
    }

    // Rule 3: Existing linked communication thread
    if (!identity && input.externalThreadKey) {
      const linkedThread = await this.prisma.communicationThread.findFirst({
        where: { externalThreadKey: input.externalThreadKey, identityId: { not: null } },
        include: { identity: true },
      });
      if (linkedThread?.identity && !linkedThread.identity.mergedIntoIdentityId) {
        identity = linkedThread.identity;
        matchedBy = 'LINKED_COMMUNICATION';
      }
    }

    // Bridge existing Contact / Customer / Lead if created prior to CustomerIdentity
    let existingContact = null;
    if (email || phone) {
      existingContact = await this.prisma.contact.findFirst({
        where: {
          deletedAt: null,
          OR: [
            ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
            ...(phone ? [{ phone }, { whatsappPhone: phone }] : []),
          ],
        },
        include: { customer: true, company: { include: { customer: true } } },
      });
    }
    const wasPreExistingContact = Boolean(existingContact);

    let company = null;
    if (companyTrimmed) {
      company = await this.prisma.company.findFirst({
        where: { name: { equals: companyTrimmed, mode: 'insensitive' }, deletedAt: null },
        include: { customer: true },
      });
      if (!company) {
        company = await this.prisma.company.create({
          data: {
            name: companyTrimmed,
            country: 'Maroc',
            ownerId: input.assignedEmployeeId || null,
            originSource: channel,
          },
          include: { customer: true },
        });
      }
    } else if (existingContact?.company) {
      company = existingContact.company;
    }

    if (!existingContact && (email || phone)) {
      const fullName =
        input.contactName?.trim() ||
        companyTrimmed ||
        (email ? email.split('@')[0] : `Contact ${phone}`);
      const parts = fullName.split(/\s+/);
      existingContact = await this.prisma.contact.create({
        data: {
          companyId: company?.id || null,
          firstName: parts[0] || fullName,
          lastName: parts.slice(1).join(' ') || '-',
          fullName,
          email,
          phone,
          whatsappPhone: phone,
          position: input.position || null,
          originSource: channel,
        },
        include: { customer: true, company: { include: { customer: true } } },
      });
    } else if (existingContact && company && !existingContact.companyId) {
      existingContact = await this.prisma.contact.update({
        where: { id: existingContact.id },
        data: {
          companyId: company.id,
          ...(input.position && !existingContact.position ? { position: input.position } : {}),
          ...(phone && !existingContact.phone ? { phone, whatsappPhone: phone } : {}),
        },
        include: { customer: true, company: { include: { customer: true } } },
      });
    }

    const resolvedCustomerId =
      existingContact?.customer?.id ||
      existingContact?.company?.customer?.id ||
      company?.customer?.id ||
      null;

    if (!identity && wasPreExistingContact && existingContact?.customer?.id) {
      const custIdentity = await this.prisma.customerIdentity.findUnique({
        where: { customerId: existingContact.customer.id },
      });
      if (custIdentity && !custIdentity.mergedIntoIdentityId) {
        identity = custIdentity;
        matchedBy = 'EXISTING_CONTACT';
      }
    }

    if (!identity && wasPreExistingContact && existingContact) {
      const byContact = await this.prisma.customerIdentity.findFirst({
        where: { primaryContactId: existingContact.id, mergedIntoIdentityId: null },
      });
      if (byContact) {
        identity = byContact;
        matchedBy = 'EXISTING_CONTACT';
      }
    }

    const customerOwnerIdentity = resolvedCustomerId
      ? await this.prisma.customerIdentity.findUnique({
          where: { customerId: resolvedCustomerId },
        })
      : null;
    const assignableCustomerId = customerOwnerIdentity ? null : resolvedCustomerId;

    let ambiguousDuplicateSuggestion = null;

    if (!identity) {
      // Rule 4 & 5: Check if another identity exists for the same company or similar contact name
      // NEVER auto-merge ambiguous corporate/contact matches -> create DuplicateCandidate!
      let candidateTarget = null;
      const reasons: string[] = [];
      if (company?.id) {
        candidateTarget = await this.prisma.customerIdentity.findFirst({
          where: { companyId: company.id, mergedIntoIdentityId: null },
        });
        if (candidateTarget) {
          reasons.push(`Meme entreprise (${company.name}) avec email/telephone distinct`);
        }
      }
      if (!candidateTarget && input.contactName && input.contactName.trim().length >= 4) {
        candidateTarget = await this.prisma.customerIdentity.findFirst({
          where: {
            displayName: { equals: input.contactName.trim(), mode: 'insensitive' },
            mergedIntoIdentityId: null,
          },
        });
        if (candidateTarget) {
          reasons.push(`Nom similaire (${input.contactName.trim()}) sur coordonnees distinctes`);
        }
      }

      const defaultAssigneeId =
        input.assignedEmployeeId ||
        (
          await this.prisma.user.findFirst({
            where: { isActive: true, deletedAt: null },
            orderBy: { createdAt: 'asc' },
          })
        )?.id ||
        null;

      const ref = await this.nextIdentityRef();
      const displayName =
        company?.name ||
        existingContact?.fullName ||
        input.contactName?.trim() ||
        email ||
        phone ||
        ref;

      identity = await this.prisma.customerIdentity.create({
        data: {
          reference: ref,
          identityType: company ? 'CORPORATE' : email || phone ? 'INDIVIDUAL' : 'UNRESOLVED',
          customerId: assignableCustomerId,
          companyId: company?.id || null,
          primaryContactId: existingContact?.id || null,
          assignedEmployeeId: defaultAssigneeId,
          displayName,
          primaryEmail: email,
          primaryPhone: phone,
          emailsJson: email ? [email] : [],
          phonesJson: phone ? [phone] : [],
          channelsJson: [channel],
          lifecycleStage:
            input.lifecycleStage ||
            (assignableCustomerId
              ? 'CUSTOMER'
              : input.isMarketingOnly
                ? 'NEW_CONTACT'
                : 'NEW_LEAD'),
          isMarketingOnly: Boolean(input.isMarketingOnly && !assignableCustomerId),
          lastInteractionAt: new Date(),
        },
      });

      await this.prisma.customerPreference.upsert({
        where: { identityId: identity.id },
        update: {},
        create: {
          identityId: identity.id,
          customerId: assignableCustomerId,
          preferredChannel: channel === 'WHATSAPP' ? 'WHATSAPP' : 'EMAIL',
          timezone: 'Africa/Casablanca',
        },
      });

      if (candidateTarget && candidateTarget.id !== identity.id) {
        ambiguousDuplicateSuggestion = await this.prisma.duplicateCandidate.create({
          data: {
            sourceIdentityId: identity.id,
            targetIdentityId: candidateTarget.id,
            confidenceScore: 74,
            matchReasonsJson: reasons,
            status: 'PENDING_REVIEW',
          },
        });
      }
    } else {
      // Enrich existing unified identity with any newly discovered email/phone/channel/company
      const emailsSet = new Set<string>(
        Array.isArray(identity.emailsJson) ? (identity.emailsJson as string[]) : [],
      );
      if (email) emailsSet.add(email);

      const phonesSet = new Set<string>(
        Array.isArray(identity.phonesJson) ? (identity.phonesJson as string[]) : [],
      );
      if (phone) phonesSet.add(phone);

      const channelsSet = new Set<string>(
        Array.isArray(identity.channelsJson) ? (identity.channelsJson as string[]) : [],
      );
      channelsSet.add(channel);

      // Upgrade from marketing-only if a commercial interaction arrives
      const upgradedMarketingFlag =
        input.isMarketingOnly === false ? false : identity.isMarketingOnly;
      const upgradedStage =
        identity.lifecycleStage === 'NEW_CONTACT' && input.isMarketingOnly === false
          ? input.lifecycleStage || 'NEW_LEAD'
          : input.lifecycleStage && !identity.isMarketingOnly
            ? input.lifecycleStage
            : identity.lifecycleStage;

      identity = await this.prisma.customerIdentity.update({
        where: { id: identity.id },
        data: {
          customerId: identity.customerId || assignableCustomerId,
          companyId: identity.companyId || company?.id || undefined,
          primaryContactId: identity.primaryContactId || existingContact?.id || undefined,
          primaryEmail: identity.primaryEmail || email,
          primaryPhone: identity.primaryPhone || phone,
          emailsJson: Array.from(emailsSet),
          phonesJson: Array.from(phonesSet),
          channelsJson: Array.from(channelsSet),
          isMarketingOnly: upgradedMarketingFlag,
          lifecycleStage: upgradedStage,
          lastInteractionAt: new Date(),
        },
      });
    }

    // Ensure normalized points are linked idempotently
    if (email) {
      await this.prisma.customerIdentityPoint
        .upsert({
          where: { pointType_normalizedValue: { pointType: 'EMAIL', normalizedValue: email } },
          update: { isVerified: true },
          create: {
            identityId: identity.id,
            pointType: 'EMAIL',
            rawValue: input.email || email,
            normalizedValue: email,
            isVerified: true,
            isPrimary: identity.primaryEmail === email,
            channel,
          },
        })
        .catch(() => null);
    }

    if (phone) {
      await this.prisma.customerIdentityPoint
        .upsert({
          where: { pointType_normalizedValue: { pointType: 'PHONE', normalizedValue: phone } },
          update: { isVerified: true },
          create: {
            identityId: identity.id,
            pointType: 'PHONE',
            rawValue: input.phone || phone,
            normalizedValue: phone,
            isVerified: true,
            isPrimary: identity.primaryPhone === phone,
            channel,
          },
        })
        .catch(() => null);
    }

    return {
      identity,
      contact: existingContact,
      company,
      customerId: identity.customerId || resolvedCustomerId,
      matchedBy,
      ambiguousDuplicateSuggestion,
    };
  }

  async appendTimelineEvent(input: {
    identityId?: string | null;
    customerId?: string | null;
    leadId?: string | null;
    opportunityId?: string | null;
    eventCategory: string;
    eventType: string;
    title: string;
    description?: string;
    actorUserId?: string | null;
    metadata?: Record<string, unknown>;
  }) {
    let resolvedIdentityId = input.identityId || null;
    if (!resolvedIdentityId && input.customerId) {
      const found = await this.prisma.customerIdentity.findUnique({
        where: { customerId: input.customerId },
      });
      resolvedIdentityId = found?.id || null;
    }

    return this.prisma.customerTimelineEvent.create({
      data: {
        identityId: resolvedIdentityId,
        customerId: input.customerId || null,
        leadId: input.leadId || null,
        opportunityId: input.opportunityId || null,
        eventCategory: input.eventCategory,
        eventType: input.eventType,
        title: input.title,
        description: input.description || '',
        actorUserId: input.actorUserId || null,
        metadataJson: (input.metadata || {}) as Prisma.InputJsonValue,
      },
    });
  }

  async listIdentities(query: { search?: string; marketingOnly?: string; stage?: string }) {
    const where: Prisma.CustomerIdentityWhereInput = {
      mergedIntoIdentityId: null,
      ...(query.marketingOnly === 'true'
        ? { isMarketingOnly: true }
        : query.marketingOnly === 'false'
          ? { isMarketingOnly: false }
          : {}),
      ...(query.stage ? { lifecycleStage: query.stage } : {}),
    };
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { displayName: { contains: q, mode: 'insensitive' } },
        { primaryEmail: { contains: q, mode: 'insensitive' } },
        { primaryPhone: { contains: q, mode: 'insensitive' } },
        { reference: { contains: q, mode: 'insensitive' } },
      ];
    }

    return this.prisma.customerIdentity.findMany({
      where,
      include: {
        company: { select: { id: true, name: true, city: true } },
        customer: { select: { id: true, customerCode: true, displayName: true } },
        assignedEmployee: { select: { id: true, firstName: true, lastName: true, email: true } },
        interests: { take: 10 },
        preference: true,
        _count: {
          select: {
            communicationThreads: true,
            appointmentRequests: true,
            followUpTasks: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  }

  async listDuplicateCandidates(status = 'PENDING_REVIEW') {
    return this.prisma.duplicateCandidate.findMany({
      where: status === 'ALL' ? {} : { status },
      include: {
        sourceIdentity: {
          include: { company: { select: { name: true } } },
        },
        targetIdentity: {
          include: { company: { select: { name: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async mergeIdentities(
    primaryIdentityId: string,
    secondaryIdentityId: string,
    actorUserId: string,
  ) {
    if (primaryIdentityId === secondaryIdentityId) {
      throw new BadRequestException('Cannot merge an identity into itself');
    }
    const [primary, secondary] = await Promise.all([
      this.prisma.customerIdentity.findUnique({ where: { id: primaryIdentityId } }),
      this.prisma.customerIdentity.findUnique({ where: { id: secondaryIdentityId } }),
    ]);
    if (!primary || !secondary) {
      throw new NotFoundException('Primary or secondary identity not found');
    }
    if (primary.mergedIntoIdentityId || secondary.mergedIntoIdentityId) {
      throw new BadRequestException('Cannot merge an already merged identity');
    }

    const mergedEmails = Array.from(
      new Set([
        ...(Array.isArray(primary.emailsJson) ? (primary.emailsJson as string[]) : []),
        ...(Array.isArray(secondary.emailsJson) ? (secondary.emailsJson as string[]) : []),
      ]),
    );
    const mergedPhones = Array.from(
      new Set([
        ...(Array.isArray(primary.phonesJson) ? (primary.phonesJson as string[]) : []),
        ...(Array.isArray(secondary.phonesJson) ? (secondary.phonesJson as string[]) : []),
      ]),
    );
    const mergedChannels = Array.from(
      new Set([
        ...(Array.isArray(primary.channelsJson) ? (primary.channelsJson as string[]) : []),
        ...(Array.isArray(secondary.channelsJson) ? (secondary.channelsJson as string[]) : []),
      ]),
    );

    await this.prisma.$transaction(async (tx) => {
      const existingPrimaryPoints = await tx.customerIdentityPoint.findMany({
        where: { identityId: primary.id },
        select: { pointType: true, normalizedValue: true },
      });
      const existingPointKeys = new Set(
        existingPrimaryPoints.map((p) => `${p.pointType}:${p.normalizedValue}`),
      );
      const secPoints = await tx.customerIdentityPoint.findMany({
        where: { identityId: secondary.id },
      });
      for (const sp of secPoints) {
        const key = `${sp.pointType}:${sp.normalizedValue}`;
        if (existingPointKeys.has(key)) {
          await tx.customerIdentityPoint.delete({ where: { id: sp.id } });
        } else {
          await tx.customerIdentityPoint.update({
            where: { id: sp.id },
            data: { identityId: primary.id },
          });
          existingPointKeys.add(key);
        }
      }

      await tx.leadInterest.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.consentRecord.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.acquisitionEvent.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.communicationThread.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.customerActivity.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.customerTimelineEvent.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.appointmentRequest.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.appointment.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.followUpTask.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id, updatedAt: new Date() },
      });
      await tx.customerMemoryEntry.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.supportTicket.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      await tx.suppressionRecord.updateMany({
        where: { identityId: secondary.id },
        data: { identityId: primary.id },
      });
      const primaryPref = await tx.customerPreference.findUnique({
        where: { identityId: primary.id },
      });
      if (primaryPref) {
        await tx.customerPreference.deleteMany({ where: { identityId: secondary.id } });
      } else {
        await tx.customerPreference.updateMany({
          where: { identityId: secondary.id },
          data: { identityId: primary.id },
        });
      }

      await tx.duplicateCandidate.updateMany({
        where: {
          OR: [
            { sourceIdentityId: secondary.id, targetIdentityId: primary.id },
            { sourceIdentityId: primary.id, targetIdentityId: secondary.id },
          ],
        },
        data: { status: 'MERGED', resolvedById: actorUserId, resolvedAt: new Date() },
      });
      await tx.customerIdentity.update({
        where: { id: secondary.id },
        data: {
          customerId: null,
          mergedIntoIdentityId: primary.id,
          lifecycleStage: 'MERGED',
        },
      });
      await tx.customerIdentity.update({
        where: { id: primary.id },
        data: {
          customerId: primary.customerId || secondary.customerId,
          companyId: primary.companyId || secondary.companyId,
          primaryContactId: primary.primaryContactId || secondary.primaryContactId,
          primaryEmail: primary.primaryEmail || secondary.primaryEmail,
          primaryPhone: primary.primaryPhone || secondary.primaryPhone,
          emailsJson: mergedEmails,
          phonesJson: mergedPhones,
          channelsJson: mergedChannels,
          isMarketingOnly: primary.isMarketingOnly && secondary.isMarketingOnly,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'IDENTITY_MERGED',
          entityType: 'CustomerIdentity',
          entityId: primary.id,
          afterJson: { secondaryIdentityId: secondary.id, secondaryRef: secondary.reference } as any,
        },
      });
    });

    await this.appendTimelineEvent({
      identityId: primary.id,
      customerId: primary.customerId || secondary.customerId,
      eventCategory: 'IDENTITY',
      eventType: 'IDENTITY_MERGED',
      title: `Identite ${secondary.reference} fusionnee manuellement dans ${primary.reference}`,
      actorUserId,
    });

    return this.prisma.customerIdentity.findUnique({
      where: { id: primary.id },
      include: { identityPoints: true, interests: true },
    });
  }

  async dismissDuplicateCandidate(candidateId: string, actorUserId: string) {
    return this.prisma.duplicateCandidate.update({
      where: { id: candidateId },
      data: { status: 'DISMISSED', resolvedById: actorUserId, resolvedAt: new Date() },
    });
  }

  async addIdentityContactPoint(
    identityId: string,
    input: { pointType: 'EMAIL' | 'PHONE' | 'WHATSAPP' | 'LINKEDIN'; value: string; channel?: string },
  ) {
    const identity = await this.prisma.customerIdentity.findUnique({ where: { id: identityId } });
    if (!identity) throw new NotFoundException('Identity not found');

    const normalizedValue =
      input.pointType === 'EMAIL'
        ? this.normalizeEmail(input.value)
        : input.pointType === 'PHONE' || input.pointType === 'WHATSAPP'
          ? this.normalizePhone(input.value)
          : input.value.trim().toLowerCase();

    if (!normalizedValue) {
      throw new BadRequestException('Invalid contact point value');
    }

    return this.prisma.customerIdentityPoint.upsert({
      where: {
        pointType_normalizedValue: {
          pointType: input.pointType === 'WHATSAPP' ? 'PHONE' : input.pointType,
          normalizedValue,
        },
      },
      update: { isVerified: true },
      create: {
        identityId: identity.id,
        pointType: input.pointType === 'WHATSAPP' ? 'PHONE' : input.pointType,
        rawValue: input.value.trim(),
        normalizedValue,
        isVerified: true,
        channel: input.channel || input.pointType,
      },
    });
  }

  async updatePreferences(
    identityId: string,
    input: Partial<{
      preferredLanguage: LanguageCode;
      preferredChannel: string;
      timezone: string;
      preferredHours: string;
      doNotContactCommercial: boolean;
      doNotContactMarketing: boolean;
      transactionalAllowed: boolean;
      humanTakeoverActive: boolean;
      notes: string;
    }>,
  ) {
    const identity = await this.prisma.customerIdentity.findUnique({ where: { id: identityId } });
    if (!identity) throw new NotFoundException('Identity not found');

    if (input.humanTakeoverActive !== undefined || input.doNotContactCommercial !== undefined) {
      await this.prisma.customerIdentity.update({
        where: { id: identityId },
        data: {
          ...(input.humanTakeoverActive !== undefined
            ? { humanTakeoverActive: Boolean(input.humanTakeoverActive) }
            : {}),
          ...(input.doNotContactCommercial !== undefined
            ? { doNotContact: Boolean(input.doNotContactCommercial) }
            : {}),
        },
      });
    }

    if (input.humanTakeoverActive || input.doNotContactCommercial) {
      await this.prisma.followUpTask.updateMany({
        where: {
          identityId,
          status: {
            in: [
              FollowUpTaskStatus.SCHEDULED,
              FollowUpTaskStatus.SUGGESTED,
              FollowUpTaskStatus.PENDING_APPROVAL,
            ],
          },
        },
        data: {
          status: FollowUpTaskStatus.STOPPED,
          stopReason: input.doNotContactCommercial ? 'DO_NOT_CONTACT' : 'HUMAN_TAKEOVER',
          stoppedAt: new Date(),
          updatedAt: new Date(),
        },
      });
    }

    return this.prisma.customerPreference.upsert({
      where: { identityId },
      update: {
        ...(input.preferredLanguage ? { preferredLanguage: input.preferredLanguage } : {}),
        ...(input.preferredChannel ? { preferredChannel: input.preferredChannel } : {}),
        ...(input.timezone ? { timezone: input.timezone } : {}),
        ...(input.preferredHours ? { preferredHours: input.preferredHours } : {}),
        ...(input.doNotContactCommercial !== undefined
          ? { doNotContactCommercial: Boolean(input.doNotContactCommercial) }
          : {}),
        ...(input.doNotContactMarketing !== undefined
          ? { doNotContactMarketing: Boolean(input.doNotContactMarketing) }
          : {}),
        ...(input.transactionalAllowed !== undefined
          ? { transactionalAllowed: Boolean(input.transactionalAllowed) }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      create: {
        identityId,
        customerId: identity.customerId,
        preferredLanguage: input.preferredLanguage || LanguageCode.FR,
        preferredChannel: input.preferredChannel || 'EMAIL',
        timezone: input.timezone || 'Africa/Casablanca',
        preferredHours: input.preferredHours || '09:00-18:00',
        doNotContactCommercial: Boolean(input.doNotContactCommercial),
        doNotContactMarketing: Boolean(input.doNotContactMarketing),
        transactionalAllowed: input.transactionalAllowed !== false,
        notes: input.notes || '',
      },
    });
  }

  /**
   * Scenario 8: Customer requests no further marketing (or commercial) communication.
   * Stops marketing automation, records SuppressionRecord + SuppressionEntry, revokes marketing consent,
   * while keeping legitimate transactional communications (invoices, certificates, session convocations) separately governed.
   */
  async recordSuppression(input: {
    email?: string;
    phone?: string;
    identityId?: string;
    contactId?: string;
    scope?: 'MARKETING_ONLY' | 'COMMERCIAL_AND_MARKETING' | 'ALL_NON_TRANSACTIONAL';
    reason?: string;
    sourceChannel?: string;
  }) {
    const email = this.normalizeEmail(input.email);
    const phone = this.normalizePhone(input.phone);
    const scope = input.scope || 'MARKETING_ONLY';
    const reason = input.reason || 'Opt-out demande par le client (Loi 09-08)';

    let contact = input.contactId
      ? await this.prisma.contact.findUnique({ where: { id: input.contactId } })
      : null;

    if (!contact && (email || phone)) {
      contact = await this.prisma.contact.findFirst({
        where: {
          deletedAt: null,
          OR: [
            ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
            ...(phone ? [{ phone }, { whatsappPhone: phone }] : []),
          ],
        },
      });
    }

    let identity = input.identityId
      ? await this.prisma.customerIdentity.findUnique({ where: { id: input.identityId } })
      : null;

    if (!identity && (email || phone || contact)) {
      const resolved = await this.resolveOrCreateIdentity({
        email: email || contact?.email,
        phone: phone || contact?.phone,
        contactName: contact?.fullName,
        channel: input.sourceChannel || 'UNSUBSCRIBE',
      });
      identity = resolved.identity;
      contact = contact || resolved.contact;
    }

    const finalEmail = email || contact?.email?.toLowerCase() || identity?.primaryEmail || null;
    const finalPhone = phone || contact?.phone || identity?.primaryPhone || null;

    if (contact) {
      await this.prisma.contact.update({
        where: { id: contact.id },
        data: {
          marketingConsent: false,
          unsubscribedAt: new Date(),
        },
      });
    }

    if (finalEmail) {
      const emailHash = createHash('sha256').update(finalEmail).digest('hex');
      await this.prisma.suppressionEntry.upsert({
        where: { email: finalEmail },
        update: { reason, emailHash },
        create: { email: finalEmail, emailHash, reason },
      });

      // Mark queued marketing campaign recipients as SUPPRESSED immediately
      await this.prisma.campaignRecipient.updateMany({
        where: {
          email: { equals: finalEmail, mode: 'insensitive' },
          status: 'QUEUED',
        },
        data: { status: 'SUPPRESSED', unsubscribedAt: new Date() },
      });
    }

    const suppressionRecord = await this.prisma.suppressionRecord.create({
      data: {
        identityId: identity?.id || null,
        contactId: contact?.id || null,
        email: finalEmail,
        phone: finalPhone,
        scope,
        reason,
        sourceChannel: input.sourceChannel || 'CUSTOMER_OPT_OUT',
        transactionalExempt: true,
        isActive: true,
      },
    });

    if (identity) {
      await this.prisma.consentRecord.create({
        data: {
          identityId: identity.id,
          contactId: contact?.id || null,
          email: finalEmail,
          phone: finalPhone,
          channel: input.sourceChannel || 'EMAIL',
          purpose: scope === 'MARKETING_ONLY' ? 'MARKETING_EMAIL' : 'ALL_OUTREACH',
          granted: false,
          revokedAt: new Date(),
        },
      });

      const stopCommercialToo =
        scope === 'COMMERCIAL_AND_MARKETING' || scope === 'ALL_NON_TRANSACTIONAL';

      await this.prisma.customerPreference.upsert({
        where: { identityId: identity.id },
        update: {
          doNotContactMarketing: true,
          ...(stopCommercialToo ? { doNotContactCommercial: true } : {}),
          transactionalAllowed: true,
        },
        create: {
          identityId: identity.id,
          customerId: identity.customerId,
          doNotContactMarketing: true,
          doNotContactCommercial: stopCommercialToo,
          transactionalAllowed: true,
        },
      });

      if (stopCommercialToo) {
        await this.prisma.customerIdentity.update({
          where: { id: identity.id },
          data: { doNotContact: true },
        });
      }

      // Stop scheduled marketing or commercial follow-ups according to scope
      await this.prisma.followUpTask.updateMany({
        where: {
          identityId: identity.id,
          status: {
            in: [
              FollowUpTaskStatus.SCHEDULED,
              FollowUpTaskStatus.SUGGESTED,
              FollowUpTaskStatus.PENDING_APPROVAL,
            ],
          },
          ...(stopCommercialToo ? {} : { title: { contains: 'Nurturing', mode: 'insensitive' } }),
        },
        data: {
          status: FollowUpTaskStatus.STOPPED,
          stopReason: stopCommercialToo ? 'DO_NOT_CONTACT' : 'MARKETING_UNSUBSCRIBED',
          stoppedAt: new Date(),
          updatedAt: new Date(),
        },
      });

      await this.appendTimelineEvent({
        identityId: identity.id,
        customerId: identity.customerId,
        eventCategory: 'CONSENT',
        eventType: 'SUPPRESSION_RECORDED',
        title: `Suppression ${scope} enregistree (${finalEmail || finalPhone || identity.reference})`,
        description: `${reason}. Communications transactionnelles (factures, convocations, certificats) maintenues separement.`,
      });
    }

    return {
      suppressionRecord,
      marketingStopped: true,
      transactionalCommunicationsAllowed: true,
    };
  }
}
