import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  ActivityType,
  AutomationTriggerType,
  ExpenseCategory,
  ExpenseStatus,
  InvoiceStatus,
  InvoiceType,
  PaymentMethod,
  PaymentVerificationStatus,
  Prisma,
  QuotationStatus,
  QuotationType,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { buildPaginationMeta } from '../../common/dto/pagination.dto';
import { FollowUpService, IdentityService } from '../lifecycle/lifecycle.module';
import { AutomationsService } from '../automations/automations.module';
import { OutboxService } from '../jobs/jobs.module';

export interface LineItemInput {
  programmeId?: string;
  description: string;
  quantity: number;
  unitPriceMad: number;
  discountPercent?: number;
}

@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);
  private isSweepingOverdue = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly followUpService?: FollowUpService,
    @Optional() private readonly identityService?: IdentityService,
    @Optional() private readonly automations?: AutomationsService,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async sweepOverdueInvoices(): Promise<{ markedOverdue: number }> {
    if (this.isSweepingOverdue) return { markedOverdue: 0 };
    this.isSweepingOverdue = true;
    try {
      const now = new Date();
      const dueInvoices = await this.prisma.invoice.findMany({
        where: {
          deletedAt: null,
          invoiceType: InvoiceType.INVOICE,
          status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.SENT, InvoiceStatus.PARTIALLY_PAID] },
          dueDate: { lt: now },
          balanceDueMad: { gt: 0 },
        },
        select: {
          id: true,
          reference: true,
          customerId: true,
          balanceDueMad: true,
          dueDate: true,
          assignedEmployeeId: true,
        },
        take: 100,
      });

      if (dueInvoices.length === 0) return { markedOverdue: 0 };
      const dayKey = now.toISOString().slice(0, 10);
      let markedOverdue = 0;

      for (const inv of dueInvoices) {
        const res = await this.prisma.$transaction(async (tx) => {
          const updated = await tx.invoice.updateMany({
            where: {
              id: inv.id,
              status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.SENT, InvoiceStatus.PARTIALLY_PAID] },
            },
            data: { status: InvoiceStatus.OVERDUE },
          });
          if (updated.count === 0) return false;
          if (this.outbox) {
            await this.outbox.enqueue(
              {
                aggregateType: 'Invoice',
                aggregateId: inv.id,
                eventType: 'INVOICE_OVERDUE',
                idempotencyKey: `invoice-overdue:${inv.id}:${dayKey}`,
                destination: 'NATIVE_AUTOMATION',
                payload: {
                  invoiceId: inv.id,
                  reference: inv.reference,
                  customerId: inv.customerId,
                  balanceDueMad: Number(inv.balanceDueMad),
                  dueDate: inv.dueDate.toISOString(),
                  ownerId: inv.assignedEmployeeId,
                },
              },
              tx,
            );
          }
          return true;
        });
        if (res) markedOverdue++;
      }
      return { markedOverdue };
    } finally {
      this.isSweepingOverdue = false;
    }
  }

  private async handleQuotationLifecycleTransition(
    quotation: {
      id: string;
      reference: string;
      customerId: string;
      companyId: string | null;
      contactId: string | null;
      leadId: string | null;
      opportunityId: string | null;
      assignedEmployeeId: string | null;
      totalTtc: Prisma.Decimal;
      csfMention: boolean;
    },
    status: QuotationStatus,
    actorUserId?: string,
  ) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: quotation.customerId },
    });
    if (!customer) return;

    const resolved = this.identityService
      ? await this.identityService.resolveOrCreateIdentity({
          email: customer.billingEmail,
          phone: customer.billingPhone,
          companyName: customer.displayName,
          contactName: customer.displayName,
          channel: 'FINANCE',
          isMarketingOnly: false,
          lifecycleStage: status === QuotationStatus.SENT ? 'PROPOSAL_SENT' : undefined,
          assignedEmployeeId: quotation.assignedEmployeeId || customer.accountManagerId,
        })
      : null;

    if (status === QuotationStatus.SENT) {
      let opportunityId = quotation.opportunityId;
      if (!opportunityId) {
        const existingOpen = await this.prisma.opportunity.findFirst({
          where: { customerId: customer.id, status: 'OPEN', deletedAt: null },
          orderBy: { createdAt: 'desc' },
        });
        if (existingOpen) {
          opportunityId = existingOpen.id;
          await this.prisma.opportunity.update({
            where: { id: existingOpen.id },
            data: {
              lifecycleStageCode: 'PROPOSAL_SENT',
              probability: Math.max(existingOpen.probability, 70),
              amountMad: Number(quotation.totalTtc),
              lastInteractionAt: new Date(),
              nextAction: `Relance devis ${quotation.reference} (J+2)`,
              nextActionAt: new Date(Date.now() + 2 * 24 * 3600 * 1000),
            },
          });
        } else {
          const oppRef = await this.prisma.nextDocumentReference('OPP', () =>
            this.prisma.opportunity.count(),
          );
          const createdOpp = await this.prisma.opportunity.create({
            data: {
              reference: oppRef,
              title: `${customer.displayName} - Devis ${quotation.reference}`,
              customerId: customer.id,
              companyId: quotation.companyId || customer.companyId,
              contactId: quotation.contactId || customer.contactId,
              leadId: quotation.leadId,
              ownerId: quotation.assignedEmployeeId || customer.accountManagerId || actorUserId || null,
              amountMad: Number(quotation.totalTtc),
              probability: 70,
              status: 'OPEN',
              lifecycleStageCode: 'PROPOSAL_SENT',
              csfDossier: quotation.csfMention,
              lastInteractionAt: new Date(),
              nextAction: `Relance devis ${quotation.reference} (J+2)`,
              nextActionAt: new Date(Date.now() + 2 * 24 * 3600 * 1000),
            },
          });
          opportunityId = createdOpp.id;
        }

        await this.prisma.quotation.update({
          where: { id: quotation.id },
          data: { opportunityId },
        });
      }

      if (this.followUpService) {
        await this.followUpService.scheduleSequence({
          ruleCode: 'QUOTATION_SENT_SEQUENCE',
          identityId: resolved?.identity.id || null,
          customerId: customer.id,
          opportunityId,
          leadId: quotation.leadId,
          quotationId: quotation.id,
          assignedEmployeeId:
            quotation.assignedEmployeeId || customer.accountManagerId || actorUserId || null,
          contextSummary: `Devis ${quotation.reference} (${quotation.totalTtc} MAD TTC)`,
        });
      }

      if (this.automations) {
        await this.automations.triggerEvent(
          AutomationTriggerType.QUOTATION_SENT,
          `quote-sent:${quotation.id}`,
          {
            quotationId: quotation.id,
            reference: quotation.reference,
            customerId: customer.id,
            opportunityId,
            totalTtc: Number(quotation.totalTtc),
            ownerId: quotation.assignedEmployeeId || customer.accountManagerId || actorUserId,
          },
          { trustedSystem: true, actorUserId },
        );
      }
    } else if (
      (status === QuotationStatus.ACCEPTED || status === QuotationStatus.REJECTED) &&
      this.followUpService
    ) {
      await this.followUpService.stopActiveFollowUps({
        identityId: resolved?.identity.id || null,
        customerId: customer.id,
        opportunityId: quotation.opportunityId,
        stopReason: status === QuotationStatus.ACCEPTED ? 'CUSTOMER_REPLIED' : 'CUSTOMER_DECLINED',
        actorUserId: actorUserId || null,
      });
    }
  }

  private calculateTotals(
    items: LineItemInput[],
    taxRatePercent: number,
    globalDiscountMad = 0,
  ) {
    if (!items?.length) {
      throw new BadRequestException('At least one line item is required');
    }

    let rawSubtotal = 0;
    const computedItems = items.map((item, idx) => {
      const qty = Number(item.quantity);
      const unit = Number(item.unitPriceMad);
      const discPct = Number(item.discountPercent ?? 0);
      if (qty <= 0 || unit < 0 || discPct < 0 || discPct > 100) {
        throw new BadRequestException(
          'Invalid quantity, unit price, or discount percentage',
        );
      }
      const lineHt = Number((qty * unit * (1 - discPct / 100)).toFixed(2));
      const lineTax = Number(((lineHt * taxRatePercent) / 100).toFixed(2));
      const lineTtc = Number((lineHt + lineTax).toFixed(2));
      rawSubtotal += lineHt;
      return {
        programmeId: item.programmeId || null,
        description: item.description.trim(),
        quantity: qty,
        unitPriceMad: unit,
        discountPercent: discPct,
        taxRatePercent,
        lineTotalHt: lineHt,
        lineTotalTtc: lineTtc,
        sortOrder: idx,
      };
    });

    const discountVal = Number(globalDiscountMad || 0);
    if (!Number.isFinite(discountVal) || discountVal < 0) {
      throw new BadRequestException('globalDiscountMad cannot be negative');
    }
    const netHt = Math.max(0, Number((rawSubtotal - discountVal).toFixed(2)));
    const taxAmount = Number(((netHt * taxRatePercent) / 100).toFixed(2));
    const totalTtc = Number((netHt + taxAmount).toFixed(2));

    return {
      computedItems,
      subtotalHt: Number(rawSubtotal.toFixed(2)),
      discountAmount: Number(discountVal.toFixed(2)),
      taxRatePercent,
      taxAmount,
      totalTtc,
    };
  }

  private async refreshDocumentExpirationsAndOverdues(): Promise<void> {
    const now = new Date();
    await Promise.all([
      this.prisma.invoice.updateMany({
        where: {
          deletedAt: null,
          invoiceType: InvoiceType.INVOICE,
          status: {
            in: [
              InvoiceStatus.ISSUED,
              InvoiceStatus.SENT,
              InvoiceStatus.PARTIALLY_PAID,
            ],
          },
          dueDate: { lt: now },
          balanceDueMad: { gt: 0 },
        },
        data: { status: InvoiceStatus.OVERDUE },
      }),
      this.prisma.quotation.updateMany({
        where: {
          deletedAt: null,
          status: {
            in: [
              QuotationStatus.DRAFT,
              QuotationStatus.PENDING_APPROVAL,
              QuotationStatus.APPROVED,
              QuotationStatus.SENT,
            ],
          },
          validUntil: { lt: now },
        },
        data: { status: QuotationStatus.EXPIRED },
      }),
    ]);
  }

  private renderLegalPdfDocument(opts: {
    docTitle: string;
    docReference: string;
    statusLabel: string;
    metadataLines: string[];
    tableHeader: string;
    itemLines: string[];
    totalsLines: string[];
    footerLines: string[];
  }): Buffer {
    const clean = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[()\\]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ');

    const lines: Array<{ font: 'F1' | 'F2'; size: number; yStep: number; text: string }> = [
      { font: 'F2', size: 15, yStep: 0, text: 'GROUPE INNOV MAROC - CASABLANCA' },
      {
        font: 'F1',
        size: 9,
        yStep: -14,
        text: '39 Rue Vouziers, Angle Bd Emile Zola, 20300 Casablanca | Tel: +212 522 247 210',
      },
      {
        font: 'F1',
        size: 9,
        yStep: -12,
        text: 'RC: 201549 | ICE: 000217736000007 | IF: 1683033 | Patente: 31290724 | CNSS: 8133217',
      },
      {
        font: 'F1',
        size: 9,
        yStep: -12,
        text: '-----------------------------------------------------------------------------------------',
      },
      {
        font: 'F2',
        size: 13,
        yStep: -20,
        text: `${opts.docTitle} : ${opts.docReference}   [${opts.statusLabel}]`,
      },
    ];

    for (const meta of opts.metadataLines) {
      lines.push({ font: 'F1', size: 10, yStep: -14, text: meta });
    }

    lines.push({
      font: 'F1',
      size: 9,
      yStep: -16,
      text: '-----------------------------------------------------------------------------------------',
    });
    lines.push({ font: 'F2', size: 9, yStep: -13, text: opts.tableHeader });
    lines.push({
      font: 'F1',
      size: 9,
      yStep: -11,
      text: '-----------------------------------------------------------------------------------------',
    });

    for (const item of opts.itemLines.slice(0, 18)) {
      lines.push({ font: 'F1', size: 9, yStep: -13, text: item });
    }

    lines.push({
      font: 'F1',
      size: 9,
      yStep: -14,
      text: '-----------------------------------------------------------------------------------------',
    });

    for (const tot of opts.totalsLines) {
      lines.push({ font: 'F2', size: 10, yStep: -14, text: tot });
    }

    lines.push({ font: 'F1', size: 8, yStep: -20, text: '' });
    for (const foot of opts.footerLines) {
      lines.push({ font: 'F1', size: 8, yStep: -12, text: foot });
    }

    const streamOps = ['BT', '40 800 Td'];
    for (const l of lines) {
      if (l.yStep !== 0) {
        streamOps.push(`0 ${l.yStep} Td`);
      }
      streamOps.push(`/${l.font} ${l.size} Tf`);
      streamOps.push(`(${clean(l.text).slice(0, 96)}) Tj`);
    }
    streamOps.push('ET');
    const contentStream = streamOps.join('\n');

    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj',
      `4 0 obj << /Length ${Buffer.byteLength(contentStream, 'utf8')} >> stream\n${contentStream}\nendstream endobj`,
      '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
      '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    ];

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, 'utf8'));
      pdf += `${obj}\n`;
    }
    const xrefPos = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
    return Buffer.from(pdf, 'utf8');
  }

  async listTaxConfigs() {
    return this.prisma.taxConfiguration.findMany({
      where: { isActive: true },
      orderBy: { ratePercent: 'desc' },
    });
  }

  async createTaxConfig(input: {
    code: string;
    name: string;
    ratePercent: number;
    legalMention?: string;
    isDefault?: boolean;
  }) {
    if (input.isDefault) {
      await this.prisma.taxConfiguration.updateMany({ data: { isDefault: false } });
    }
    return this.prisma.taxConfiguration.upsert({
      where: { code: input.code.toUpperCase() },
      update: {
        name: input.name,
        ratePercent: input.ratePercent,
        legalMention: input.legalMention || '',
        isDefault: Boolean(input.isDefault),
      },
      create: {
        code: input.code.toUpperCase(),
        name: input.name,
        ratePercent: input.ratePercent,
        legalMention: input.legalMention || '',
        isDefault: Boolean(input.isDefault),
      },
    });
  }

  private async resolveTaxConfig(taxConfigId?: string) {
    if (taxConfigId) {
      const cfg = await this.prisma.taxConfiguration.findUnique({
        where: { id: taxConfigId },
      });
      if (!cfg) throw new BadRequestException('Selected tax configuration not found');
      return cfg;
    }
    const def = await this.prisma.taxConfiguration.findFirst({
      where: { isDefault: true, isActive: true },
    });
    if (!def) {
      throw new BadRequestException(
        'No default Moroccan tax configuration found; configure tax regime explicitly',
      );
    }
    return def;
  }

  async listQuotations(query: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: QuotationStatus;
    customerId?: string;
    assignedEmployeeId?: string;
    from?: string;
    to?: string;
  }) {
    await this.refreshDocumentExpirationsAndOverdues();
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 20));
    const where: Prisma.QuotationWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.assignedEmployeeId
        ? { assignedEmployeeId: query.assignedEmployeeId }
        : {}),
      ...(query.from || query.to
        ? {
            issueDate: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { reference: { contains: q, mode: 'insensitive' } },
        { customer: { displayName: { contains: q, mode: 'insensitive' } } },
        { company: { name: { contains: q, mode: 'insensitive' } } },
        { notes: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.quotation.count({ where }),
      this.prisma.quotation.findMany({
        where,
        include: {
          customer: { include: { company: true } },
          company: true,
          relatedProgramme: { select: { id: true, reference: true, title: true } },
          taxConfig: true,
          items: { orderBy: { sortOrder: 'asc' } },
          assignedEmployee: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
          approvedBy: { select: { id: true, firstName: true, lastName: true } },
          invoices: { select: { id: true, reference: true, status: true } },
        },
        orderBy: { issueDate: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async createQuotation(
    input: {
      quotationType?: QuotationType;
      customerId: string;
      companyId?: string;
      contactId?: string;
      leadId?: string;
      opportunityId?: string;
      relatedProgrammeId?: string;
      relatedSessionId?: string;
      assignedEmployeeId?: string;
      taxConfigId?: string;
      validUntil?: string;
      discountAmount?: number;
      csfMention?: boolean;
      saveAsDraft?: boolean;
      notes?: string;
      terms?: string;
      items: LineItemInput[];
    },
    actorUserId?: string,
  ) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: input.customerId },
    });
    if (!customer) throw new NotFoundException('Selected CRM customer not found');

    const taxCfg = await this.resolveTaxConfig(input.taxConfigId);
    const totals = this.calculateTotals(
      input.items,
      Number(taxCfg.ratePercent),
      Number(input.discountAmount ?? 0),
    );
    const validUntil = input.validUntil
      ? new Date(input.validUntil)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const hasDiscount =
      totals.discountAmount > 0 || input.items.some((i) => Number(i.discountPercent ?? 0) > 0);
    const initialStatus = input.saveAsDraft
      ? QuotationStatus.DRAFT
      : QuotationStatus.PENDING_APPROVAL;

    return this.prisma.$transaction(async (tx) => {
      const reference = await this.prisma.nextDocumentReference(
        'DEV',
        () => tx.quotation.count(),
        tx,
      );

      const quotation = await tx.quotation.create({
        data: {
          reference,
          quotationType: input.quotationType || QuotationType.QUOTATION,
          customerId: customer.id,
          companyId: input.companyId || customer.companyId || null,
          contactId: input.contactId || customer.contactId || null,
          leadId: input.leadId || null,
          opportunityId: input.opportunityId || null,
          relatedProgrammeId:
            input.relatedProgrammeId || input.items[0]?.programmeId || null,
          relatedSessionId: input.relatedSessionId || null,
          assignedEmployeeId: input.assignedEmployeeId || actorUserId || null,
          taxConfigId: taxCfg.id,
          validUntil,
          subtotalHt: totals.subtotalHt,
          discountAmount: totals.discountAmount,
          taxRatePercent: totals.taxRatePercent,
          taxAmount: totals.taxAmount,
          totalTtc: totals.totalTtc,
          csfMention: Boolean(input.csfMention),
          status: initialStatus,
          notes: input.notes || '',
          terms:
            input.terms ||
            'Inscription definitive a reception du bon de commande cachete ou virement bancaire.',
          items: { create: totals.computedItems },
        },
        include: {
          items: true,
          customer: true,
          company: true,
          taxConfig: true,
          assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
        },
      });

      await tx.activity.create({
        data: {
          type: ActivityType.QUOTATION_CREATED,
          summary: `Devis ${quotation.reference} cree (${quotation.totalTtc} MAD TTC, statut ${quotation.status}${hasDiscount ? ', remise soumise a validation' : ''})`,
          actorUserId: actorUserId || null,
          customerId: quotation.customerId,
          companyId: quotation.companyId,
          leadId: quotation.leadId,
        },
      });

      return quotation;
    });
  }

  async approveQuotation(quotationId: string, approverId: string, markSent = false) {
    const q = await this.prisma.quotation.findFirst({
      where: { id: quotationId, deletedAt: null },
    });
    if (!q) throw new NotFoundException('Quotation not found');

    const nextStatus = markSent ? QuotationStatus.SENT : QuotationStatus.APPROVED;
    const updated = await this.prisma.quotation.update({
      where: { id: quotationId },
      data: {
        status: nextStatus,
        approvedById: approverId,
        approvedAt: new Date(),
      },
      include: { items: true, customer: true, company: true },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.STATUS_CHANGE,
        summary: `Devis ${updated.reference} approuve (${nextStatus})`,
        actorUserId: approverId,
        customerId: updated.customerId,
      },
    });

    if (nextStatus === QuotationStatus.SENT) {
      await this.handleQuotationLifecycleTransition(updated, nextStatus, approverId);
    }

    return this.prisma.quotation.findUniqueOrThrow({
      where: { id: updated.id },
      include: { items: true, customer: true, company: true },
    });
  }

  async updateQuotationStatus(
    quotationId: string,
    status: QuotationStatus,
    actorUserId?: string,
    notes?: string,
  ) {
    const q = await this.prisma.quotation.findFirst({
      where: { id: quotationId, deletedAt: null },
    });
    if (!q) throw new NotFoundException('Quotation not found');

    const allowedWithoutApprovePerm: QuotationStatus[] = [
      QuotationStatus.DRAFT,
      QuotationStatus.PENDING_APPROVAL,
      QuotationStatus.SENT,
      QuotationStatus.ACCEPTED,
      QuotationStatus.REJECTED,
      QuotationStatus.EXPIRED,
    ];
    if (!allowedWithoutApprovePerm.includes(status)) {
      throw new BadRequestException(`Unsupported status transition to ${status}`);
    }
    if (
      q.status === QuotationStatus.CONVERTED ||
      q.status === QuotationStatus.REJECTED ||
      q.status === QuotationStatus.EXPIRED
    ) {
      throw new BadRequestException(
        `Quotation in terminal status ${q.status} cannot transition to ${status}`,
      );
    }
    if (
      (status === QuotationStatus.SENT || status === QuotationStatus.ACCEPTED) &&
      !q.approvedById
    ) {
      throw new BadRequestException(
        'Quotation must be approved before marking as Sent or Accepted',
      );
    }

    const updated = await this.prisma.quotation.update({
      where: { id: quotationId },
      data: {
        status,
        ...(notes ? { notes: `${q.notes ? `${q.notes}\n` : ''}${notes}` } : {}),
      },
      include: { items: true, customer: true },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.STATUS_CHANGE,
        summary: `Statut devis ${updated.reference} mis a jour vers ${status}`,
        actorUserId: actorUserId || null,
        customerId: updated.customerId,
      },
    });

    await this.handleQuotationLifecycleTransition(updated, status, actorUserId);

    return this.prisma.quotation.findUniqueOrThrow({
      where: { id: updated.id },
      include: { items: true, customer: true },
    });
  }

  async generateQuotationPdf(quotationId: string) {
    const q = await this.prisma.quotation.findFirst({
      where: { id: quotationId, deletedAt: null },
      include: {
        customer: true,
        company: true,
        items: { orderBy: { sortOrder: 'asc' } },
        taxConfig: true,
        assignedEmployee: { select: { firstName: true, lastName: true } },
      },
    });
    if (!q) throw new NotFoundException('Quotation not found');

    const buffer = this.renderLegalPdfDocument({
      docTitle: 'DEVIS COMMERCIAL',
      docReference: q.reference,
      statusLabel: q.status,
      metadataLines: [
        `Client : ${q.customer.displayName} (${q.customer.customerCode})`,
        `Entreprise : ${q.company?.name || q.customer.displayName} | ICE : ${q.company?.ice || q.customer.ice || 'N/A'}`,
        `Date d emission : ${q.issueDate.toISOString().slice(0, 10)} | Echeance validite : ${q.validUntil.toISOString().slice(0, 10)}`,
        `Conseiller assigne : ${q.assignedEmployee ? `${q.assignedEmployee.firstName} ${q.assignedEmployee.lastName}` : 'Direction Commerciale'}`,
      ],
      tableHeader: 'QTE  | DESIGNATION PRESTATION / FORMATION                        | PU HT (MAD) | TOTAL HT (MAD)',
      itemLines: q.items.map(
        (it) =>
          `${String(it.quantity).padEnd(4)} | ${it.description.slice(0, 56).padEnd(56)} | ${String(it.unitPriceMad).padStart(11)} | ${String(it.lineTotalHt).padStart(13)}`,
      ),
      totalsLines: [
        `Sous-total HT : ${q.subtotalHt} MAD`,
        ...(Number(q.discountAmount) > 0
          ? [`Remise commerciale : -${q.discountAmount} MAD`]
          : []),
        `TVA (${q.taxRatePercent}%) : ${q.taxAmount} MAD`,
        `TOTAL TTC : ${q.totalTtc} MAD`,
      ],
      footerLines: [
        q.taxConfig?.legalMention || '',
        q.csfMention
          ? 'Action de formation eligible aux Contrats Speciaux de Formation (CSF / OFPPT).'
          : '',
        q.terms || '',
      ].filter(Boolean),
    });

    return { filename: `${q.reference}.pdf`, buffer };
  }

  async convertQuotationToInvoice(
    quotationId: string,
    dueInDays = 30,
    actorUserId?: string,
    paymentTerms?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "quotations" WHERE id = ${quotationId}::uuid FOR UPDATE`;
      const q = await tx.quotation.findFirst({
        where: { id: quotationId, deletedAt: null },
        include: { items: true },
      });
      if (!q) throw new NotFoundException('Quotation not found');
      if (
        q.status === QuotationStatus.DRAFT ||
        q.status === QuotationStatus.PENDING_APPROVAL ||
        q.status === QuotationStatus.REJECTED ||
        q.status === QuotationStatus.EXPIRED ||
        q.status === QuotationStatus.CONVERTED
      ) {
        throw new BadRequestException(
          q.status === QuotationStatus.CONVERTED
            ? 'Quotation has already been converted into an invoice'
            : 'Quotation must be approved (and not expired/rejected) before converting into a legal invoice',
        );
      }

      const reference = await this.prisma.nextDocumentReference(
        'FAC',
        () => tx.invoice.count(),
        tx,
      );
      const resolvedDays = Number(dueInDays || 30);
      const dueDate = new Date(Date.now() + resolvedDays * 24 * 60 * 60 * 1000);

      const invoice = await tx.invoice.create({
        data: {
          reference,
          invoiceType: InvoiceType.INVOICE,
          quotationId: q.id,
          customerId: q.customerId,
          companyId: q.companyId,
          relatedProgrammeId: q.relatedProgrammeId,
          relatedSessionId: q.relatedSessionId,
          assignedEmployeeId: q.assignedEmployeeId || actorUserId || null,
          taxConfigId: q.taxConfigId,
          dueDate,
          paymentTermsDays: resolvedDays,
          paymentTerms: paymentTerms || `${resolvedDays} jours date de facture`,
          subtotalHt: q.subtotalHt,
          discountAmount: q.discountAmount,
          taxRatePercent: q.taxRatePercent,
          taxAmount: q.taxAmount,
          totalTtc: q.totalTtc,
          paidAmountMad: 0,
          balanceDueMad: q.totalTtc,
          status: InvoiceStatus.ISSUED,
          notes: q.notes,
          items: {
            create: q.items.map((it) => ({
              programmeId: it.programmeId,
              description: it.description,
              quantity: it.quantity,
              unitPriceMad: it.unitPriceMad,
              discountPercent: it.discountPercent,
              taxRatePercent: it.taxRatePercent,
              lineTotalHt: it.lineTotalHt,
              lineTotalTtc: it.lineTotalTtc,
              sortOrder: it.sortOrder,
            })),
          },
        },
        include: { items: true, customer: true, company: true },
      });

      await tx.quotation.update({
        where: { id: q.id },
        data: { status: QuotationStatus.CONVERTED },
      });

      await tx.activity.create({
        data: {
          type: ActivityType.INVOICE_ISSUED,
          summary: `Facture ${invoice.reference} emise depuis devis ${q.reference} (${invoice.totalTtc} MAD TTC)`,
          actorUserId: actorUserId || null,
          customerId: invoice.customerId,
          companyId: invoice.companyId,
        },
      });

      return invoice;
    });
  }

  async listInvoices(query: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: InvoiceStatus;
    invoiceType?: InvoiceType;
    customerId?: string;
    from?: string;
    to?: string;
  }) {
    await this.refreshDocumentExpirationsAndOverdues();
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 20));
    const where: Prisma.InvoiceWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.invoiceType ? { invoiceType: query.invoiceType } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.from || query.to
        ? {
            issueDate: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { reference: { contains: q, mode: 'insensitive' } },
        { customer: { displayName: { contains: q, mode: 'insensitive' } } },
        { company: { name: { contains: q, mode: 'insensitive' } } },
        { notes: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        include: {
          customer: { include: { company: true } },
          company: true,
          quotation: { select: { id: true, reference: true } },
          relatedProgramme: { select: { id: true, reference: true, title: true } },
          relatedSession: { select: { id: true, reference: true } },
          assignedEmployee: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
          items: { orderBy: { sortOrder: 'asc' } },
          payments: { orderBy: { paidAt: 'desc' } },
          taxConfig: true,
        },
        orderBy: { issueDate: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async createInvoice(
    input: {
      customerId: string;
      companyId?: string;
      relatedProgrammeId?: string;
      relatedSessionId?: string;
      assignedEmployeeId?: string;
      taxConfigId?: string;
      dueDate?: string;
      paymentTermsDays?: number;
      paymentTerms?: string;
      discountAmount?: number;
      saveAsDraft?: boolean;
      notes?: string;
      items: LineItemInput[];
    },
    actorUserId?: string,
  ) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: input.customerId },
    });
    if (!customer) throw new NotFoundException('Selected CRM customer not found');

    const taxCfg = await this.resolveTaxConfig(input.taxConfigId);
    const totals = this.calculateTotals(
      input.items,
      Number(taxCfg.ratePercent),
      Number(input.discountAmount ?? 0),
    );
    const termsDays = Number(input.paymentTermsDays ?? customer.paymentTermsDays ?? 30);
    const dueDate = input.dueDate
      ? new Date(input.dueDate)
      : new Date(Date.now() + termsDays * 24 * 60 * 60 * 1000);

    return this.prisma.$transaction(async (tx) => {
      const reference = await this.prisma.nextDocumentReference(
        'FAC',
        () => tx.invoice.count(),
        tx,
      );

      const invoice = await tx.invoice.create({
        data: {
          reference,
          invoiceType: InvoiceType.INVOICE,
          customerId: customer.id,
          companyId: input.companyId || customer.companyId || null,
          relatedProgrammeId:
            input.relatedProgrammeId || input.items[0]?.programmeId || null,
          relatedSessionId: input.relatedSessionId || null,
          assignedEmployeeId: input.assignedEmployeeId || actorUserId || null,
          taxConfigId: taxCfg.id,
          dueDate,
          paymentTermsDays: termsDays,
          paymentTerms: input.paymentTerms || `${termsDays} jours date de facture`,
          subtotalHt: totals.subtotalHt,
          discountAmount: totals.discountAmount,
          taxRatePercent: totals.taxRatePercent,
          taxAmount: totals.taxAmount,
          totalTtc: totals.totalTtc,
          paidAmountMad: 0,
          balanceDueMad: totals.totalTtc,
          status: input.saveAsDraft ? InvoiceStatus.DRAFT : InvoiceStatus.ISSUED,
          notes: input.notes || '',
          items: { create: totals.computedItems },
        },
        include: { items: true, customer: true, company: true, taxConfig: true },
      });

      await tx.activity.create({
        data: {
          type: ActivityType.INVOICE_ISSUED,
          summary: `Facture ${invoice.reference} emise (${invoice.totalTtc} MAD TTC, echeance ${invoice.dueDate.toISOString().slice(0, 10)})`,
          actorUserId: actorUserId || null,
          customerId: invoice.customerId,
          companyId: invoice.companyId,
        },
      });

      return invoice;
    });
  }

  async updateInvoiceStatus(
    invoiceId: string,
    status: InvoiceStatus,
    actorUserId?: string,
  ) {
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, deletedAt: null },
    });
    if (!inv) throw new NotFoundException('Invoice not found');

    if (status === InvoiceStatus.PAID || status === InvoiceStatus.PARTIALLY_PAID) {
      throw new BadRequestException(
        'Invoice payment status can only transition through verified payments',
      );
    }
    if (inv.status === InvoiceStatus.CREDITED || inv.status === InvoiceStatus.CANCELLED) {
      throw new BadRequestException(
        `Invoice in terminal status ${inv.status} cannot be changed to ${status}`,
      );
    }
    if (
      (inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.PARTIALLY_PAID) &&
      (status === InvoiceStatus.CANCELLED || status === InvoiceStatus.DRAFT)
    ) {
      throw new BadRequestException(
        'Cannot cancel or revert a paid/partially paid invoice; issue a legal credit note (Avoir) instead',
      );
    }

    const updated = await this.prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        status,
        ...(status === InvoiceStatus.CANCELLED ? { balanceDueMad: 0 } : {}),
      },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.STATUS_CHANGE,
        summary: `Statut facture ${updated.reference} modifie vers ${status}`,
        actorUserId: actorUserId || null,
        customerId: updated.customerId,
      },
    });

    return updated;
  }

  async generateInvoicePdf(invoiceId: string) {
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, deletedAt: null },
      include: {
        customer: true,
        company: true,
        quotation: true,
        relatedProgramme: true,
        items: { orderBy: { sortOrder: 'asc' } },
        taxConfig: true,
      },
    });
    if (!inv) throw new NotFoundException('Invoice not found');

    const docTitle =
      inv.invoiceType === InvoiceType.CREDIT_NOTE
        ? 'FACTURE D AVOIR'
        : 'FACTURE COMMERCIALE';

    const buffer = this.renderLegalPdfDocument({
      docTitle,
      docReference: inv.reference,
      statusLabel: inv.status,
      metadataLines: [
        `Client : ${inv.customer.displayName} (${inv.customer.customerCode})`,
        `Entreprise : ${inv.company?.name || inv.customer.displayName} | ICE : ${inv.company?.ice || inv.customer.ice || 'N/A'}`,
        `Emission : ${inv.issueDate.toISOString().slice(0, 10)} | Echeance : ${inv.dueDate.toISOString().slice(0, 10)} | Conditions : ${inv.paymentTerms}`,
        ...(inv.relatedProgramme
          ? [`Formation rattachee : ${inv.relatedProgramme.reference} - ${inv.relatedProgramme.title}`]
          : []),
      ],
      tableHeader: 'QTE  | DESIGNATION PRESTATION / FORMATION                        | PU HT (MAD) | TOTAL HT (MAD)',
      itemLines: inv.items.map(
        (it) =>
          `${String(it.quantity).padEnd(4)} | ${it.description.slice(0, 56).padEnd(56)} | ${String(it.unitPriceMad).padStart(11)} | ${String(it.lineTotalHt).padStart(13)}`,
      ),
      totalsLines: [
        `Sous-total HT : ${inv.subtotalHt} MAD`,
        ...(Number(inv.discountAmount) > 0
          ? [`Remise accordee : -${inv.discountAmount} MAD`]
          : []),
        `TVA (${inv.taxRatePercent}%) : ${inv.taxAmount} MAD`,
        `TOTAL TTC : ${inv.totalTtc} MAD`,
        `Montant encaisse verifie : ${inv.paidAmountMad} MAD`,
        `SOLDE RESTANT DU : ${inv.balanceDueMad} MAD`,
      ],
      footerLines: [
        inv.taxConfig?.legalMention || '',
        'Arrete la presente facture a la somme TTC indiquee ci-dessus en Dirhams Marocains (MAD).',
        'Reglement par virement bancaire ou cheque barre a l ordre de GROUPE INNOV MAROC.',
      ].filter(Boolean),
    });

    return { filename: `${inv.reference}.pdf`, buffer };
  }

  async issueCreditNote(
    parentInvoiceId: string,
    reason: string,
    actorUserId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "invoices" WHERE id = ${parentInvoiceId}::uuid FOR UPDATE`;
      const parent = await tx.invoice.findFirst({
        where: { id: parentInvoiceId, deletedAt: null },
        include: { items: true },
      });
      if (!parent) throw new NotFoundException('Parent invoice not found');
      if (parent.invoiceType === InvoiceType.CREDIT_NOTE) {
        throw new BadRequestException('Cannot issue a credit note against another credit note');
      }
      if (
        parent.status === InvoiceStatus.CREDITED ||
        parent.status === InvoiceStatus.CANCELLED
      ) {
        throw new BadRequestException(
          `Invoice ${parent.reference} is already ${parent.status} and cannot receive another credit note`,
        );
      }

      const reference = await this.prisma.nextDocumentReference(
        'AVO',
        () => tx.invoice.count({ where: { invoiceType: InvoiceType.CREDIT_NOTE } }),
        tx,
      );
      const alreadyPaidMad = Number(parent.paidAmountMad || 0);
      const creditNoteSummary = reason || `Avoir sur facture ${parent.reference}`;
      const refundNote =
        alreadyPaidMad > 0
          ? ` | Credit client/remboursement a traiter: ${alreadyPaidMad} MAD deja encaisse.`
          : '';

      const creditNote = await tx.invoice.create({
        data: {
          reference,
          invoiceType: InvoiceType.CREDIT_NOTE,
          parentInvoiceId: parent.id,
          customerId: parent.customerId,
          companyId: parent.companyId,
          relatedProgrammeId: parent.relatedProgrammeId,
          relatedSessionId: parent.relatedSessionId,
          assignedEmployeeId: parent.assignedEmployeeId,
          taxConfigId: parent.taxConfigId,
          dueDate: new Date(),
          paymentTerms: 'Avoir immediat',
          paymentTermsDays: 0,
          subtotalHt: parent.subtotalHt,
          discountAmount: parent.discountAmount,
          taxRatePercent: parent.taxRatePercent,
          taxAmount: parent.taxAmount,
          totalTtc: parent.totalTtc,
          paidAmountMad: 0,
          balanceDueMad: 0,
          status: InvoiceStatus.CREDITED,
          notes: `${creditNoteSummary}${refundNote}`,
          items: {
            create: parent.items.map((it) => ({
              programmeId: it.programmeId,
              description: `Avoir: ${it.description}`,
              quantity: it.quantity,
              unitPriceMad: it.unitPriceMad,
              discountPercent: it.discountPercent,
              taxRatePercent: it.taxRatePercent,
              lineTotalHt: it.lineTotalHt,
              lineTotalTtc: it.lineTotalTtc,
              sortOrder: it.sortOrder,
            })),
          },
        },
        include: { items: true, customer: true },
      });

      await tx.invoice.update({
        where: { id: parent.id },
        data: { status: InvoiceStatus.CREDITED, balanceDueMad: 0 },
      });

      await tx.activity.create({
        data: {
          type: ActivityType.INVOICE_ISSUED,
          summary: `Avoir ${creditNote.reference} emis sur facture ${parent.reference}${refundNote}`,
          actorUserId: actorUserId || null,
          customerId: parent.customerId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actorUserId || null,
          action: 'CREDIT_NOTE_ISSUED',
          entityType: 'Invoice',
          entityId: creditNote.id,
          afterJson: {
            parentInvoiceId: parent.id,
            totalTtc: Number(parent.totalTtc),
            alreadyPaidMad,
          } as any,
        },
      });

      return { ...creditNote, refundableCreditMad: alreadyPaidMad };
    });
  }

  async recordPayment(input: {
    invoiceId: string;
    amountMad: number;
    paymentMethod?: PaymentMethod;
    transactionRef?: string;
    paidAt?: string;
    notes?: string;
  }) {
    const amount = Number(input.amountMad);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Payment amount must be strictly positive');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "invoices" WHERE id = ${input.invoiceId}::uuid FOR UPDATE`;
      const invoice = await tx.invoice.findFirst({
        where: { id: input.invoiceId, deletedAt: null },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (
        invoice.status === InvoiceStatus.CANCELLED ||
        invoice.status === InvoiceStatus.CREDITED ||
        invoice.status === InvoiceStatus.PAID
      ) {
        throw new BadRequestException(
          'Cannot record payment against a paid, cancelled or credited invoice',
        );
      }

      const pendingAgg = await tx.payment.aggregate({
        where: {
          invoiceId: invoice.id,
          verificationStatus: {
            in: [PaymentVerificationStatus.PENDING_VERIFICATION, PaymentVerificationStatus.VERIFIED],
          },
        },
        _sum: { amountMad: true, refundedAmountMad: true },
      });
      const alreadyCommitted =
        Number(pendingAgg._sum.amountMad ?? 0) - Number(pendingAgg._sum.refundedAmountMad ?? 0);
      const remainingAllowable = Number((Number(invoice.totalTtc) - alreadyCommitted).toFixed(2));
      if (amount > remainingAllowable + 0.01) {
        throw new BadRequestException(
          `Payment amount (${amount} MAD) exceeds remaining allowable invoice balance (${Math.max(0, remainingAllowable)} MAD)`,
        );
      }

      const reference = await this.prisma.nextDocumentReference(
        'PAY',
        () => tx.payment.count(),
        tx,
      );

      return tx.payment.create({
        data: {
          reference,
          receiptNumber: null,
          invoiceId: invoice.id,
          customerId: invoice.customerId,
          amountMad: amount,
          paymentMethod: input.paymentMethod || PaymentMethod.BANK_TRANSFER,
          transactionRef: input.transactionRef?.trim() || null,
          paidAt: input.paidAt ? new Date(input.paidAt) : new Date(),
          verificationStatus: PaymentVerificationStatus.PENDING_VERIFICATION,
          reconciled: false,
          notes: input.notes || '',
        },
        include: { invoice: true, customer: true },
      });
    });
  }

  async verifyPayment(
    paymentId: string,
    verifierUserId: string,
    approve = true,
    rejectionReason?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "payments" WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { invoice: true },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.reconciled) {
        throw new BadRequestException('Cannot modify an already reconciled payment');
      }
      if (payment.verificationStatus !== PaymentVerificationStatus.PENDING_VERIFICATION) {
        throw new BadRequestException(
          `Payment is already ${payment.verificationStatus} and cannot be re-verified`,
        );
      }

      const newStatus = approve
        ? PaymentVerificationStatus.VERIFIED
        : PaymentVerificationStatus.REJECTED;

      let receiptNumber = payment.receiptNumber;
      if (approve && !receiptNumber) {
        receiptNumber = await this.prisma.nextDocumentReference(
          'REC',
          () => tx.payment.count({ where: { receiptNumber: { not: null } } }),
          tx,
        );
      }

      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          verificationStatus: newStatus,
          receiptNumber: approve ? receiptNumber : null,
          rejectionReason: approve ? null : rejectionReason || 'Rejete lors du controle tresorerie',
          verifiedById: verifierUserId,
          verifiedAt: new Date(),
        },
      });

      const verifiedAgg = await tx.payment.aggregate({
        where: {
          invoiceId: payment.invoiceId,
          verificationStatus: PaymentVerificationStatus.VERIFIED,
        },
        _sum: { amountMad: true, refundedAmountMad: true },
      });

      const totalPaid = Math.max(
        0,
        Number(
          (
            Number(verifiedAgg._sum.amountMad ?? 0) -
            Number(verifiedAgg._sum.refundedAmountMad ?? 0)
          ).toFixed(2),
        ),
      );
      const totalTtc = Number(payment.invoice.totalTtc);
      const balanceDue = Math.max(0, Number((totalTtc - totalPaid).toFixed(2)));

      let invoiceStatus = payment.invoice.status;
      let paidVerifiedAt: Date | null = payment.invoice.paidVerifiedAt;
      let paidVerifiedById: string | null = payment.invoice.paidVerifiedById;

      if (totalPaid >= totalTtc && totalTtc > 0) {
        invoiceStatus = InvoiceStatus.PAID;
        paidVerifiedAt = new Date();
        paidVerifiedById = verifierUserId;
      } else if (totalPaid > 0) {
        invoiceStatus = InvoiceStatus.PARTIALLY_PAID;
      } else if (payment.invoice.dueDate < new Date()) {
        invoiceStatus = InvoiceStatus.OVERDUE;
      } else {
        invoiceStatus = InvoiceStatus.ISSUED;
      }

      const updatedInvoice = await tx.invoice.update({
        where: { id: payment.invoiceId },
        data: {
          paidAmountMad: totalPaid,
          balanceDueMad: balanceDue,
          status: invoiceStatus,
          paidVerifiedAt,
          paidVerifiedById,
        },
      });

      if (approve) {
        await tx.registration.updateMany({
          where: { invoiceId: payment.invoiceId },
          data: {
            paymentStatus: invoiceStatus === InvoiceStatus.PAID ? 'PAID' : 'PARTIAL',
          },
        });

        await tx.activity.create({
          data: {
            type: ActivityType.PAYMENT_RECEIVED,
            summary: `Reglement ${payment.reference} verifie (${payment.amountMad} MAD, recu ${updatedPayment.receiptNumber}) sur facture ${updatedInvoice.reference}`,
            actorUserId: verifierUserId,
            customerId: payment.customerId,
          },
        });

        if (this.outbox) {
          await this.outbox.enqueue(
            {
              aggregateType: 'Payment',
              aggregateId: payment.id,
              eventType: 'PAYMENT_RECEIVED',
              idempotencyKey: `payment-received:${payment.id}`,
              destination: 'NATIVE_AUTOMATION',
              payload: {
                paymentId: payment.id,
                invoiceId: updatedInvoice.id,
                invoiceReference: updatedInvoice.reference,
                receiptNumber: updatedPayment.receiptNumber,
                customerId: payment.customerId,
                amountMad: Number(payment.amountMad),
                invoiceStatus,
              },
            },
            tx,
          );
        }
      }

      return {
        paymentId: payment.id,
        receiptNumber: updatedPayment.receiptNumber,
        verificationStatus: newStatus,
        invoice: updatedInvoice,
      };
    });
  }

  async refundPayment(
    paymentId: string,
    actorUserId: string,
    reason: string,
    amountMad?: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "payments" WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { invoice: true },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.verificationStatus !== PaymentVerificationStatus.VERIFIED) {
        throw new BadRequestException('Only verified payments can be refunded');
      }
      const alreadyRefunded = Number(payment.refundedAmountMad || 0);
      const refundable = Number((Number(payment.amountMad) - alreadyRefunded).toFixed(2));
      if (refundable <= 0) {
        throw new BadRequestException('Payment has already been fully refunded');
      }
      const requestedRefund = amountMad !== undefined ? Number(amountMad) : refundable;
      if (!Number.isFinite(requestedRefund) || requestedRefund <= 0 || requestedRefund > refundable + 0.01) {
        throw new BadRequestException(
          `Refund amount must be between 0.01 and ${refundable} MAD`,
        );
      }

      const nextRefundedTotal = Number((alreadyRefunded + requestedRefund).toFixed(2));
      const updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          refundedAmountMad: nextRefundedTotal,
          refundReason: reason.trim(),
          refundedAt: new Date(),
          refundedById: actorUserId,
        },
      });

      const verifiedAgg = await tx.payment.aggregate({
        where: {
          invoiceId: payment.invoiceId,
          verificationStatus: PaymentVerificationStatus.VERIFIED,
        },
        _sum: { amountMad: true, refundedAmountMad: true },
      });

      const netPaid = Math.max(
        0,
        Number(
          (
            Number(verifiedAgg._sum.amountMad ?? 0) -
            Number(verifiedAgg._sum.refundedAmountMad ?? 0)
          ).toFixed(2),
        ),
      );
      const totalTtc = Number(payment.invoice.totalTtc);
      const balanceDue = Math.max(0, Number((totalTtc - netPaid).toFixed(2)));
      const nextStatus =
        payment.invoice.status === InvoiceStatus.CREDITED ||
        payment.invoice.status === InvoiceStatus.CANCELLED
          ? payment.invoice.status
          : netPaid >= totalTtc && totalTtc > 0
            ? InvoiceStatus.PAID
            : netPaid > 0
              ? InvoiceStatus.PARTIALLY_PAID
              : payment.invoice.dueDate < new Date()
                ? InvoiceStatus.OVERDUE
                : InvoiceStatus.ISSUED;

      const updatedInvoice = await tx.invoice.update({
        where: { id: payment.invoiceId },
        data: {
          paidAmountMad: netPaid,
          balanceDueMad: balanceDue,
          status: nextStatus,
        },
      });

      await tx.activity.create({
        data: {
          type: ActivityType.STATUS_CHANGE,
          summary: `Remboursement ${requestedRefund} MAD sur paiement ${payment.reference} (${reason.trim()})`,
          actorUserId,
          customerId: payment.customerId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          action: 'PAYMENT_REFUNDED',
          entityType: 'Payment',
          entityId: payment.id,
          afterJson: {
            refundAmountMad: requestedRefund,
            refundedAmountTotalMad: nextRefundedTotal,
            reason: reason.trim(),
            invoiceBalanceDueMad: balanceDue,
          } as any,
        },
      });

      return {
        payment: updatedPayment,
        refundedAmountMad: requestedRefund,
        invoice: updatedInvoice,
      };
    });
  }

  async reconcilePayment(
    paymentId: string,
    reconcilerUserId: string,
    bankStatementRef: string,
  ) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { invoice: true },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.verificationStatus !== PaymentVerificationStatus.VERIFIED) {
      throw new BadRequestException(
        'Only verified payments can be reconciled against bank statements',
      );
    }

    const updated = await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        reconciled: true,
        reconciledAt: new Date(),
        reconciledById: reconcilerUserId,
        bankStatementRef: bankStatementRef?.trim() || `REL-${new Date().toISOString().slice(0, 10)}`,
      },
      include: { invoice: true, customer: true },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.PAYMENT_RECONCILED,
        summary: `Rapprochement bancaire valide pour ${updated.reference} (releve: ${updated.bankStatementRef})`,
        actorUserId: reconcilerUserId,
        customerId: updated.customerId,
      },
    });

    return updated;
  }

  async generatePaymentReceiptPdf(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        invoice: true,
        customer: true,
        verifiedBy: { select: { firstName: true, lastName: true } },
      },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.verificationStatus !== PaymentVerificationStatus.VERIFIED) {
      throw new BadRequestException(
        'Payment receipt PDF is only issued after payment verification',
      );
    }

    const docRef = payment.receiptNumber || payment.reference;
    const buffer = this.renderLegalPdfDocument({
      docTitle: 'RECU OFFICIEL DE REGLEMENT',
      docReference: docRef,
      statusLabel: payment.reconciled ? 'VERIFIED & RECONCILED' : 'VERIFIED',
      metadataLines: [
        `Client : ${payment.customer.displayName} (${payment.customer.customerCode})`,
        `Facture concernee : ${payment.invoice.reference} (Total TTC : ${payment.invoice.totalTtc} MAD)`,
        `Reference reglement : ${payment.reference} | Mode : ${payment.paymentMethod}`,
        `Reference transaction : ${payment.transactionRef || 'N/A'} | Releve bancaire : ${payment.bankStatementRef || 'En attente rapprochement'}`,
        `Date de paiement : ${payment.paidAt.toISOString().slice(0, 10)} | Verifie par : ${payment.verifiedBy ? `${payment.verifiedBy.firstName} ${payment.verifiedBy.lastName}` : 'Controle Finance'}`,
      ],
      tableHeader: 'REF PAIEMENT   | FACTURE         | MODE DE PAIEMENT       | MONTANT VERIFIE (MAD)',
      itemLines: [
        `${payment.reference.padEnd(14)} | ${payment.invoice.reference.padEnd(15)} | ${payment.paymentMethod.padEnd(22)} | ${String(payment.amountMad).padStart(21)}`,
      ],
      totalsLines: [
        `Montant du present recu : ${payment.amountMad} MAD`,
        `Cumul verifie sur facture ${payment.invoice.reference} : ${payment.invoice.paidAmountMad} MAD`,
        `Solde restant sur facture : ${payment.invoice.balanceDueMad} MAD`,
      ],
      footerLines: [
        'Ce recu atteste la verification effective de l encaissement par le service financier INNOV MAROC.',
      ],
    });

    return { filename: `${docRef}.pdf`, buffer };
  }

  async listPayments(query: {
    page?: number;
    pageSize?: number;
    search?: string;
    verificationStatus?: PaymentVerificationStatus;
    paymentMethod?: PaymentMethod;
    reconciled?: string;
    customerId?: string;
    from?: string;
    to?: string;
  }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 20));
    const where: Prisma.PaymentWhereInput = {
      ...(query.verificationStatus
        ? { verificationStatus: query.verificationStatus }
        : {}),
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(query.reconciled !== undefined && query.reconciled !== ''
        ? { reconciled: query.reconciled === 'true' }
        : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.from || query.to
        ? {
            paidAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { reference: { contains: q, mode: 'insensitive' } },
        { receiptNumber: { contains: q, mode: 'insensitive' } },
        { transactionRef: { contains: q, mode: 'insensitive' } },
        { bankStatementRef: { contains: q, mode: 'insensitive' } },
        { invoice: { reference: { contains: q, mode: 'insensitive' } } },
        { customer: { displayName: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where,
        include: {
          invoice: {
            select: {
              id: true,
              reference: true,
              totalTtc: true,
              paidAmountMad: true,
              balanceDueMad: true,
              status: true,
            },
          },
          customer: {
            select: { id: true, customerCode: true, displayName: true, ice: true },
          },
          verifiedBy: { select: { id: true, firstName: true, lastName: true } },
          reconciledBy: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { paidAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async listExpenses(query: {
    page?: number;
    pageSize?: number;
    search?: string;
    category?: ExpenseCategory;
    status?: ExpenseStatus;
    from?: string;
    to?: string;
  }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 20));
    const where: Prisma.ExpenseWhereInput = {
      deletedAt: null,
      ...(query.category ? { category: query.category } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to
        ? {
            expenseDate: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { reference: { contains: q, mode: 'insensitive' } },
        { vendorName: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.expense.count({ where }),
      this.prisma.expense.findMany({
        where,
        include: {
          relatedProgramme: { select: { id: true, reference: true, title: true } },
          relatedSession: { select: { id: true, reference: true } },
          createdBy: { select: { id: true, firstName: true, lastName: true } },
          approvedBy: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { expenseDate: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async createExpense(
    input: {
      category: ExpenseCategory;
      vendorName: string;
      description: string;
      amountHt: number;
      taxRatePercent?: number;
      expenseDate?: string;
      paymentMethod?: PaymentMethod;
      status?: ExpenseStatus;
      relatedProgrammeId?: string;
      relatedSessionId?: string;
      notes?: string;
    },
    actorUserId: string,
    canApprove = false,
  ) {
    const ht = Number(input.amountHt);
    if (!Number.isFinite(ht) || ht <= 0) {
      throw new BadRequestException('Expense amountHt must be strictly positive');
    }
    const taxRate = Number(input.taxRatePercent ?? 20);
    const taxAmount = Number(((ht * taxRate) / 100).toFixed(2));
    const totalTtc = Number((ht + taxAmount).toFixed(2));
    const reference = await this.prisma.nextDocumentReference('EXP', () =>
      this.prisma.expense.count(),
    );
    const status = input.status || ExpenseStatus.DRAFT;
    if (
      (status === ExpenseStatus.APPROVED || status === ExpenseStatus.PAID) &&
      !canApprove
    ) {
      throw new ForbiddenException(
        'Creating an expense directly as APPROVED or PAID requires finance:approve permission',
      );
    }

    const expense = await this.prisma.expense.create({
      data: {
        reference,
        category: input.category || ExpenseCategory.TRAINER_FEES,
        vendorName: input.vendorName.trim(),
        description: input.description.trim(),
        amountHt: ht,
        taxRatePercent: taxRate,
        taxAmount,
        totalTtc,
        expenseDate: input.expenseDate ? new Date(input.expenseDate) : new Date(),
        paymentMethod: input.paymentMethod || PaymentMethod.BANK_TRANSFER,
        status,
        relatedProgrammeId: input.relatedProgrammeId || null,
        relatedSessionId: input.relatedSessionId || null,
        createdById: actorUserId,
        approvedById:
          status === ExpenseStatus.APPROVED || status === ExpenseStatus.PAID
            ? actorUserId
            : null,
        approvedAt:
          status === ExpenseStatus.APPROVED || status === ExpenseStatus.PAID
            ? new Date()
            : null,
        paidAt: status === ExpenseStatus.PAID ? new Date() : null,
        notes: input.notes || '',
      },
      include: { relatedProgramme: true, relatedSession: true },
    });

    await this.prisma.activity.create({
      data: {
        type: ActivityType.EXPENSE_RECORDED,
        summary: `Charge ${expense.reference} enregistree (${expense.vendorName}, ${expense.totalTtc} MAD TTC, ${expense.status})`,
        actorUserId,
      },
    });

    return expense;
  }

  async updateExpenseStatus(
    expenseId: string,
    status: ExpenseStatus,
    actorUserId: string,
  ) {
    const exp = await this.prisma.expense.findFirst({
      where: { id: expenseId, deletedAt: null },
    });
    if (!exp) throw new NotFoundException('Expense not found');

    return this.prisma.expense.update({
      where: { id: expenseId },
      data: {
        status,
        ...(status === ExpenseStatus.APPROVED || status === ExpenseStatus.PAID
          ? { approvedById: actorUserId, approvedAt: new Date() }
          : {}),
        ...(status === ExpenseStatus.PAID ? { paidAt: new Date() } : {}),
      },
    });
  }

  async getFinanceOverview(from?: string, to?: string) {
    await this.refreshDocumentExpirationsAndOverdues();
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfPrevMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    const dateFilterPayments: Prisma.PaymentWhereInput =
      from || to
        ? {
            paidAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
            },
          }
        : {};

    const dateFilterExpenses: Prisma.ExpenseWhereInput =
      from || to
        ? {
            expenseDate: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
            },
          }
        : {};

    const [
      totalVerifiedPaymentsAgg,
      monthVerifiedPaymentsAgg,
      prevMonthVerifiedPaymentsAgg,
      outstandingAgg,
      overdueAgg,
      pendingQuotesCount,
      pendingPaymentsAgg,
      unreconciledAgg,
      totalExpensesAgg,
      monthExpensesAgg,
      sixMonthInvoices,
      sixMonthPayments,
      sixMonthExpenses,
      activeInvoicesWithCategory,
      financialActivities,
    ] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          verificationStatus: PaymentVerificationStatus.VERIFIED,
          ...dateFilterPayments,
        },
        _sum: { amountMad: true },
        _count: { _all: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          verificationStatus: PaymentVerificationStatus.VERIFIED,
          paidAt: { gte: startOfMonth },
        },
        _sum: { amountMad: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          verificationStatus: PaymentVerificationStatus.VERIFIED,
          paidAt: { gte: startOfPrevMonth, lte: endOfPrevMonth },
        },
        _sum: { amountMad: true },
      }),
      this.prisma.invoice.aggregate({
        where: {
          deletedAt: null,
          invoiceType: InvoiceType.INVOICE,
          status: {
            in: [
              InvoiceStatus.ISSUED,
              InvoiceStatus.SENT,
              InvoiceStatus.PARTIALLY_PAID,
              InvoiceStatus.OVERDUE,
            ],
          },
        },
        _sum: { balanceDueMad: true },
        _count: { _all: true },
      }),
      this.prisma.invoice.aggregate({
        where: {
          deletedAt: null,
          invoiceType: InvoiceType.INVOICE,
          status: InvoiceStatus.OVERDUE,
        },
        _sum: { balanceDueMad: true },
        _count: { _all: true },
      }),
      this.prisma.quotation.count({
        where: {
          deletedAt: null,
          status: {
            in: [
              QuotationStatus.DRAFT,
              QuotationStatus.PENDING_APPROVAL,
              QuotationStatus.SENT,
            ],
          },
        },
      }),
      this.prisma.payment.aggregate({
        where: { verificationStatus: PaymentVerificationStatus.PENDING_VERIFICATION },
        _sum: { amountMad: true },
        _count: { _all: true },
      }),
      this.prisma.payment.aggregate({
        where: {
          verificationStatus: PaymentVerificationStatus.VERIFIED,
          reconciled: false,
        },
        _sum: { amountMad: true },
        _count: { _all: true },
      }),
      this.prisma.expense.aggregate({
        where: {
          deletedAt: null,
          status: { in: [ExpenseStatus.APPROVED, ExpenseStatus.PAID] },
          ...dateFilterExpenses,
        },
        _sum: { totalTtc: true },
      }),
      this.prisma.expense.aggregate({
        where: {
          deletedAt: null,
          status: { in: [ExpenseStatus.APPROVED, ExpenseStatus.PAID] },
          expenseDate: { gte: startOfMonth },
        },
        _sum: { totalTtc: true },
      }),
      this.prisma.invoice.findMany({
        where: {
          deletedAt: null,
          invoiceType: InvoiceType.INVOICE,
          status: { notIn: [InvoiceStatus.CANCELLED, InvoiceStatus.CREDITED, InvoiceStatus.DRAFT] },
          issueDate: { gte: new Date(now.getFullYear(), now.getMonth() - 5, 1) },
        },
        select: { issueDate: true, totalTtc: true },
      }),
      this.prisma.payment.findMany({
        where: {
          verificationStatus: PaymentVerificationStatus.VERIFIED,
          paidAt: { gte: new Date(now.getFullYear(), now.getMonth() - 5, 1) },
        },
        select: { paidAt: true, amountMad: true },
      }),
      this.prisma.expense.findMany({
        where: {
          deletedAt: null,
          status: { in: [ExpenseStatus.APPROVED, ExpenseStatus.PAID] },
          expenseDate: { gte: new Date(now.getFullYear(), now.getMonth() - 5, 1) },
        },
        select: { expenseDate: true, totalTtc: true },
      }),
      this.prisma.invoice.findMany({
        where: {
          deletedAt: null,
          invoiceType: InvoiceType.INVOICE,
          status: { notIn: [InvoiceStatus.CANCELLED, InvoiceStatus.CREDITED, InvoiceStatus.DRAFT] },
        },
        include: {
          customer: { select: { id: true, customerCode: true, displayName: true } },
          relatedProgramme: {
            include: { category: { select: { id: true, name: true } } },
          },
          items: {
            include: {
              programme: {
                include: { category: { select: { id: true, name: true } } },
              },
            },
          },
        },
      }),
      this.prisma.activity.findMany({
        where: {
          type: {
            in: [
              ActivityType.QUOTATION_CREATED,
              ActivityType.INVOICE_ISSUED,
              ActivityType.PAYMENT_RECEIVED,
              ActivityType.PAYMENT_RECONCILED,
              ActivityType.EXPENSE_RECORDED,
            ],
          },
        },
        include: {
          actorUser: { select: { firstName: true, lastName: true, email: true } },
          customer: { select: { id: true, customerCode: true, displayName: true } },
        },
        orderBy: { occurredAt: 'desc' },
        take: 30,
      }),
    ]);

    const monthBuckets = new Map<
      string,
      {
        monthKey: string;
        monthLabel: string;
        invoicedMad: number;
        collectedMad: number;
        expensesMad: number;
        netCashFlowMad: number;
      }
    >();

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('fr-MA', { month: 'short', year: 'numeric' });
      monthBuckets.set(key, {
        monthKey: key,
        monthLabel: label,
        invoicedMad: 0,
        collectedMad: 0,
        expensesMad: 0,
        netCashFlowMad: 0,
      });
    }

    for (const inv of sixMonthInvoices) {
      const key = `${inv.issueDate.getFullYear()}-${String(inv.issueDate.getMonth() + 1).padStart(2, '0')}`;
      const b = monthBuckets.get(key);
      if (b) b.invoicedMad = Number((b.invoicedMad + Number(inv.totalTtc)).toFixed(2));
    }
    for (const pay of sixMonthPayments) {
      const key = `${pay.paidAt.getFullYear()}-${String(pay.paidAt.getMonth() + 1).padStart(2, '0')}`;
      const b = monthBuckets.get(key);
      if (b) b.collectedMad = Number((b.collectedMad + Number(pay.amountMad)).toFixed(2));
    }
    for (const exp of sixMonthExpenses) {
      const key = `${exp.expenseDate.getFullYear()}-${String(exp.expenseDate.getMonth() + 1).padStart(2, '0')}`;
      const b = monthBuckets.get(key);
      if (b) b.expensesMad = Number((b.expensesMad + Number(exp.totalTtc)).toFixed(2));
    }
    for (const b of monthBuckets.values()) {
      b.netCashFlowMad = Number((b.collectedMad - b.expensesMad).toFixed(2));
    }

    const byCategoryMap = new Map<string, { category: string; invoicedMad: number; collectedMad: number }>();
    const byCustomerMap = new Map<
      string,
      {
        customerId: string;
        customerCode: string;
        displayName: string;
        invoicedMad: number;
        collectedMad: number;
        outstandingMad: number;
        invoicesCount: number;
      }
    >();
    const byProgrammeMap = new Map<
      string,
      {
        programmeId: string;
        reference: string;
        title: string;
        categoryName: string;
        invoicedMad: number;
        collectedMad: number;
        invoicesCount: number;
      }
    >();

    for (const inv of activeInvoicesWithCategory) {
      const totalTtc = Number(inv.totalTtc);
      const paidMad = Number(inv.paidAmountMad);
      const balMad = Number(inv.balanceDueMad);

      const custEntry = byCustomerMap.get(inv.customerId) || {
        customerId: inv.customer.id,
        customerCode: inv.customer.customerCode,
        displayName: inv.customer.displayName,
        invoicedMad: 0,
        collectedMad: 0,
        outstandingMad: 0,
        invoicesCount: 0,
      };
      custEntry.invoicedMad = Number((custEntry.invoicedMad + totalTtc).toFixed(2));
      custEntry.collectedMad = Number((custEntry.collectedMad + paidMad).toFixed(2));
      custEntry.outstandingMad = Number((custEntry.outstandingMad + balMad).toFixed(2));
      custEntry.invoicesCount += 1;
      byCustomerMap.set(inv.customerId, custEntry);

      const prog = inv.relatedProgramme || inv.items.find((i) => i.programme)?.programme || null;
      const categoryName = prog?.category?.name || 'Prestations Sur-Mesure / Conseil';
      const catEntry = byCategoryMap.get(categoryName) || {
        category: categoryName,
        invoicedMad: 0,
        collectedMad: 0,
      };
      catEntry.invoicedMad = Number((catEntry.invoicedMad + totalTtc).toFixed(2));
      catEntry.collectedMad = Number((catEntry.collectedMad + paidMad).toFixed(2));
      byCategoryMap.set(categoryName, catEntry);

      if (prog) {
        const pEntry = byProgrammeMap.get(prog.id) || {
          programmeId: prog.id,
          reference: prog.reference,
          title: prog.title,
          categoryName,
          invoicedMad: 0,
          collectedMad: 0,
          invoicesCount: 0,
        };
        pEntry.invoicedMad = Number((pEntry.invoicedMad + totalTtc).toFixed(2));
        pEntry.collectedMad = Number((pEntry.collectedMad + paidMad).toFixed(2));
        pEntry.invoicesCount += 1;
        byProgrammeMap.set(prog.id, pEntry);
      }
    }

    const totalCollected = Number(totalVerifiedPaymentsAgg._sum.amountMad ?? 0);
    const monthlyCollected = Number(monthVerifiedPaymentsAgg._sum.amountMad ?? 0);
    const prevMonthlyCollected = Number(prevMonthVerifiedPaymentsAgg._sum.amountMad ?? 0);
    const totalExpenses = Number(totalExpensesAgg._sum.totalTtc ?? 0);
    const monthlyExpenses = Number(monthExpensesAgg._sum.totalTtc ?? 0);

    const monthOverMonthPercent =
      prevMonthlyCollected > 0
        ? Number(
            (((monthlyCollected - prevMonthlyCollected) / prevMonthlyCollected) * 100).toFixed(1),
          )
        : null;

    return {
      verifiedRevenueMad: totalCollected,
      monthlyRevenueMad: monthlyCollected,
      previousMonthRevenueMad: prevMonthlyCollected,
      monthOverMonthPercent,
      verifiedPaymentsCount: totalVerifiedPaymentsAgg._count._all,
      outstandingBalanceMad: Number(outstandingAgg._sum.balanceDueMad ?? 0),
      openInvoicesCount: outstandingAgg._count._all,
      overdueInvoicesCount: overdueAgg._count._all,
      overdueAmountMad: Number(overdueAgg._sum.balanceDueMad ?? 0),
      pendingQuotationsCount: pendingQuotesCount,
      unverifiedPaymentsCount: pendingPaymentsAgg._count._all,
      unverifiedPaymentsAmountMad: Number(pendingPaymentsAgg._sum.amountMad ?? 0),
      unreconciledPaymentsCount: unreconciledAgg._count._all,
      unreconciledPaymentsAmountMad: Number(unreconciledAgg._sum.amountMad ?? 0),
      totalExpensesMad: totalExpenses,
      monthlyExpensesMad: monthlyExpenses,
      cashFlow: {
        totalInflowsMad: totalCollected,
        totalOutflowsMad: totalExpenses,
        netCashFlowMad: Number((totalCollected - totalExpenses).toFixed(2)),
        monthlyInflowsMad: monthlyCollected,
        monthlyOutflowsMad: monthlyExpenses,
        monthlyNetCashFlowMad: Number((monthlyCollected - monthlyExpenses).toFixed(2)),
      },
      revenueEvolution: Array.from(monthBuckets.values()),
      revenueByCategory: Array.from(byCategoryMap.values()).sort(
        (a, b) => b.invoicedMad - a.invoicedMad,
      ),
      revenueByCustomer: Array.from(byCustomerMap.values())
        .sort((a, b) => b.invoicedMad - a.invoicedMad)
        .slice(0, 15),
      revenueByProgramme: Array.from(byProgrammeMap.values())
        .sort((a, b) => b.invoicedMad - a.invoicedMad)
        .slice(0, 15),
      financialTimeline: financialActivities,
    };
  }
}
