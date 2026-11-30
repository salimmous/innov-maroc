import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  ActivityType,
  CustomFieldEntity,
  DealStatus,
  LeadStatus,
  PriorityLevel,
  Prisma,
  TaskType,
  TrainingFormat,
  DeliveryMode,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { buildPaginationMeta } from '../../common/dto/pagination.dto';
import { RealtimeGateway } from '../realtime/realtime.module';
import { OutboxService } from '../jobs/jobs.module';

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  private normalizePhone(phone?: string | null): string | null {
    if (!phone) return null;
    const digits = phone.replace(/[^\d+]/g, '');
    if (digits.startsWith('0') && digits.length === 10) {
      return `+212${digits.slice(1)}`;
    }
    return digits || null;
  }

  computeLeadScore(input: {
    email?: string | null;
    phone?: string | null;
    companyName?: string | null;
    interestedProgrammeId?: string | null;
    interestedCategoryId?: string | null;
    requestedFormat?: TrainingFormat | null;
    participantCount?: number | null;
    csfInterest?: boolean;
    estimatedValueMad?: number | null;
  }): { score: number; priority: PriorityLevel } {
    let score = 15;
    if (input.email) score += 15;
    if (input.phone) score += 15;
    if (input.companyName) score += 20;
    if (input.interestedProgrammeId) score += 15;
    else if (input.interestedCategoryId) score += 10;
    if (input.requestedFormat === TrainingFormat.IN_COMPANY || input.requestedFormat === TrainingFormat.CUSTOM) {
      score += 15;
    }
    if ((input.participantCount ?? 0) >= 5) score += 10;
    if (input.csfInterest) score += 5;
    if ((input.estimatedValueMad ?? 0) >= 25000) score += 10;

    const clamped = Math.min(100, score);
    let priority: PriorityLevel = PriorityLevel.LOW;
    if (clamped >= 80) priority = PriorityLevel.CRITICAL;
    else if (clamped >= 60) priority = PriorityLevel.HIGH;
    else if (clamped >= 35) priority = PriorityLevel.MEDIUM;

    return { score: clamped, priority };
  }

  private async nextCode(
    prefix: string,
    modelCountFn: () => Promise<number>,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    if (this.prisma.nextDocumentReference) {
      return this.prisma.nextDocumentReference(prefix, modelCountFn, tx);
    }
    const year = new Date().getFullYear();
    const count = await modelCountFn();
    return `${prefix}-${year}-${String(count + 1).padStart(4, '0')}`;
  }

  async detectDuplicates(email?: string | null, phone?: string | null, excludeLeadId?: string) {
    const normalizedEmail = email?.trim().toLowerCase() || null;
    const normalizedPhone = this.normalizePhone(phone);
    if (!normalizedEmail && !normalizedPhone) return [];

    const orClauses: Prisma.LeadWhereInput[] = [];
    if (normalizedEmail) {
      orClauses.push({ email: { equals: normalizedEmail, mode: 'insensitive' } });
    }
    if (normalizedPhone) {
      orClauses.push({ phone: normalizedPhone });
    }

    return this.prisma.lead.findMany({
      where: {
        deletedAt: null,
        status: { not: LeadStatus.MERGED },
        ...(excludeLeadId ? { id: { not: excludeLeadId } } : {}),
        OR: orClauses,
      },
      orderBy: { createdAt: 'asc' },
      take: 10,
    });
  }

  async listLeads(query: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: LeadStatus;
    priority?: PriorityLevel;
    sourceId?: string;
    interestedCategoryId?: string;
    ownerId?: string;
    pipelineId?: string;
    stageId?: string;
  }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const where: Prisma.LeadWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : { status: { not: LeadStatus.MERGED } }),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.sourceId ? { sourceId: query.sourceId } : {}),
      ...(query.interestedCategoryId ? { interestedCategoryId: query.interestedCategoryId } : {}),
      ...(query.ownerId ? { ownerId: query.ownerId } : {}),
      ...(query.pipelineId ? { pipelineId: query.pipelineId } : {}),
      ...(query.stageId ? { stageId: query.stageId } : {}),
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
        { companyName: { contains: q, mode: 'insensitive' } },
        { reference: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.lead.count({ where }),
      this.prisma.lead.findMany({
        where,
        include: {
          source: true,
          interestedCategory: true,
          interestedProgramme: { select: { id: true, reference: true, title: true } },
          owner: { select: { id: true, firstName: true, lastName: true, email: true } },
          stage: true,
          customer: { select: { id: true, customerCode: true, displayName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async getLeadById(id: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { id, deletedAt: null },
      include: {
        source: true,
        leadCategory: true,
        interestedCategory: { include: { pole: true } },
        interestedProgramme: true,
        company: true,
        contact: true,
        customer: true,
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
        pipeline: { include: { stages: { orderBy: { sortOrder: 'asc' } } } },
        stage: true,
        duplicateOf: { select: { id: true, reference: true, fullName: true } },
        opportunities: true,
        quotations: true,
        registrations: { include: { session: { include: { programme: true } } } },
        tasks: { orderBy: { dueAt: 'asc' } },
        notes: {
          include: { author: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { createdAt: 'desc' },
        },
        emailThreads: { orderBy: { lastMessageAt: 'desc' } },
        waConversations: { orderBy: { lastMessageAt: 'desc' } },
        activities: {
          include: { actorUser: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { occurredAt: 'desc' },
          take: 50,
        },
      },
    });
    if (!lead) throw new NotFoundException('Lead not found');

    const customValues = await this.prisma.customFieldValue.findMany({
      where: { entityId: id },
      include: { customField: true },
    });

    return { ...lead, customFields: customValues };
  }

  async createLead(
    input: {
      fullName: string;
      email?: string;
      phone?: string;
      companyName?: string;
      position?: string;
      country?: string;
      city?: string;
      sourceCode?: string;
      sourceId?: string;
      interestedCategoryId?: string;
      interestedProgrammeId?: string;
      ownerId?: string;
      priority?: PriorityLevel;
      estimatedValueMad?: number;
      requestedFormat?: TrainingFormat;
      requestedDelivery?: DeliveryMode;
      participantCount?: number;
      csfInterest?: boolean;
      summaryNotes?: string;
      nextFollowUpAt?: string;
      externalSubmissionId?: string;
    },
    actorUserId?: string,
  ) {
    const normalizedPhone = this.normalizePhone(input.phone);
    const normalizedEmail = input.email?.trim().toLowerCase() || null;

    let sourceId = input.sourceId || null;
    if (!sourceId && input.sourceCode) {
      const src = await this.prisma.leadSource.findUnique({ where: { code: input.sourceCode } });
      sourceId = src?.id || null;
    }

    const defaultPipeline = await this.prisma.pipeline.findFirst({
      where: { isDefault: true },
      include: { stages: { orderBy: { sortOrder: 'asc' } } },
    });
    const firstStage = defaultPipeline?.stages[0] || null;

    const duplicates = await this.detectDuplicates(normalizedEmail, normalizedPhone);
    const computed = this.computeLeadScore({
      email: normalizedEmail,
      phone: normalizedPhone,
      companyName: input.companyName,
      interestedProgrammeId: input.interestedProgrammeId,
      interestedCategoryId: input.interestedCategoryId,
      requestedFormat: input.requestedFormat,
      participantCount: input.participantCount,
      csfInterest: input.csfInterest,
      estimatedValueMad: input.estimatedValueMad,
    });

    let ownerId = input.ownerId || null;
    if (!ownerId) {
      const commercialUser = await this.prisma.user.findFirst({
        where: { isActive: true, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      });
      ownerId = commercialUser?.id || null;
    }

    let contactId: string | null = null;
    let companyId: string | null = null;
    let customerId: string | null = null;

    if (input.companyName?.trim()) {
      const existingCompany = await this.prisma.company.findFirst({
        where: { name: { equals: input.companyName.trim(), mode: 'insensitive' }, deletedAt: null },
        include: { customer: true },
      });
      if (existingCompany) {
        companyId = existingCompany.id;
        customerId = existingCompany.customer?.id || null;
      } else {
        const createdCompany = await this.prisma.company.create({
          data: {
            name: input.companyName.trim(),
            country: input.country || 'Maroc',
            city: input.city || null,
            ownerId,
            originSource: input.sourceCode || 'CRM_LEAD',
          },
        });
        companyId = createdCompany.id;
      }
    }

    if (normalizedEmail || normalizedPhone) {
      const existingContact = await this.prisma.contact.findFirst({
        where: {
          deletedAt: null,
          OR: [
            ...(normalizedEmail ? [{ email: { equals: normalizedEmail, mode: 'insensitive' as const } }] : []),
            ...(normalizedPhone ? [{ phone: normalizedPhone }, { whatsappPhone: normalizedPhone }] : []),
          ],
        },
        include: { customer: true },
      });
      if (existingContact) {
        contactId = existingContact.id;
        customerId = customerId || existingContact.customer?.id || null;
      } else {
        const parts = input.fullName.trim().split(/\s+/);
        const firstName = parts[0] || input.fullName.trim();
        const lastName = parts.slice(1).join(' ') || '-';
        const createdContact = await this.prisma.contact.create({
          data: {
            companyId,
            firstName,
            lastName,
            fullName: input.fullName.trim(),
            email: normalizedEmail,
            phone: normalizedPhone,
            whatsappPhone: normalizedPhone,
            position: input.position || null,
            country: input.country || 'Maroc',
            city: input.city || null,
            originSource: input.sourceCode || 'CRM_LEAD',
          },
        });
        contactId = createdContact.id;
      }
    }

    const reference = await this.nextCode('LD', () => this.prisma.lead.count());
    const nextFollowUp = input.nextFollowUpAt
      ? new Date(input.nextFollowUpAt)
      : new Date(Date.now() + 24 * 60 * 60 * 1000);

    const lead = await this.prisma.lead.create({
      data: {
        reference,
        fullName: input.fullName.trim(),
        email: normalizedEmail,
        phone: normalizedPhone,
        companyName: input.companyName?.trim() || null,
        position: input.position || null,
        country: input.country || 'Maroc',
        city: input.city || null,
        sourceId,
        interestedCategoryId: input.interestedCategoryId || null,
        interestedProgrammeId: input.interestedProgrammeId || null,
        companyId,
        contactId,
        customerId,
        ownerId,
        pipelineId: defaultPipeline?.id || null,
        stageId: firstStage?.id || null,
        priority: input.priority || computed.priority,
        status: LeadStatus.NEW,
        score: computed.score,
        estimatedValueMad: input.estimatedValueMad ?? null,
        requestedFormat: input.requestedFormat || null,
        requestedDelivery: input.requestedDelivery || null,
        participantCount: input.participantCount ?? null,
        csfInterest: Boolean(input.csfInterest),
        summaryNotes: input.summaryNotes || '',
        nextFollowUpAt: nextFollowUp,
        duplicateOfId: duplicates[0]?.id || null,
        externalSubmissionId: input.externalSubmissionId || null,
      },
      include: {
        source: true,
        interestedCategory: true,
        interestedProgramme: { select: { id: true, reference: true, title: true } },
        stage: true,
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.STATUS_CHANGE,
        summary: `Lead ${lead.reference} created (${lead.priority}, score ${lead.score}/100)`,
        actorUserId: actorUserId || null,
        leadId: lead.id,
        contactId,
        companyId,
        customerId,
        metadataJson: {
          duplicateDetected: duplicates.length > 0,
          duplicateOfReference: duplicates[0]?.reference || null,
        },
      },
    });

    this.realtime.broadcastEvent(
      'crm:lead_created',
      {
        id: lead.id,
        reference: lead.reference,
        fullName: lead.fullName,
        priority: lead.priority,
      },
      undefined,
      ['crm:read'],
    );

    if (
      this.outbox &&
      input.sourceCode !== 'WEBSITE' &&
      input.sourceCode !== 'FACEBOOK_LEAD_ADS'
    ) {
      await this.outbox
        .enqueue({
          aggregateType: 'Lead',
          aggregateId: lead.id,
          eventType: 'LEAD_CREATED',
          idempotencyKey: `lead-created:${lead.id}`,
          destination: 'NATIVE_AUTOMATION',
          payload: {
            leadId: lead.id,
            reference: lead.reference,
            fullName: lead.fullName,
            email: lead.email,
            phone: lead.phone,
            companyName: lead.companyName,
            participantCount: lead.participantCount,
            source: input.sourceCode || 'CRM_LEAD',
          },
        })
        .catch(() => null);
    }

    return { lead, duplicatesDetected: duplicates.length };
  }

  async updateLead(
    id: string,
    data: Partial<{
      fullName: string;
      email: string;
      phone: string;
      companyName: string;
      position: string;
      country: string;
      city: string;
      interestedCategoryId: string | null;
      interestedProgrammeId: string | null;
      ownerId: string | null;
      stageId: string;
      priority: PriorityLevel;
      status: LeadStatus;
      estimatedValueMad: number | null;
      summaryNotes: string;
      nextFollowUpAt: string | null;
    }>,
    actorUserId?: string,
  ) {
    const existing = await this.prisma.lead.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundException('Lead not found');

    let mappedStatus = data.status;
    if (data.stageId && data.stageId !== existing.stageId) {
      const stage = await this.prisma.pipelineStage.findUnique({ where: { id: data.stageId } });
      if (stage && !mappedStatus) {
        mappedStatus = stage.mappedStatus;
      }
    }

    const updated = await this.prisma.lead.update({
      where: { id },
      data: {
        ...(data.fullName !== undefined ? { fullName: data.fullName.trim() } : {}),
        ...(data.email !== undefined ? { email: data.email.trim().toLowerCase() || null } : {}),
        ...(data.phone !== undefined ? { phone: this.normalizePhone(data.phone) } : {}),
        ...(data.companyName !== undefined ? { companyName: data.companyName || null } : {}),
        ...(data.position !== undefined ? { position: data.position || null } : {}),
        ...(data.country !== undefined ? { country: data.country } : {}),
        ...(data.city !== undefined ? { city: data.city || null } : {}),
        ...(data.interestedCategoryId !== undefined
          ? { interestedCategoryId: data.interestedCategoryId }
          : {}),
        ...(data.interestedProgrammeId !== undefined
          ? { interestedProgrammeId: data.interestedProgrammeId }
          : {}),
        ...(data.ownerId !== undefined ? { ownerId: data.ownerId } : {}),
        ...(data.stageId !== undefined ? { stageId: data.stageId } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(mappedStatus !== undefined ? { status: mappedStatus } : {}),
        ...(data.estimatedValueMad !== undefined
          ? { estimatedValueMad: data.estimatedValueMad }
          : {}),
        ...(data.summaryNotes !== undefined ? { summaryNotes: data.summaryNotes } : {}),
        ...(data.nextFollowUpAt !== undefined
          ? { nextFollowUpAt: data.nextFollowUpAt ? new Date(data.nextFollowUpAt) : null }
          : {}),
        lastContactAt: new Date(),
      },
      include: { stage: true, owner: { select: { id: true, firstName: true, lastName: true } } },
    });

    if (mappedStatus && mappedStatus !== existing.status) {
      await this.prisma.activity.create({
        data: {
          type: ActivityType.STATUS_CHANGE,
          summary: `Lead ${updated.reference} moved from ${existing.status} to ${mappedStatus}`,
          actorUserId: actorUserId || null,
          leadId: updated.id,
          contactId: updated.contactId,
          companyId: updated.companyId,
          customerId: updated.customerId,
        },
      });
    }

    return updated;
  }

  async mergeLeads(primaryLeadId: string, secondaryLeadId: string, actorUserId?: string) {
    if (primaryLeadId === secondaryLeadId) {
      throw new BadRequestException('Cannot merge a lead into itself');
    }
    const [primary, secondary] = await Promise.all([
      this.prisma.lead.findFirst({ where: { id: primaryLeadId, deletedAt: null } }),
      this.prisma.lead.findFirst({ where: { id: secondaryLeadId, deletedAt: null } }),
    ]);
    if (!primary || !secondary) {
      throw new NotFoundException('Primary or secondary lead not found');
    }
    if (secondary.status === LeadStatus.MERGED || primary.status === LeadStatus.MERGED) {
      throw new BadRequestException('Cannot merge an already merged lead');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.activity.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.task.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.note.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.emailThread.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.whatsappConversation.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.quotation.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.opportunity.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.followUpTask.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.appointmentRequest.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });
      await tx.acquisitionEvent.updateMany({
        where: { leadId: secondary.id },
        data: { leadId: primary.id },
      });

      const mergedEstimatedValue =
        primary.estimatedValueMad || secondary.estimatedValueMad
          ? Math.max(
              Number(primary.estimatedValueMad ?? 0),
              Number(secondary.estimatedValueMad ?? 0),
            )
          : null;
      const mergedParticipants =
        primary.participantCount || secondary.participantCount
          ? Math.max(primary.participantCount ?? 0, secondary.participantCount ?? 0)
          : null;

      await tx.lead.update({
        where: { id: primary.id },
        data: {
          email: primary.email || secondary.email,
          phone: primary.phone || secondary.phone,
          companyName: primary.companyName || secondary.companyName,
          companyId: primary.companyId || secondary.companyId,
          contactId: primary.contactId || secondary.contactId,
          customerId: primary.customerId || secondary.customerId,
          interestedCategoryId: primary.interestedCategoryId || secondary.interestedCategoryId,
          interestedProgrammeId: primary.interestedProgrammeId || secondary.interestedProgrammeId,
          estimatedValueMad: mergedEstimatedValue,
          participantCount: mergedParticipants,
          summaryNotes: [primary.summaryNotes, secondary.summaryNotes].filter(Boolean).join('\n---\n'),
        },
      });
      await tx.lead.update({
        where: { id: secondary.id },
        data: {
          status: LeadStatus.MERGED,
          mergedIntoId: primary.id,
        },
      });
      await tx.activity.create({
        data: {
          type: ActivityType.STATUS_CHANGE,
          summary: `Merged duplicate lead ${secondary.reference} into ${primary.reference}`,
          actorUserId: actorUserId || null,
          leadId: primary.id,
          customerId: primary.customerId,
        },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actorUserId || null,
          action: 'CRM_LEAD_MERGED',
          entityType: 'Lead',
          entityId: primary.id,
          afterJson: { secondaryLeadId: secondary.id, secondaryRef: secondary.reference } as any,
        },
      });
    });

    return this.getLeadById(primary.id);
  }

  async bulkUpdateLeads(
    input: {
      leadIds: string[];
      ownerId?: string;
      status?: LeadStatus;
      stageId?: string;
      priority?: PriorityLevel;
      tagId?: string;
    },
    actorUserId?: string,
  ) {
    if (!input.leadIds?.length) {
      throw new BadRequestException('No lead IDs supplied');
    }

    const updateData: Prisma.LeadUpdateManyMutationInput = {};
    if (input.priority) updateData.priority = input.priority;
    if (input.status) updateData.status = input.status;

    const result = await this.prisma.lead.updateMany({
      where: { id: { in: input.leadIds }, deletedAt: null },
      data: {
        ...updateData,
        ...(input.ownerId ? { ownerId: input.ownerId } : {}),
        ...(input.stageId ? { stageId: input.stageId } : {}),
      },
    });

    if (input.tagId) {
      for (const entityId of input.leadIds) {
        await this.prisma.entityTag.upsert({
          where: {
            tagId_entityType_entityId: {
              tagId: input.tagId,
              entityType: 'LEAD',
              entityId,
            },
          },
          update: {},
          create: { tagId: input.tagId, entityType: 'LEAD', entityId },
        });
      }
    }

    if (actorUserId) {
      await this.prisma.activity.create({
        data: {
          type: ActivityType.STATUS_CHANGE,
          summary: `Bulk updated ${result.count} leads`,
          actorUserId,
        },
      });
    }

    return { updatedCount: result.count };
  }

  async convertLeadToCustomerAndOpportunity(
    leadId: string,
    opts: {
      opportunityTitle?: string;
      amountMad?: number;
      expectedCloseDate?: string;
      sessionId?: string;
    },
    actorUserId?: string,
  ) {
    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, deletedAt: null },
      include: { company: true, contact: true, customer: true, interestedProgramme: true },
    });
    if (!lead) throw new NotFoundException('Lead not found');

    if (lead.status === LeadStatus.MERGED) {
      throw new BadRequestException('Cannot convert a merged lead');
    }

    const { customer, opportunity } = await this.prisma.$transaction(async (tx) => {
      let cust = lead.customer;
      if (!cust) {
        if (lead.companyId) {
          cust = await tx.customer.findUnique({ where: { companyId: lead.companyId } });
        } else if (lead.contactId) {
          cust = await tx.customer.findUnique({ where: { contactId: lead.contactId } });
        }
      }

      if (!cust) {
        const customerCode = await this.nextCode('CUS', () => tx.customer.count(), tx);
        cust = await tx.customer.create({
          data: {
            customerCode,
            customerType: lead.companyId ? 'COMPANY' : 'INDIVIDUAL',
            lifecycleStage: 'ACTIVE',
            companyId: lead.companyId,
            contactId: lead.companyId ? null : lead.contactId,
            displayName: lead.companyName || lead.fullName,
            billingEmail: lead.email,
            billingPhone: lead.phone,
            accountManagerId: lead.ownerId,
            originSource: 'CRM_CONVERSION',
            lastInteractionAt: new Date(),
          },
        });
      }

      const oppRef = await this.nextCode('OPP', () => tx.opportunity.count(), tx);
      const opp = await tx.opportunity.create({
        data: {
          reference: oppRef,
          title:
            opts.opportunityTitle ||
            `${lead.companyName || lead.fullName} - ${lead.interestedProgramme?.title || 'Formation'}`,
          leadId: lead.id,
          customerId: cust.id,
          companyId: lead.companyId,
          contactId: lead.contactId,
          pipelineId: lead.pipelineId,
          stageId: lead.stageId,
          ownerId: lead.ownerId,
          amountMad: opts.amountMad ?? (lead.estimatedValueMad ? Number(lead.estimatedValueMad) : 0),
          probability: 60,
          expectedCloseDate: opts.expectedCloseDate ? new Date(opts.expectedCloseDate) : null,
          csfDossier: lead.csfInterest,
        },
      });

      await tx.lead.update({
        where: { id: lead.id },
        data: {
          customerId: cust.id,
          status: LeadStatus.QUALIFIED,
          lastContactAt: new Date(),
        },
      });

      return { customer: cust, opportunity: opp };
    });

    // Propagate newly created canonical Customer to CustomerIdentity & lifecycle entities
    const alreadyBoundIdentity = await this.prisma.customerIdentity.findUnique({
      where: { customerId: customer.id },
    });
    if (!alreadyBoundIdentity) {
      const identityOrClauses: Prisma.CustomerIdentityWhereInput[] = [];
      if (lead.contactId) identityOrClauses.push({ primaryContactId: lead.contactId });
      if (lead.companyId) identityOrClauses.push({ companyId: lead.companyId });
      if (lead.email) {
        identityOrClauses.push({ primaryEmail: { equals: lead.email, mode: 'insensitive' } });
      }
      if (identityOrClauses.length > 0) {
        const targetIdentity = await this.prisma.customerIdentity.findFirst({
          where: {
            mergedIntoIdentityId: null,
            customerId: null,
            OR: identityOrClauses,
          },
          orderBy: { createdAt: 'asc' },
        });
        if (targetIdentity) {
          await this.prisma.customerIdentity.update({
            where: { id: targetIdentity.id },
            data: {
              customerId: customer.id,
              lifecycleStage: 'ACTIVE_CUSTOMER',
              isMarketingOnly: false,
            },
          });
          await this.prisma.customerPreference.updateMany({
            where: { identityId: targetIdentity.id },
            data: { customerId: customer.id },
          });
        }
      }
    }
    await Promise.all([
      this.prisma.appointmentRequest.updateMany({
        where: { leadId: lead.id, customerId: null },
        data: { customerId: customer.id },
      }),
      this.prisma.communicationThread.updateMany({
        where: { leadId: lead.id, customerId: null },
        data: { customerId: customer.id },
      }),
      this.prisma.followUpTask.updateMany({
        where: { leadId: lead.id, customerId: null },
        data: { customerId: customer.id },
      }),
    ]);

    let registration = null;
    if (opts.sessionId) {
      registration = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM "training_sessions" WHERE id = ${opts.sessionId}::uuid FOR UPDATE`;
        const session = await tx.trainingSession.findFirst({
          where: { id: opts.sessionId, deletedAt: null },
        });
        if (!session) throw new NotFoundException('Training session not found');
        if (session.status === 'CANCELLED' || session.status === 'COMPLETED') {
          throw new BadRequestException(
            `Cannot convert lead onto a ${session.status} training session`,
          );
        }

        const participantEmail = (lead.email || 'non-renseigne@innov-maroc.local').trim().toLowerCase();
        let participant = await tx.participant.findFirst({
          where: { email: { equals: participantEmail, mode: 'insensitive' } },
        });
        if (!participant) {
          const parts = lead.fullName.trim().split(/\s+/);
          participant = await tx.participant.create({
            data: {
              contactId: lead.contactId,
              companyId: lead.companyId,
              firstName: parts[0] || lead.fullName,
              lastName: parts.slice(1).join(' ') || '-',
              email: participantEmail,
              phone: lead.phone,
              jobTitle: lead.position,
            },
          });
        }

        const existingReg = await tx.registration.findFirst({
          where: {
            sessionId: session.id,
            participantId: participant.id,
            status: { not: 'CANCELLED' },
          },
        });
        if (existingReg) {
          return existingReg;
        }

        const activeCount = await tx.registration.count({
          where: {
            sessionId: session.id,
            status: { in: ['PENDING', 'CONFIRMED'] },
          },
        });
        const isWaitlisted = activeCount >= session.capacity;
        const regRef = await this.nextCode('REG', () => tx.registration.count(), tx);

        return tx.registration.create({
          data: {
            reference: regRef,
            sessionId: session.id,
            participantId: participant.id,
            customerId: customer.id,
            companyId: lead.companyId,
            leadId: lead.id,
            status: isWaitlisted ? 'WAITLISTED' : 'CONFIRMED',
            confirmedAt: isWaitlisted ? null : new Date(),
          },
        });
      });
    }

    await this.prisma.activity.create({
      data: {
        type: ActivityType.STATUS_CHANGE,
        summary: `Converted lead ${lead.reference} to customer ${customer.customerCode} and opportunity ${opportunity.reference}`,
        actorUserId: actorUserId || null,
        leadId: lead.id,
        customerId: customer.id,
        opportunityId: opportunity.id,
      },
    });

    return { customer, opportunity, registration };
  }

  async importLeadsCsv(csvText: string, actorUserId?: string) {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new BadRequestException('CSV must contain a header row and at least one data row');
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    let imported = 0;
    let duplicates = 0;

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => {
        row[h] = cols[idx] || '';
      });
      const fullName = row['fullname'] || row['name'] || row['nom'];
      if (!fullName) continue;

      const res = await this.createLead(
        {
          fullName,
          email: row['email'] || undefined,
          phone: row['phone'] || row['telephone'] || undefined,
          companyName: row['company'] || row['societe'] || undefined,
          city: row['city'] || row['ville'] || undefined,
          country: row['country'] || row['pays'] || 'Maroc',
          position: row['position'] || row['fonction'] || undefined,
          sourceCode: 'IMPORT_CSV',
        },
        actorUserId,
      );
      imported++;
      if (res.duplicatesDetected > 0) duplicates++;
    }

    return { imported, duplicates };
  }

  async exportLeadsCsv() {
    const leads = await this.prisma.lead.findMany({
      where: { deletedAt: null, status: { not: LeadStatus.MERGED } },
      include: { source: true, interestedCategory: true },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const header = 'reference,fullName,email,phone,companyName,city,country,source,category,priority,status,score,createdAt';
    const escape = (v: unknown) => {
      const raw = String(v ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(raw.trimStart()) ? `'${raw}` : raw;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const rows = leads.map((l) =>
      [
        l.reference,
        l.fullName,
        l.email,
        l.phone,
        l.companyName,
        l.city,
        l.country,
        l.source?.name || '',
        l.interestedCategory?.name || '',
        l.priority,
        l.status,
        l.score,
        l.createdAt.toISOString(),
      ]
        .map(escape)
        .join(','),
    );
    return { filename: 'innov-maroc-leads.csv', csv: [header, ...rows].join('\n') };
  }

  async listContacts(query: { page?: number; pageSize?: number; search?: string }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const where: Prisma.ContactWhereInput = { deletedAt: null };
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      this.prisma.contact.count({ where }),
      this.prisma.contact.findMany({
        where,
        include: { company: true, customer: true },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async createContact(input: {
    firstName: string;
    lastName: string;
    email?: string;
    phone?: string;
    whatsappPhone?: string;
    position?: string;
    companyId?: string;
    city?: string;
    country?: string;
    marketingConsent?: boolean;
  }) {
    const fullName = `${input.firstName.trim()} ${input.lastName.trim()}`.trim();
    return this.prisma.contact.create({
      data: {
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        fullName,
        email: input.email?.trim().toLowerCase() || null,
        phone: this.normalizePhone(input.phone),
        whatsappPhone: this.normalizePhone(input.whatsappPhone || input.phone),
        position: input.position || null,
        companyId: input.companyId || null,
        city: input.city || null,
        country: input.country || 'Maroc',
        marketingConsent: Boolean(input.marketingConsent),
        marketingConsentAt: input.marketingConsent ? new Date() : null,
      },
    });
  }

  async listCompanies(query: { page?: number; pageSize?: number; search?: string }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const where: Prisma.CompanyWhereInput = { deletedAt: null };
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { ice: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      this.prisma.company.count({ where }),
      this.prisma.company.findMany({
        where,
        include: { customer: true, _count: { select: { contacts: true, leads: true, sessions: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async createCompany(input: {
    name: string;
    legalName?: string;
    ice?: string;
    rc?: string;
    taxIdIf?: string;
    industry?: string;
    companySize?: string;
    city?: string;
    country?: string;
    address?: string;
    phone?: string;
    email?: string;
    csfEligible?: boolean;
    createCustomerProfile?: boolean;
  }) {
    const company = await this.prisma.company.create({
      data: {
        name: input.name.trim(),
        legalName: input.legalName || null,
        ice: input.ice || null,
        rc: input.rc || null,
        taxIdIf: input.taxIdIf || null,
        industry: input.industry || null,
        companySize: input.companySize || null,
        city: input.city || null,
        country: input.country || 'Maroc',
        address: input.address || null,
        phone: this.normalizePhone(input.phone),
        email: input.email?.trim().toLowerCase() || null,
        csfEligible: input.csfEligible ?? true,
      },
    });

    if (input.createCustomerProfile !== false) {
      const customerCode = await this.nextCode('CUS', () => this.prisma.customer.count());
      await this.prisma.customer.create({
        data: {
          customerCode,
          customerType: 'COMPANY',
          lifecycleStage: 'ACTIVE',
          companyId: company.id,
          displayName: company.name,
          billingEmail: company.email,
          billingPhone: company.phone,
          billingAddress: company.address,
          ice: company.ice,
          taxIdIf: company.taxIdIf,
        },
      });
    }

    return this.prisma.company.findUnique({
      where: { id: company.id },
      include: { customer: true },
    });
  }

  async listCustomers(query: { page?: number; pageSize?: number; search?: string }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const where: Prisma.CustomerWhereInput = { deletedAt: null };
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { displayName: { contains: q, mode: 'insensitive' } },
        { customerCode: { contains: q, mode: 'insensitive' } },
        { billingEmail: { contains: q, mode: 'insensitive' } },
        { ice: { contains: q, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        include: {
          company: true,
          contact: true,
          accountManager: { select: { id: true, firstName: true, lastName: true } },
          _count: {
            select: {
              quotations: true,
              invoices: true,
              registrations: true,
              opportunities: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async getUnifiedCustomerProfile(customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, deletedAt: null },
      include: {
        company: { include: { contacts: { where: { deletedAt: null } } } },
        contact: true,
        accountManager: { select: { id: true, firstName: true, lastName: true, email: true } },
        leads: {
          where: { deletedAt: null },
          include: {
            source: true,
            interestedCategory: true,
            owner: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        opportunities: {
          where: { deletedAt: null },
          include: {
            stage: true,
            owner: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        deals: { where: { deletedAt: null } },
        quotations: { where: { deletedAt: null }, orderBy: { issueDate: 'desc' } },
        invoices: { where: { deletedAt: null }, orderBy: { issueDate: 'desc' } },
        payments: {
          include: { invoice: { select: { id: true, reference: true } } },
          orderBy: { paidAt: 'desc' },
        },
        registrations: {
          include: {
            participant: true,
            session: { include: { programme: true, trainer: true } },
            certificate: true,
            attendance: true,
          },
          orderBy: { registeredAt: 'desc' },
        },
        identity: {
          include: {
            identityPoints: true,
            interests: { include: { category: true, programme: true } },
            consentRecords: { orderBy: { consentedAt: 'desc' }, take: 20 },
            communicationThreads: {
              include: { messages: { orderBy: { occurredAt: 'desc' }, take: 5 } },
              orderBy: { lastMessageAt: 'desc' },
              take: 30,
            },
            suppressionRecords: { where: { isActive: true } },
            preference: true,
          },
        },
        preference: true,
        appointmentRequests: { orderBy: { submittedAt: 'desc' }, take: 25 },
        appointments: {
          include: { organizer: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 25,
        },
        followUpTasks: {
          include: { assignedEmployee: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { scheduledFor: 'asc' },
          take: 40,
        },
        timelineEvents: { orderBy: { occurredAt: 'desc' }, take: 100 },
        emailThreads: { orderBy: { lastMessageAt: 'desc' } },
        waConversations: { orderBy: { lastMessageAt: 'desc' } },
        tasks: {
          where: { deletedAt: null },
          include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { dueAt: 'asc' },
        },
        documents: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
        contracts: { orderBy: { createdAt: 'desc' } },
        supportTickets: {
          include: {
            assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
            messages: { orderBy: { createdAt: 'desc' }, take: 5 },
          },
          orderBy: { createdAt: 'desc' },
        },
        notes: {
          include: { author: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { createdAt: 'desc' },
        },
        activities: {
          include: { actorUser: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { occurredAt: 'desc' },
          take: 100,
        },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const totalInvoicedMad = customer.invoices
      .filter((i) => i.invoiceType === 'INVOICE' && i.status !== 'CANCELLED' && i.status !== 'CREDITED')
      .reduce((s, i) => s + Number(i.totalTtc), 0);
    const verifiedPaidMad = customer.payments
      .filter((p) => p.verificationStatus === 'VERIFIED')
      .reduce((s, p) => s + Number(p.amountMad), 0);
    const outstandingBalanceMad = customer.invoices
      .filter((i) => i.invoiceType === 'INVOICE' && i.status !== 'CANCELLED' && i.status !== 'CREDITED')
      .reduce((s, i) => s + Number(i.balanceDueMad), 0);
    const unansweredComms =
      customer.emailThreads.filter((t) => !t.isAnswered).length +
      customer.waConversations.filter((w) => w.state === 'NEW' || w.state === 'WAITING_FOR_EMPLOYEE').length;
    const completedTrainings = customer.registrations.filter(
      (r) => r.status === 'COMPLETED' || Boolean(r.certificate),
    ).length;
    const openTasksCount = customer.tasks.filter(
      (t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
    ).length;

    const primaryCategory =
      customer.leads.find((l) => l.interestedCategory)?.interestedCategory?.name ||
      customer.registrations[0]?.session?.programme?.title ||
      'Portefeuille B2B General';
    const primarySource =
      customer.leads.find((l) => l.source)?.source?.name || customer.originSource;

    const executiveSummary = [
      `Compte ${customer.customerCode} (${customer.lifecycleStage}) suivi par ${customer.accountManager ? `${customer.accountManager.firstName} ${customer.accountManager.lastName}` : 'Direction Commerciale'}.`,
      `Volume facture: ${totalInvoicedMad.toFixed(2)} MAD TTC | Encaisse verifie: ${verifiedPaidMad.toFixed(2)} MAD | Reste a recouvrer: ${outstandingBalanceMad.toFixed(2)} MAD.`,
      `Formation: ${customer.registrations.length} inscription(s) dont ${completedTrainings} certifiee(s) / terminee(s).`,
      unansweredComms > 0
        ? `Point d attention: ${unansweredComms} echange(s) client en attente de reponse.`
        : openTasksCount > 0
          ? `${openTasksCount} tache(s) de suivi active(s) planifiee(s).`
          : 'Aucun litige ou message non repondu detecte.',
    ].join(' ');

    const riskIndicators: string[] = [];
    if (outstandingBalanceMad > 0 && customer.invoices.some((i) => i.status === 'OVERDUE')) {
      riskIndicators.push('Facture(s) echue(s) en attente de reglement');
    }
    if (unansweredComms > 0) {
      riskIndicators.push(`${unansweredComms} message(s) client sans reponse`);
    }
    if (
      customer.opportunities.some((o) => o.status === 'OPEN' && !o.nextActionAt)
    ) {
      riskIndicators.push('Opportunite ouverte sans prochaine action planifiee');
    }

    const unifiedTimeline = [
      ...(customer.timelineEvents || []).map((te) => ({
        id: `te-${te.id}`,
        category: te.eventCategory,
        type: te.eventType,
        title: te.title,
        description: te.description,
        occurredAt: te.occurredAt,
      })),
      ...(customer.activities || []).map((a) => ({
        id: `act-${a.id}`,
        category: 'CRM_ACTIVITY',
        type: a.type,
        title: a.summary,
        description: a.details,
        occurredAt: a.occurredAt,
      })),
    ].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

    return {
      ...customer,
      summaryMetrics: {
        totalInvoicedMad,
        verifiedPaidMad,
        outstandingBalanceMad,
        unansweredComms,
        completedTrainings,
        openTasksCount,
        primaryCategory,
        primarySource,
      },
      aiIntelligence: {
        executiveSummary,
        detectedIntent:
          customer.emailThreads[0]?.aiIntent ||
          customer.identity?.communicationThreads?.[0]?.aiIntent ||
          (customer.opportunities.some((o) => o.status === 'OPEN')
            ? 'COMMERCIAL_OPPORTUNITY_ACTIVE'
            : 'RELATIONSHIP_ACTIVE'),
        recommendedNextAction:
          customer.identity?.nextActionText ||
          customer.opportunities.find((o) => o.status === 'OPEN')?.nextAction ||
          (unansweredComms > 0
            ? 'Repondre aux messages entrants en attente'
            : 'Planifier un point annuel formation / CSF'),
        riskIndicators,
      },
      unifiedTimeline,
      aiExecutiveSummary: executiveSummary,
    };
  }

  async generateCustomerAiSummary(customerId: string, actorUserId: string) {
    const profile = await this.getUnifiedCustomerProfile(customerId);
    await this.prisma.activity.create({
      data: {
        type: ActivityType.AI_ACTION,
        summary: `Synthese 360 IA actualisee pour ${profile.displayName} (${profile.customerCode})`,
        details: profile.aiExecutiveSummary,
        actorUserId,
        customerId: profile.id,
      },
    });
    return {
      customerId: profile.id,
      summary: profile.aiExecutiveSummary,
      metrics: profile.summaryMetrics,
      generatedAt: new Date().toISOString(),
    };
  }

  async createOpportunity(
    input: {
      title: string;
      customerId: string;
      amountMad: number;
      probability?: number;
      expectedCloseDate?: string;
      csfDossier?: boolean;
    },
    actorUserId: string,
  ) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: input.customerId },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const defaultPipeline = await this.prisma.pipeline.findFirst({
      where: { isDefault: true, isActive: true },
      include: { stages: { orderBy: { sortOrder: 'asc' } } },
    });
    const stage = defaultPipeline?.stages[Math.min(2, (defaultPipeline?.stages.length || 1) - 1)];
    const reference = await this.nextCode('OPP', () => this.prisma.opportunity.count());

    const opp = await this.prisma.opportunity.create({
      data: {
        reference,
        title: input.title.trim(),
        customerId: customer.id,
        companyId: customer.companyId,
        contactId: customer.contactId,
        pipelineId: defaultPipeline?.id || null,
        stageId: stage?.id || null,
        ownerId: actorUserId,
        amountMad: Number(input.amountMad || 0),
        probability: Number(input.probability ?? stage?.winProbability ?? 50),
        expectedCloseDate: input.expectedCloseDate ? new Date(input.expectedCloseDate) : null,
        csfDossier: Boolean(input.csfDossier),
      },
      include: { customer: true, stage: true },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.STATUS_CHANGE,
        summary: `Opportunite ${opp.reference} ouverte (${opp.amountMad} MAD, ${opp.probability}%)`,
        actorUserId,
        customerId: customer.id,
        opportunityId: opp.id,
      },
    });

    return opp;
  }

  async listCallsAndMeetings(customerId?: string) {
    return this.prisma.activity.findMany({
      where: {
        type: { in: [ActivityType.CALL, ActivityType.MEETING] },
        ...(customerId ? { customerId } : {}),
      },
      include: {
        actorUser: { select: { id: true, firstName: true, lastName: true } },
        customer: { select: { id: true, customerCode: true, displayName: true } },
        lead: { select: { id: true, reference: true, fullName: true } },
        contact: { select: { id: true, fullName: true, phone: true } },
      },
      orderBy: { occurredAt: 'desc' },
      take: 100,
    });
  }

  async logCallOrMeeting(
    input: {
      activityType?: 'CALL' | 'MEETING';
      summary: string;
      details?: string;
      customerId?: string;
      leadId?: string;
      contactId?: string;
      nextFollowUpDate?: string;
    },
    actorUserId: string,
  ) {
    const type = input.activityType === 'MEETING' ? ActivityType.MEETING : ActivityType.CALL;
    const act = await this.prisma.activity.create({
      data: {
        type,
        summary: input.summary.trim(),
        details: input.details?.trim() || '',
        actorUserId,
        customerId: input.customerId || null,
        leadId: input.leadId || null,
        contactId: input.contactId || null,
      },
      include: {
        actorUser: { select: { firstName: true, lastName: true } },
        customer: { select: { id: true, displayName: true } },
      },
    });

    if (input.nextFollowUpDate) {
      await this.prisma.task.create({
        data: {
          title: `Suivi suite ${type === ActivityType.MEETING ? 'reunion' : 'appel'} : ${input.summary.trim()}`,
          taskType: TaskType.FOLLOW_UP,
          priority: PriorityLevel.HIGH,
          assigneeId: actorUserId,
          creatorId: actorUserId,
          dueAt: new Date(input.nextFollowUpDate),
          customerId: input.customerId || null,
          leadId: input.leadId || null,
        },
      });
    }

    return act;
  }

  async listPipelines() {
    return this.prisma.pipeline.findMany({
      where: { isActive: true },
      include: {
        stages: {
          orderBy: { sortOrder: 'asc' },
          include: { _count: { select: { leads: true, opportunities: true } } },
        },
      },
    });
  }

  async createOrUpdatePipeline(input: {
    id?: string;
    name: string;
    code: string;
    description?: string;
    stages?: Array<{
      code: string;
      name: string;
      sortOrder: number;
      winProbability: number;
      mappedStatus: LeadStatus;
      isTerminal?: boolean;
    }>;
  }) {
    const pipeline = input.id
      ? await this.prisma.pipeline.update({
          where: { id: input.id },
          data: { name: input.name, description: input.description ?? '' },
        })
      : await this.prisma.pipeline.create({
          data: {
            name: input.name,
            code: input.code.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
            description: input.description ?? '',
          },
        });

    if (input.stages?.length) {
      for (const s of input.stages) {
        await this.prisma.pipelineStage.upsert({
          where: { pipelineId_code: { pipelineId: pipeline.id, code: s.code } },
          update: {
            name: s.name,
            sortOrder: s.sortOrder,
            winProbability: s.winProbability,
            mappedStatus: s.mappedStatus,
            isTerminal: Boolean(s.isTerminal),
          },
          create: {
            pipelineId: pipeline.id,
            code: s.code,
            name: s.name,
            sortOrder: s.sortOrder,
            winProbability: s.winProbability,
            mappedStatus: s.mappedStatus,
            isTerminal: Boolean(s.isTerminal),
          },
        });
      }
    }

    return this.prisma.pipeline.findUnique({
      where: { id: pipeline.id },
      include: { stages: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  async listOpportunities(query: { page?: number; pageSize?: number; status?: DealStatus }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const where: Prisma.OpportunityWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.opportunity.count({ where }),
      this.prisma.opportunity.findMany({
        where,
        include: {
          customer: true,
          stage: true,
          owner: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async addNote(
    input: {
      content: string;
      leadId?: string;
      customerId?: string;
      contactId?: string;
      companyId?: string;
      opportunityId?: string;
      whatsappConversationId?: string;
    },
    authorId: string,
  ) {
    return this.prisma.note.create({
      data: {
        content: input.content.trim(),
        authorId,
        leadId: input.leadId || null,
        customerId: input.customerId || null,
        contactId: input.contactId || null,
        companyId: input.companyId || null,
        opportunityId: input.opportunityId || null,
        whatsappConversationId: input.whatsappConversationId || null,
      },
      include: { author: { select: { id: true, firstName: true, lastName: true } } },
    });
  }

  async listMetadata() {
    const [sources, tags, customFields, pipelines] = await Promise.all([
      this.prisma.leadSource.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      this.prisma.tag.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.customField.findMany({ where: { isActive: true } }),
      this.listPipelines(),
    ]);
    return { sources, tags, customFields, pipelines };
  }

  async createTag(name: string, colorToken = 'neutral') {
    const slug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    return this.prisma.tag.upsert({
      where: { slug },
      update: { name: name.trim(), colorToken },
      create: { name: name.trim(), slug, colorToken },
    });
  }

  async createCustomField(input: {
    entityType: CustomFieldEntity;
    key: string;
    label: string;
    fieldType: 'TEXT' | 'NUMBER' | 'DATE' | 'BOOLEAN' | 'SELECT';
    options?: string[];
    isRequired?: boolean;
  }) {
    return this.prisma.customField.upsert({
      where: { entityType_key: { entityType: input.entityType, key: input.key } },
      update: {
        label: input.label,
        fieldType: input.fieldType,
        optionsJson: input.options ?? [],
        isRequired: Boolean(input.isRequired),
      },
      create: {
        entityType: input.entityType,
        key: input.key,
        label: input.label,
        fieldType: input.fieldType,
        optionsJson: input.options ?? [],
        isRequired: Boolean(input.isRequired),
      },
    });
  }
}
