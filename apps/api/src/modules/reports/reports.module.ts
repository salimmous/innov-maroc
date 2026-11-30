import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import {
  ActivityType,
  IntegrationConnectionState,
  InvoiceStatus,
  InvoiceType,
  LeadStatus,
  PaymentVerificationStatus,
  PriorityLevel,
  QuotationStatus,
  RegistrationStatus,
  SessionStatus,
  TaskStatus,
  TaskType,
  WhatsappConversationState,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EscalateActionDto, ResolveAlertDto } from './dto/reports.dto';

export type ExecutivePersona =
  | 'CEO'
  | 'MANAGER'
  | 'COMMERCIAL'
  | 'TRAINING_MANAGER'
  | 'FINANCE'
  | 'EMPLOYEE';

export interface ProactiveActionAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category:
    | 'COMMUNICATION'
    | 'CRM_SLA'
    | 'QUOTATION'
    | 'FINANCE'
    | 'TRAINING'
    | 'WORKLOAD'
    | 'AI_GOVERNANCE'
    | 'INTEGRATION';
  title: string;
  detail: string;
  ownerName?: string;
  assigneeId?: string | null;
  suggestedAction: string;
  suggestedMessage?: string;
  href: string;
  entityType?: string;
  entityId?: string;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async sweepOverdueInvoices(): Promise<void> {
    await this.prisma.invoice.updateMany({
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
        dueDate: { lt: new Date() },
        balanceDueMad: { gt: 0 },
      },
      data: { status: InvoiceStatus.OVERDUE },
    });
  }

  private resolvePersona(user: AuthenticatedUser): ExecutivePersona {
    if (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER')
    ) {
      return 'CEO';
    }
    if (user.roles.includes('FINANCE')) return 'FINANCE';
    if (user.roles.includes('TRAINING_MANAGER')) return 'TRAINING_MANAGER';
    if (user.roles.includes('MANAGER') || user.roles.includes('SALES_MANAGER') || user.roles.includes('MARKETING')) {
      return 'MANAGER';
    }
    if (user.roles.includes('COMMERCIAL')) return 'COMMERCIAL';
    return 'EMPLOYEE';
  }

  async getExecutiveDashboard(user: AuthenticatedUser, from?: string, to?: string) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const slaCutoff24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const rangeStart = from ? new Date(from) : startOfMonth;
    const rangeEnd = to ? new Date(`${to}T23:59:59.999Z`) : now;

    const isDirector =
      user.roles.includes('SUPER_ADMIN') || user.roles.includes('COMPANY_OWNER');
    const canSeeFinance = isDirector || user.permissions.includes('finance:read');
    const canSeeCrm = isDirector || canSeeFinance || user.permissions.includes('crm:read');
    const canSeeComms = isDirector || user.permissions.includes('communications:read');

    const [
      totalLeads,
      newLeadsInRange,
      newLeadsToday,
      wonLeads,
      leadsBySourceRaw,
      leadsByCategoryRaw,
      neglectedLeads,
      activeCustomers,
      unansweredEmailThreads,
      unansweredWaConvos,
      upcomingSessionsList,
      activeParticipants,
      waitlistedParticipants,
      certificatesCount,
      aiRunsCount,
      pendingAiExecutions,
      automationRunsCount,
      waitingAutomations,
      deadLetterAutomations,
      attentionTasks,
      recentActivities,
      sources,
      categories,
      pipelines,
      openOpportunities,
      employees,
      campaignsCount,
      erroredIntegrations,
      myOpenTasks,
      myOverdueTasksCount,
      myLeads,
      myUnreadNotifsCount,
    ] = await Promise.all([
      this.prisma.lead.count({
        where: { deletedAt: null, status: { not: LeadStatus.MERGED } },
      }),
      this.prisma.lead.count({
        where: {
          deletedAt: null,
          status: { not: LeadStatus.MERGED },
          createdAt: { gte: rangeStart, lte: rangeEnd },
        },
      }),
      this.prisma.lead.count({
        where: { deletedAt: null, createdAt: { gte: startOfToday } },
      }),
      this.prisma.lead.count({
        where: { deletedAt: null, status: LeadStatus.WON },
      }),
      this.prisma.lead.groupBy({
        by: ['sourceId'],
        where: { deletedAt: null, createdAt: { gte: rangeStart, lte: rangeEnd } },
        _count: { _all: true },
      }),
      this.prisma.lead.groupBy({
        by: ['interestedCategoryId'],
        where: { deletedAt: null, createdAt: { gte: rangeStart, lte: rangeEnd } },
        _count: { _all: true },
      }),
      this.prisma.lead.findMany({
        where: {
          deletedAt: null,
          status: { notIn: [LeadStatus.WON, LeadStatus.LOST, LeadStatus.MERGED] },
          OR: [
            { nextFollowUpAt: { lte: now } },
            { lastContactAt: null, createdAt: { lte: slaCutoff24h } },
          ],
        },
        include: {
          owner: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 15,
      }),
      this.prisma.customer.count({
        where: { deletedAt: null, lifecycleStage: { in: ['ACTIVE', 'VIP'] } },
      }),
      this.prisma.emailThread.findMany({
        where: { isAnswered: false },
        include: { contact: true, lead: true },
        orderBy: { lastMessageAt: 'asc' },
        take: 10,
      }),
      this.prisma.whatsappConversation.findMany({
        where: {
          state: {
            in: [
              WhatsappConversationState.NEW,
              WhatsappConversationState.WAITING_FOR_EMPLOYEE,
            ],
          },
        },
        include: { contact: true, lead: true },
        orderBy: { lastMessageAt: 'asc' },
        take: 10,
      }),
      this.prisma.trainingSession.findMany({
        where: {
          deletedAt: null,
          startDate: { gte: startOfToday },
          status: {
            in: [
              SessionStatus.PLANNED,
              SessionStatus.OPEN,
              SessionStatus.CONFIRMED,
              SessionStatus.IN_PROGRESS,
            ],
          },
        },
        include: {
          programme: { select: { id: true, reference: true, title: true } },
          trainer: { select: { id: true, firstName: true, lastName: true } },
          location: { select: { name: true } },
          _count: { select: { registrations: true } },
        },
        orderBy: { startDate: 'asc' },
        take: 15,
      }),
      this.prisma.registration.count({
        where: {
          status: { in: [RegistrationStatus.CONFIRMED, RegistrationStatus.COMPLETED] },
        },
      }),
      this.prisma.registration.count({
        where: { status: RegistrationStatus.WAITLISTED },
      }),
      this.prisma.certificate.count(),
      this.prisma.aiAgentExecution.count({
        where: { createdAt: { gte: rangeStart, lte: rangeEnd } },
      }),
      this.prisma.aiAgentExecution.findMany({
        where: { approvalStatus: 'PENDING_APPROVAL' },
        include: { agent: { select: { name: true, slug: true } } },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      this.prisma.automationExecution.count({
        where: { createdAt: { gte: rangeStart, lte: rangeEnd } },
      }),
      this.prisma.automationExecution.findMany({
        where: { status: 'WAITING_APPROVAL' },
        include: { workflow: { select: { name: true } } },
        take: 8,
      }),
      this.prisma.automationExecution.count({
        where: { status: 'DEAD_LETTER' },
      }),
      this.prisma.task.findMany({
        where: {
          deletedAt: null,
          status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.OVERDUE] },
        },
        include: {
          assignee: { select: { id: true, firstName: true, lastName: true } },
          customer: { select: { id: true, displayName: true } },
          lead: { select: { id: true, reference: true, fullName: true } },
        },
        orderBy: { dueAt: 'asc' },
        take: 15,
      }),
      this.prisma.activity.findMany({
        include: {
          actorUser: { select: { firstName: true, lastName: true } },
          customer: { select: { id: true, displayName: true, customerCode: true } },
        },
        orderBy: { occurredAt: 'desc' },
        take: 20,
      }),
      this.prisma.leadSource.findMany(),
      this.prisma.trainingCategory.findMany({ select: { id: true, name: true } }),
      this.prisma.pipeline.findMany({
        where: { isActive: true },
        include: {
          stages: {
            orderBy: { sortOrder: 'asc' },
            include: { _count: { select: { leads: true, opportunities: true } } },
          },
        },
      }),
      this.prisma.opportunity.findMany({
        where: { deletedAt: null, status: 'OPEN' },
        include: {
          customer: { select: { id: true, displayName: true, customerCode: true } },
          stage: { select: { name: true, winProbability: true } },
          owner: { select: { firstName: true, lastName: true } },
        },
        orderBy: [{ probability: 'desc' }, { amountMad: 'desc' }],
        take: 10,
      }),
      this.prisma.employee.findMany({
        where: { deletedAt: null },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true, isActive: true } },
          department: { select: { id: true, name: true, code: true } },
          primaryRole: { select: { code: true, name: true } },
        },
      }),
      this.prisma.campaign.count(),
      this.prisma.integrationAccount.findMany({
        where: {
          connectionState: IntegrationConnectionState.SYNCHRONIZATION_ERROR,
        },
      }),
      this.prisma.task.findMany({
        where: {
          deletedAt: null,
          assigneeId: user.id,
          status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.OVERDUE] },
        },
        orderBy: { dueAt: 'asc' },
        take: 12,
      }),
      this.prisma.task.count({
        where: {
          deletedAt: null,
          assigneeId: user.id,
          status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.OVERDUE] },
          dueAt: { lt: now },
        },
      }),
      this.prisma.lead.findMany({
        where: {
          deletedAt: null,
          ownerId: user.id,
          status: { notIn: [LeadStatus.WON, LeadStatus.LOST, LeadStatus.MERGED] },
        },
        orderBy: { nextFollowUpAt: 'asc' },
        take: 10,
      }),
      this.prisma.notification.count({
        where: { userId: user.id, isRead: false },
      }),
    ]);

    const sourceNameMap = new Map(sources.map((s) => [s.id, s.name]));
    const catNameMap = new Map(categories.map((c) => [c.id, c.name]));

    const stageAmounts = canSeeCrm
      ? await this.prisma.opportunity.groupBy({
          by: ['stageId'],
          where: { deletedAt: null, status: 'OPEN', stageId: { not: null } },
          _sum: { amountMad: true },
        })
      : [];
    const stageAmountMap = new Map(
      stageAmounts
        .filter((s) => s.stageId)
        .map((s) => [String(s.stageId), Number(s._sum.amountMad ?? 0)]),
    );

    // Batch employee performance & workload computation (eliminates 4xN N+1 queries)
    const empUserIds = employees.map((e) => e.userId);
    const [empLeadsGrp, empOpenTasksGrp, empOverdueGrp, empWonDealsGrp] =
      empUserIds.length > 0
        ? await Promise.all([
            this.prisma.lead.groupBy({
              by: ['ownerId'],
              where: { ownerId: { in: empUserIds }, deletedAt: null },
              _count: { _all: true },
            }),
            this.prisma.task.groupBy({
              by: ['assigneeId'],
              where: {
                assigneeId: { in: empUserIds },
                deletedAt: null,
                status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.OVERDUE] },
              },
              _count: { _all: true },
            }),
            this.prisma.task.groupBy({
              by: ['assigneeId'],
              where: {
                assigneeId: { in: empUserIds },
                deletedAt: null,
                status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.OVERDUE] },
                dueAt: { lt: now },
              },
              _count: { _all: true },
            }),
            this.prisma.deal.groupBy({
              by: ['ownerId'],
              where: { ownerId: { in: empUserIds }, status: 'WON', deletedAt: null },
              _count: { _all: true },
            }),
          ])
        : [[], [], [], []];

    const toCountMap = <T extends Record<string, any>>(rows: T[], key: keyof T) =>
      new Map(rows.filter((r) => r[key]).map((r) => [String(r[key]), Number(r._count?._all ?? 0)]));
    const empLeadsMap = toCountMap(empLeadsGrp, 'ownerId');
    const empOpenMap = toCountMap(empOpenTasksGrp, 'assigneeId');
    const empOverdueMap = toCountMap(empOverdueGrp, 'assigneeId');
    const empWonMap = toCountMap(empWonDealsGrp, 'ownerId');

    const employeePerformance = employees.map((emp) => {
      const assignedLeads = empLeadsMap.get(emp.userId) ?? 0;
      const openTasks = empOpenMap.get(emp.userId) ?? 0;
      const overdueTasks = empOverdueMap.get(emp.userId) ?? 0;
      const wonDeals = empWonMap.get(emp.userId) ?? 0;
      const capacity = Math.max(1, emp.workloadCapacity || 40);
      const workloadPercent = Math.min(
        100,
        Math.round(((openTasks * 3 + assignedLeads) / capacity) * 100),
      );
      return {
        employeeId: emp.id,
        userId: emp.userId,
        employeeCode: emp.employeeCode,
        name: `${emp.user.firstName} ${emp.user.lastName}`.trim(),
        email: emp.user.email,
        jobPosition: emp.jobPosition,
        department: emp.department?.name || 'Direction & Transverse',
        roleCode: emp.primaryRole?.code || 'EMPLOYEE',
        assignedLeads,
        openTasks,
        overdueTasks,
        wonDeals,
        workloadCapacity: capacity,
        workloadPercent,
      };
    });

    // Finance metrics & 6-month revenue evolution (gated by finance permission)
    let financeBlock: Record<string, number> | null = null;
    let totalRevenueMad = 0;
    let monthlyRevenueMad = 0;
    let outstandingPaymentsMad = 0;
    let overdueInvoicesList: any[] = [];
    let unansweredSentQuotes: any[] = [];
    let dueSoonInvoices: any[] = [];
    const revenueEvolution: Array<{
      monthKey: string;
      monthLabel: string;
      invoicedMad: number;
      collectedMad: number;
    }> = [];

    if (canSeeFinance) {
      const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      const [
        pendingQuotations,
        pendingPayments,
        totalVerifiedAgg,
        monthlyRevenueAgg,
        outstandingInvoicesAgg,
        overdueInvoicesRaw,
        sentQuotesRaw,
        dueSoonInvoicesRaw,
        sixMonthInvs,
        sixMonthPays,
      ] = await Promise.all([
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
        this.prisma.payment.count({
          where: { verificationStatus: PaymentVerificationStatus.PENDING_VERIFICATION },
        }),
        this.prisma.payment.aggregate({
          where: { verificationStatus: PaymentVerificationStatus.VERIFIED },
          _sum: { amountMad: true },
        }),
        this.prisma.payment.aggregate({
          where: {
            verificationStatus: PaymentVerificationStatus.VERIFIED,
            paidAt: { gte: startOfMonth },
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
        }),
        this.prisma.invoice.findMany({
          where: {
            deletedAt: null,
            invoiceType: InvoiceType.INVOICE,
            status: InvoiceStatus.OVERDUE,
            balanceDueMad: { gt: 0 },
          },
          include: {
            customer: { select: { id: true, displayName: true } },
            assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { dueDate: 'asc' },
          take: 10,
        }),
        this.prisma.quotation.findMany({
          where: {
            deletedAt: null,
            status: QuotationStatus.SENT,
          },
          include: {
            customer: { select: { id: true, displayName: true } },
            assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { issueDate: 'asc' },
          take: 8,
        }),
        this.prisma.invoice.findMany({
          where: {
            deletedAt: null,
            invoiceType: InvoiceType.INVOICE,
            balanceDueMad: { gt: 0 },
            dueDate: { gte: startOfToday, lte: in14Days },
          },
          include: { customer: { select: { displayName: true } } },
          orderBy: { dueDate: 'asc' },
          take: 8,
        }),
        this.prisma.invoice.findMany({
          where: {
            deletedAt: null,
            invoiceType: InvoiceType.INVOICE,
            status: { notIn: [InvoiceStatus.CANCELLED, InvoiceStatus.CREDITED, InvoiceStatus.DRAFT] },
            issueDate: { gte: sixMonthsStart },
          },
          select: { issueDate: true, totalTtc: true },
        }),
        this.prisma.payment.findMany({
          where: {
            verificationStatus: PaymentVerificationStatus.VERIFIED,
            paidAt: { gte: sixMonthsStart },
          },
          select: { paidAt: true, amountMad: true },
        }),
      ]);

      totalRevenueMad = Number(totalVerifiedAgg._sum.amountMad ?? 0);
      monthlyRevenueMad = Number(monthlyRevenueAgg._sum.amountMad ?? 0);
      outstandingPaymentsMad = Number(outstandingInvoicesAgg._sum.balanceDueMad ?? 0);
      overdueInvoicesList = overdueInvoicesRaw;
      unansweredSentQuotes = sentQuotesRaw;
      dueSoonInvoices = dueSoonInvoicesRaw;

      financeBlock = {
        totalRevenueMad,
        monthlyRevenueMad,
        outstandingInvoicesMad: outstandingPaymentsMad,
        overdueInvoicesCount: overdueInvoicesList.length,
        overdueAmountMad: overdueInvoicesList.reduce(
          (s, i) => s + Number(i.balanceDueMad),
          0,
        ),
        pendingQuotations,
        pendingPayments,
      };

      const buckets = new Map<
        string,
        { monthKey: string; monthLabel: string; invoicedMad: number; collectedMad: number }
      >();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        buckets.set(key, {
          monthKey: key,
          monthLabel: d.toLocaleDateString('fr-MA', { month: 'short', year: 'numeric' }),
          invoicedMad: 0,
          collectedMad: 0,
        });
      }
      for (const inv of sixMonthInvs) {
        const k = `${inv.issueDate.getFullYear()}-${String(inv.issueDate.getMonth() + 1).padStart(2, '0')}`;
        const b = buckets.get(k);
        if (b) b.invoicedMad = Number((b.invoicedMad + Number(inv.totalTtc)).toFixed(2));
      }
      for (const p of sixMonthPays) {
        const k = `${p.paidAt.getFullYear()}-${String(p.paidAt.getMonth() + 1).padStart(2, '0')}`;
        const b = buckets.get(k);
        if (b) b.collectedMad = Number((b.collectedMad + Number(p.amountMad)).toFixed(2));
      }
      revenueEvolution.push(...buckets.values());
    }

    // Build Proactive Action Center & Intelligent Operations Alerts
    const actionCenter: ProactiveActionAlert[] = [];

    for (const th of unansweredEmailThreads.slice(0, 4)) {
      actionCenter.push({
        id: `email-${th.id}`,
        severity: 'critical',
        category: 'COMMUNICATION',
        title: `Client en attente sur Outlook : ${th.subject}`,
        detail: `Contact: ${th.contact?.fullName || 'Expediteur externe'} (${th.lead?.reference || 'A qualifier'})`,
        suggestedAction: 'Verifier le brouillon EmailAgent et repondre',
        href: '/communications?channel=outlook',
        entityType: 'EMAIL_THREAD',
        entityId: th.id,
      });
    }

    for (const wa of unansweredWaConvos.slice(0, 4)) {
      actionCenter.push({
        id: `wa-${wa.id}`,
        severity: 'critical',
        category: 'COMMUNICATION',
        title: `Message WhatsApp sans reponse : ${wa.waPhone}`,
        detail: `Profil: ${wa.profileName || 'Contact WhatsApp'} | Langue: ${wa.detectedLanguage}`,
        suggestedAction: 'Repondre dans la fenetre WhatsApp 24h',
        href: '/communications?channel=whatsapp',
        entityType: 'WHATSAPP',
        entityId: wa.id,
      });
    }

    for (const lead of neglectedLeads.slice(0, 5)) {
      const ownerLabel = lead.owner
        ? `${lead.owner.firstName} ${lead.owner.lastName}`
        : 'Non assigne';
      actionCenter.push({
        id: `lead-sla-${lead.id}`,
        severity: lead.priority === PriorityLevel.CRITICAL || lead.priority === PriorityLevel.HIGH ? 'critical' : 'warning',
        category: 'CRM_SLA',
        title: `Prospect hors SLA (${lead.reference}) : ${lead.fullName}`,
        detail: `${lead.companyName || 'Individuel'} | Statut: ${lead.status} | Responsable: ${ownerLabel}`,
        ownerName: ownerLabel,
        assigneeId: lead.owner?.id || null,
        suggestedAction: 'Relancer le prospect ou escalader au responsable',
        suggestedMessage: `Bonjour ${lead.fullName}, suite a votre demande de formation chez INNOV MAROC, souhaiteriez-vous convenir d un point telephonique pour cadrer vos objectifs et le dossier CSF ?`,
        href: '/crm?tab=leads',
        entityType: 'LEAD',
        entityId: lead.id,
      });
    }

    if (canSeeFinance) {
      for (const inv of overdueInvoicesList.slice(0, 4)) {
        const ownerLabel = inv.assignedEmployee
          ? `${inv.assignedEmployee.firstName} ${inv.assignedEmployee.lastName}`
          : 'Service Finance';
        actionCenter.push({
          id: `inv-overdue-${inv.id}`,
          severity: 'critical',
          category: 'FINANCE',
          title: `Facture impayee echue ${inv.reference} (${inv.balanceDueMad} MAD)`,
          detail: `Client: ${inv.customer?.displayName} | Echeance depassee: ${inv.dueDate.toISOString().slice(0, 10)}`,
          ownerName: ownerLabel,
          assigneeId: inv.assignedEmployee?.id || null,
          suggestedAction: 'Notifier la comptabilite client et planifier relance recouvrement',
          href: '/sales?tab=invoices&status=OVERDUE',
          entityType: 'INVOICE',
          entityId: inv.id,
        });
      }

      if ((financeBlock?.pendingPayments ?? 0) > 0) {
        actionCenter.push({
          id: 'payments-verify-queue',
          severity: 'warning',
          category: 'FINANCE',
          title: `${financeBlock?.pendingPayments} reglement(s) en attente de verification tresorerie`,
          detail: 'Les factures associees restent ouvertes tant que la verification humaine n est pas validee.',
          suggestedAction: 'Controler les justificatifs bancaires et emettre les recus REC-',
          href: '/sales?tab=payments',
        });
      }

      for (const q of unansweredSentQuotes.slice(0, 3)) {
        actionCenter.push({
          id: `quote-followup-${q.id}`,
          severity: 'info',
          category: 'QUOTATION',
          title: `Devis envoye sans retour client : ${q.reference}`,
          detail: `Client: ${q.customer?.displayName} | Montant TTC: ${q.totalTtc} MAD`,
          ownerName: q.assignedEmployee
            ? `${q.assignedEmployee.firstName} ${q.assignedEmployee.lastName}`
            : undefined,
          assigneeId: q.assignedEmployee?.id || null,
          suggestedAction: 'Programmer une relance commerciale ciblee',
          suggestedMessage: `Bonjour, nous restons a votre disposition concernant notre proposition ${q.reference} (${q.totalTtc} MAD TTC) et l accompagnement CSF/OFPPT associe.`,
          href: '/sales?tab=quotations',
          entityType: 'QUOTATION',
          entityId: q.id,
        });
      }
    }

    for (const ses of upcomingSessionsList) {
      if (ses.startDate <= in14Days && (!ses.trainer || ses.status === SessionStatus.PLANNED)) {
        actionCenter.push({
          id: `session-prep-${ses.id}`,
          severity: 'warning',
          category: 'TRAINING',
          title: `Preparation session proche ${ses.reference} (${ses.programme.reference})`,
          detail: `Debut: ${ses.startDate.toISOString().slice(0, 10)} | Formateur: ${ses.trainer ? `${ses.trainer.firstName} ${ses.trainer.lastName}` : 'NON CONFIRME'} | Inscrits: ${ses._count.registrations}/${ses.capacity}`,
          suggestedAction: 'Confirmer le formateur, verifier les convocations et feuilles d emargement',
          href: '/training?tab=sessions',
          entityType: 'SESSION',
          entityId: ses.id,
        });
      }
    }

    for (const emp of employeePerformance) {
      if (emp.overdueTasks > 0 || emp.workloadPercent >= 85) {
        actionCenter.push({
          id: `emp-load-${emp.employeeId}`,
          severity: emp.overdueTasks > 0 ? 'warning' : 'info',
          category: 'WORKLOAD',
          title: `Charge collaborateur : ${emp.name} (${emp.overdueTasks} tache(s) en retard)`,
          detail: `${emp.department} | Charge active: ${emp.workloadPercent}% (${emp.openTasks} taches ouvertes, ${emp.assignedLeads} leads)`,
          ownerName: emp.name,
          assigneeId: emp.userId,
          suggestedAction: 'Reequilibrer les affectations ou traiter les echeances en retard',
          href: '/team',
          entityType: 'EMPLOYEE',
          entityId: emp.employeeId,
        });
      }
    }

    if (pendingAiExecutions.length > 0 || waitingAutomations.length > 0 || deadLetterAutomations > 0) {
      actionCenter.push({
        id: 'ai-governance-gate',
        severity: deadLetterAutomations > 0 ? 'critical' : 'warning',
        category: 'AI_GOVERNANCE',
        title: `Gouvernance IA & Workflows : ${pendingAiExecutions.length + waitingAutomations.length} approbation(s), ${deadLetterAutomations} echec(s) DLQ`,
        detail: 'Aucune offre commerciale ou relance sensible n est expediae sans validation humaine.',
        suggestedAction: 'Examiner et approuver dans la console Intelligence',
        href: pendingAiExecutions.length > 0 ? '/ai-agents?tab=executions' : '/automations',
      });
    }

    for (const integ of erroredIntegrations) {
      actionCenter.push({
        id: `integ-${integ.id}`,
        severity: 'critical',
        category: 'INTEGRATION',
        title: `Erreur d integration externe : ${integ.displayName}`,
        detail: integ.lastErrorMessage || 'Synchronisation interrompue',
        suggestedAction: 'Reconnecter ou verifier les cles dans Administration > Integrations',
        href: '/settings?tab=integrations',
      });
    }

    const conversionRate =
      totalLeads > 0 ? Number(((wonLeads / totalLeads) * 100).toFixed(1)) : 0;

    // Department-level operational summary
    const departmentPerformance = [
      {
        code: 'COMMERCIAL_CRM',
        name: 'Commercial & CRM',
        primaryMetric: `${totalLeads} prospects (${conversionRate}% conv.)`,
        secondaryMetric: `${openOpportunities.length} opportunites ouvertes | ${neglectedLeads.length} hors SLA`,
        statusTone: neglectedLeads.length > 0 ? 'warn' : 'ok',
        statusLabel: neglectedLeads.length > 0 ? `${neglectedLeads.length} relances SLA` : 'Nominal',
        href: '/crm',
      },
      {
        code: 'TRAINING_OPS',
        name: 'Operations Formation',
        primaryMetric: `${upcomingSessionsList.length} session(s) active(s)`,
        secondaryMetric: `${activeParticipants} participants confirmes | ${certificatesCount} certificats`,
        statusTone: waitlistedParticipants > 0 ? 'warn' : 'ok',
        statusLabel: waitlistedParticipants > 0 ? `${waitlistedParticipants} en liste d attente` : 'Planifie',
        href: '/training',
      },
      ...(canSeeFinance
        ? [
            {
              code: 'FINANCE_ACC',
              name: 'Finance & Comptabilite',
              primaryMetric: `${monthlyRevenueMad.toLocaleString('fr-MA')} MAD ce mois`,
              secondaryMetric: `Encours: ${outstandingPaymentsMad.toLocaleString('fr-MA')} MAD | ${overdueInvoicesList.length} echue(s)`,
              statusTone: overdueInvoicesList.length > 0 ? 'err' : 'ok',
              statusLabel:
                overdueInvoicesList.length > 0
                  ? `${overdueInvoicesList.length} impayee(s)`
                  : 'Equilibre',
              href: '/sales',
            },
          ]
        : []),
      {
        code: 'CUSTOMER_COMMS',
        name: 'Communication Client',
        primaryMetric: `${unansweredEmailThreads.length} emails | ${unansweredWaConvos.length} WhatsApp`,
        secondaryMetric: 'Boite unifiee Microsoft Graph & WhatsApp Business',
        statusTone:
          unansweredEmailThreads.length + unansweredWaConvos.length > 0 ? 'warn' : 'ok',
        statusLabel:
          unansweredEmailThreads.length + unansweredWaConvos.length > 0
            ? 'Reponses attendues'
            : 'Boite a jour',
        href: '/communications',
      },
      {
        code: 'MARKETING_GROWTH',
        name: 'Marketing & Croissance',
        primaryMetric: `${campaignsCount} campagne(s) B2B`,
        secondaryMetric: 'Filtrage strict opt-in Loi 09-08 & desinscription auto',
        statusTone: 'ok',
        statusLabel: 'Conforme CNDP',
        href: '/marketing',
      },
      {
        code: 'HR_TEAM',
        name: 'Ressources Humaines & Equipe',
        primaryMetric: `${employeePerformance.length} collaborateur(s)`,
        secondaryMetric: `${employeePerformance.reduce((s, e) => s + e.openTasks, 0)} taches actives`,
        statusTone: employeePerformance.some((e) => e.overdueTasks > 0) ? 'warn' : 'ok',
        statusLabel: employeePerformance.some((e) => e.overdueTasks > 0)
          ? 'Echeances en retard'
          : 'Charge maitrisee',
        href: '/team',
      },
      {
        code: 'AI_AUTOMATION',
        name: 'IA & Automatisations',
        primaryMetric: `${aiRunsCount} runs IA | ${automationRunsCount} workflows`,
        secondaryMetric: `${pendingAiExecutions.length + waitingAutomations.length} en attente validation`,
        statusTone: deadLetterAutomations > 0 ? 'err' : pendingAiExecutions.length > 0 ? 'warn' : 'ok',
        statusLabel:
          deadLetterAutomations > 0
            ? `${deadLetterAutomations} Dead-Letter`
            : pendingAiExecutions.length > 0
              ? 'Approbation requise'
              : 'Supervise',
        href: '/ai-agents',
      },
    ];

    // Unified Upcoming Events (Meetings, Training Sessions, Deadlines, Follow-ups, Payments Due)
    const upcomingEvents = [
      ...upcomingSessionsList.slice(0, 6).map((s) => ({
        id: `ev-ses-${s.id}`,
        eventType: 'TRAINING_SESSION',
        labelType: 'Session Formation',
        title: `${s.reference} - ${s.programme.title}`,
        date: s.startDate.toISOString(),
        subtitle: `${s.location?.name || s.deliveryMode} (${s._count.registrations}/${s.capacity} inscrits)`,
        href: '/training?tab=sessions',
      })),
      ...attentionTasks
        .filter((t) => t.dueAt)
        .slice(0, 6)
        .map((t) => ({
          id: `ev-task-${t.id}`,
          eventType: t.taskType,
          labelType:
            t.taskType === TaskType.MEETING
              ? 'Reunion'
              : t.taskType === TaskType.FOLLOW_UP
                ? 'Relance'
                : 'Echeance Tache',
          title: t.title,
          date: t.dueAt!.toISOString(),
          subtitle: t.assignee
            ? `Assigne a ${t.assignee.firstName} ${t.assignee.lastName}`
            : 'Non assigne',
          href: '/tasks?view=list',
        })),
      ...dueSoonInvoices.map((inv) => ({
        id: `ev-inv-${inv.id}`,
        eventType: 'PAYMENT_DUE',
        labelType: 'Echeance Facture',
        title: `${inv.reference} - ${inv.customer?.displayName}`,
        date: inv.dueDate.toISOString(),
        subtitle: `Reste a encaisser: ${inv.balanceDueMad} MAD`,
        href: '/sales?tab=invoices',
      })),
    ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    return {
      range: { from: rangeStart.toISOString(), to: rangeEnd.toISOString() },
      rolePersona: this.resolvePersona(user),
      overview: {
        totalRevenueMad: canSeeFinance ? totalRevenueMad : null,
        monthlyRevenueMad: canSeeFinance ? monthlyRevenueMad : null,
        activeCustomers,
        newLeads: newLeadsInRange,
        newLeadsToday,
        totalLeads,
        conversionRatePercent: conversionRate,
        activeTrainingSessions: upcomingSessionsList.length,
        outstandingPaymentsMad: canSeeFinance ? outstandingPaymentsMad : null,
        pendingActionsCount: actionCenter.length,
      },
      kpis: {
        totalLeads,
        newLeadsToday,
        conversionRatePercent: conversionRate,
        activeCustomers,
        pendingFollowUps: neglectedLeads.length,
        unansweredEmails: unansweredEmailThreads.length,
        unansweredWhatsapp: unansweredWaConvos.length,
        upcomingTrainingSessions: upcomingSessionsList.length,
        activeParticipants,
        aiExecutionsInRange: aiRunsCount,
        pendingAiApprovals: pendingAiExecutions.length,
        automationExecutionsInRange: automationRunsCount,
      },
      finance: financeBlock,
      actionCenter:
        canSeeComms || canSeeCrm
          ? actionCenter
          : actionCenter.filter((i: any) => i.category === 'WORKLOAD' || i.category === 'TRAINING'),
      performance: {
        revenueEvolution,
        salesPipeline: {
          stages: (pipelines[0]?.stages || []).map((st: any) => ({
            ...st,
            totalAmountMad: canSeeFinance ? (stageAmountMap.get(st.id) ?? 0) : null,
          })),
          likelyOpportunities: canSeeCrm
            ? openOpportunities.map((op) => ({
                id: op.id,
                reference: op.reference,
                title: op.title,
                customerName: op.customer?.displayName || '-',
                customerId: op.customer?.id || null,
                stageName: op.stage?.name || 'Qualification',
                amountMad: canSeeFinance ? Number(op.amountMad) : null,
                probability: op.probability,
                ownerName: op.owner ? `${op.owner.firstName} ${op.owner.lastName}` : '-',
              }))
            : [],
        },
        trainingPerformance: {
          upcomingSessions: upcomingSessionsList.length,
          confirmedParticipants: activeParticipants,
          waitlistedParticipants,
          certificatesIssued: certificatesCount,
        },
        employeePerformance,
        departmentPerformance,
      },
      leadsBySource: leadsBySourceRaw.map((row) => ({
        source: row.sourceId ? sourceNameMap.get(row.sourceId) || 'Non specifie' : 'Direct',
        count: row._count._all,
      })),
      leadsByCategory: leadsByCategoryRaw.map((row) => ({
        category: row.interestedCategoryId
          ? catNameMap.get(row.interestedCategoryId) || 'Autre'
          : 'Non classe',
        count: row._count._all,
      })),
      attentionTasks,
      recentActivities,
      upcomingEvents,
      myWorkspace: {
        persona: this.resolvePersona(user),
        myOpenTasks,
        myOverdueTasksCount,
        myLeads,
        myUnreadNotifsCount,
      },
    };
  }

  async escalateActionItem(
    user: AuthenticatedUser,
    input: {
      title: string;
      description?: string;
      assigneeId?: string;
      priority?: PriorityLevel;
      taskType?: TaskType;
      leadId?: string;
      customerId?: string;
      invoiceId?: string;
      trainingSessionId?: string;
      linkUrl?: string;
    },
  ) {
    const targetAssigneeId = input.assigneeId || user.id;
    const dueAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const task = await this.prisma.task.create({
      data: {
        title: input.title.trim(),
        description: input.description?.trim() || 'Action creee depuis le Centre de Commandement Direction.',
        taskType: input.taskType || TaskType.FOLLOW_UP,
        priority: input.priority || PriorityLevel.HIGH,
        status: TaskStatus.TODO,
        assigneeId: targetAssigneeId,
        creatorId: user.id,
        dueAt,
        leadId: input.leadId || null,
        customerId: input.customerId || null,
        invoiceId: input.invoiceId || null,
        trainingSessionId: input.trainingSessionId || null,
      },
    });

    await Promise.all([
      this.prisma.notification.create({
        data: {
          userId: targetAssigneeId,
          type: 'EXECUTIVE_ESCALATION',
          title: `Action prioritaire Direction : ${task.title}`,
          body: task.description,
          linkUrl: input.linkUrl || '/tasks?view=list',
          entityType: 'TASK',
          entityId: task.id,
        },
      }),
      this.prisma.activity.create({
        data: {
          type: ActivityType.STATUS_CHANGE,
          summary: `Action proactive planifiee : ${task.title}`,
          actorUserId: user.id,
          leadId: input.leadId || null,
          customerId: input.customerId || null,
        },
      }),
    ]);

    return task;
  }

  async getAnalyticalSummary(user?: AuthenticatedUser) {
    const canSeeFinance =
      !user ||
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('finance:read');
    const canSeeMarketing =
      !user ||
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('marketing:read');

    const [
      sessionsCount,
      registrationsCount,
      attendancePresent,
      attendanceTotal,
      evaluationsAgg,
      paidInvoicesCount,
      overdueInvoicesCount,
      verifiedPaymentsAgg,
      outstandingAgg,
      campaigns,
    ] = await Promise.all([
      this.prisma.trainingSession.count({ where: { deletedAt: null } }),
      this.prisma.registration.count(),
      this.prisma.attendanceRecord.count({ where: { morningState: 'PRESENT' } }),
      this.prisma.attendanceRecord.count(),
      this.prisma.trainingEvaluation.aggregate({ _avg: { overallRating: true } }),
      canSeeFinance
        ? this.prisma.invoice.count({ where: { deletedAt: null, status: InvoiceStatus.PAID } })
        : Promise.resolve(0),
      canSeeFinance
        ? this.prisma.invoice.count({ where: { deletedAt: null, status: InvoiceStatus.OVERDUE } })
        : Promise.resolve(0),
      canSeeFinance
        ? this.prisma.payment.aggregate({
            where: { verificationStatus: PaymentVerificationStatus.VERIFIED },
            _sum: { amountMad: true },
          })
        : Promise.resolve({ _sum: { amountMad: null } }),
      canSeeFinance
        ? this.prisma.invoice.aggregate({
            where: { deletedAt: null, balanceDueMad: { gt: 0 } },
            _sum: { balanceDueMad: true },
          })
        : Promise.resolve({ _sum: { balanceDueMad: null } }),
      canSeeMarketing
        ? this.prisma.campaign.findMany({
            select: {
              id: true,
              name: true,
              status: true,
              totalRecipients: true,
              deliveredCount: true,
              openedCount: true,
              clickedCount: true,
              unsubscribedCount: true,
            },
            orderBy: { createdAt: 'desc' },
            take: 20,
          })
        : Promise.resolve([]),
    ]);

    return {
      training: {
        sessionsCount,
        registrationsCount,
        attendanceRatePercent:
          attendanceTotal > 0
            ? Number(((attendancePresent / attendanceTotal) * 100).toFixed(1))
            : null,
        averageSatisfactionScore: evaluationsAgg._avg.overallRating
          ? Number(evaluationsAgg._avg.overallRating.toFixed(2))
          : null,
      },
      finance: canSeeFinance
        ? {
            paidInvoicesCount,
            overdueInvoicesCount,
            verifiedRevenueMad: Number(verifiedPaymentsAgg._sum.amountMad ?? 0),
            outstandingBalanceMad: Number(outstandingAgg._sum.balanceDueMad ?? 0),
          }
        : null,
      marketing: {
        campaigns,
      },
    };
  }

  private buildMinimalPdf(title: string, lines: string[]): Buffer {
    const sanitize = (s: string) => s.replace(/[()\\]/g, '').replace(/[^\x20-\x7E]/g, ' ');
    const textCommands = [
      'BT',
      '/F1 14 Tf',
      '40 790 Td',
      `(${sanitize(title)}) Tj`,
      '/F1 10 Tf',
      ...lines.slice(0, 42).flatMap((line) => ['0 -16 Td', `(${sanitize(line).slice(0, 95)}) Tj`]),
      'ET',
    ].join('\n');

    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
      `4 0 obj << /Length ${Buffer.byteLength(textCommands, 'utf8')} >> stream\n${textCommands}\nendstream endobj`,
      '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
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

  async exportReport(
    domain: string,
    format: 'csv' | 'xlsx' | 'pdf',
    from?: string,
    to?: string,
  ) {
    const rows: string[][] = [];
    let title = 'Rapport INNOV MAROC Business OS';
    const parsedFrom = from ? new Date(from) : undefined;
    const parsedTo = to ? new Date(`${to}T23:59:59.999Z`) : undefined;
    const dateFilter =
      (parsedFrom && !Number.isNaN(parsedFrom.getTime())) ||
      (parsedTo && !Number.isNaN(parsedTo.getTime()))
        ? {
            ...(parsedFrom && !Number.isNaN(parsedFrom.getTime()) ? { gte: parsedFrom } : {}),
            ...(parsedTo && !Number.isNaN(parsedTo.getTime()) ? { lte: parsedTo } : {}),
          }
        : undefined;

    if (domain === 'finance') {
      title = 'Rapport Financier Factures - INNOV MAROC';
      rows.push(['Reference', 'Client', 'Total TTC (MAD)', 'Paye Verifie (MAD)', 'Reste (MAD)', 'Statut']);
      const invoices = await this.prisma.invoice.findMany({
        where: {
          deletedAt: null,
          ...(dateFilter ? { issueDate: dateFilter } : {}),
        },
        include: { customer: true },
        orderBy: { issueDate: 'desc' },
        take: 500,
      });
      for (const inv of invoices) {
        rows.push([
          inv.reference,
          inv.customer.displayName,
          String(inv.totalTtc),
          String(inv.paidAmountMad),
          String(inv.balanceDueMad),
          inv.status,
        ]);
      }
    } else if (domain === 'training') {
      title = 'Rapport Sessions Formation - INNOV MAROC';
      rows.push(['Reference', 'Programme', 'Debut', 'Fin', 'Capacite', 'Inscrits', 'Statut']);
      const sessions = await this.prisma.trainingSession.findMany({
        where: {
          deletedAt: null,
          ...(dateFilter ? { startDate: dateFilter } : {}),
        },
        include: { programme: true, _count: { select: { registrations: true } } },
        orderBy: { startDate: 'desc' },
        take: 500,
      });
      for (const s of sessions) {
        rows.push([
          s.reference,
          s.programme.title,
          s.startDate.toISOString().slice(0, 10),
          s.endDate.toISOString().slice(0, 10),
          String(s.capacity),
          String(s._count.registrations),
          s.status,
        ]);
      }
    } else {
      title = 'Rapport Commercial Leads - INNOV MAROC';
      rows.push(['Reference', 'Nom', 'Societe', 'Email', 'Telephone', 'Priorite', 'Statut', 'Score']);
      const leads = await this.prisma.lead.findMany({
        where: {
          deletedAt: null,
          status: { not: LeadStatus.MERGED },
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      for (const l of leads) {
        rows.push([
          l.reference,
          l.fullName,
          l.companyName || '',
          l.email || '',
          l.phone || '',
          l.priority,
          l.status,
          String(l.score),
        ]);
      }
    }

    const safeDomain =
      domain === 'finance' || domain === 'training' ? domain : 'commercial';
    const safeCell = (val: unknown) => {
      const str = String(val ?? '');
      return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    };

    if (format === 'pdf') {
      const lines = rows.map((r) => r.join(' | '));
      return {
        filename: `innov-maroc-${safeDomain}.pdf`,
        mimeType: 'application/pdf',
        buffer: this.buildMinimalPdf(title, lines),
      };
    }

    if (format === 'xlsx') {
      const xmlRows = rows
        .map(
          (r) =>
            `<Row>${r
              .map(
                (cell) =>
                  `<Cell><Data ss:Type="String">${safeCell(cell)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')}</Data></Cell>`,
              )
              .join('')}</Row>`,
        )
        .join('');
      const workbook = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${safeDomain}"><Table>${xmlRows}</Table></Worksheet>
</Workbook>`;
      return {
        filename: `innov-maroc-${safeDomain}.xls`,
        mimeType: 'application/vnd.ms-excel',
        buffer: Buffer.from(workbook, 'utf8'),
      };
    }

    const csv = rows
      .map((r) => r.map((c) => `"${safeCell(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    return {
      filename: `innov-maroc-${safeDomain}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      buffer: Buffer.from(csv, 'utf8'),
    };
  }

  /**
   * Section 13: CEO CONTROL CENTER & CUSTOMER LOSS PREVENTION CENTER
   * Computes all 14 real PostgreSQL KPIs and 8 proactive Customer Loss Prevention alert buckets.
   */
  async getCustomerOperationsDashboard() {
    const now = new Date();
    const stalledCutoff = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
    const riskCutoff = new Date(now.getTime() - 3 * 24 * 3600 * 1000);

    const [
      newContacts,
      qualifiedLeads,
      totalLeads,
      wonLeads,
      leadsBySourceRaw,
      leadsByCategoryRaw,
      sources,
      categories,
      unansweredEmails,
      unansweredWhatsapp,
      pendingAppointmentReqs,
      proposedAppointments,
      overdueFollowUpTasks,
      overdueCrmTasks,
      unassignedOpportunities,
      proposalsAwaitingResponse,
      leadsAtRiskList,
      lostOpportunities,
      respondedThreads,
      unownedLeads,
      identitiesWithoutNextAction,
      stalledOpportunities,
      failedAcquisitionEvents,
      deadLetterExecs,
      humanInterventionThreads,
    ] = await Promise.all([
      this.prisma.contact.count({ where: { deletedAt: null } }),
      this.prisma.lead.count({
        where: {
          deletedAt: null,
          status: { in: [LeadStatus.QUALIFIED, LeadStatus.PROPOSAL_SENT, LeadStatus.NEGOTIATION, LeadStatus.WON] },
        },
      }),
      this.prisma.lead.count({
        where: { deletedAt: null, status: { not: LeadStatus.MERGED } },
      }),
      this.prisma.lead.count({ where: { deletedAt: null, status: LeadStatus.WON } }),
      this.prisma.lead.groupBy({
        by: ['sourceId'],
        where: { deletedAt: null, status: { not: LeadStatus.MERGED } },
        _count: { _all: true },
      }),
      this.prisma.lead.groupBy({
        by: ['interestedCategoryId'],
        where: { deletedAt: null, status: { not: LeadStatus.MERGED } },
        _count: { _all: true },
      }),
      this.prisma.leadSource.findMany(),
      this.prisma.trainingCategory.findMany({ select: { id: true, name: true } }),
      this.prisma.emailThread.findMany({
        where: { isAnswered: false },
        include: { contact: true, customer: true, lead: true },
        orderBy: { lastMessageAt: 'asc' },
        take: 15,
      }),
      this.prisma.whatsappConversation.findMany({
        where: { state: { in: [WhatsappConversationState.NEW, WhatsappConversationState.WAITING_FOR_EMPLOYEE] } },
        include: { contact: true, customer: true, lead: true },
        orderBy: { lastMessageAt: 'asc' },
        take: 15,
      }),
      this.prisma.appointmentRequest.findMany({
        where: { status: { in: ['REQUESTED', 'PENDING_REVIEW', 'PROPOSED'] } },
        include: { assignedEmployee: { select: { firstName: true, lastName: true } } },
        orderBy: { submittedAt: 'asc' },
        take: 15,
      }),
      this.prisma.appointment.count({ where: { status: 'PROPOSED' } }),
      this.prisma.followUpTask.findMany({
        where: {
          status: { in: ['SCHEDULED', 'SUGGESTED', 'PENDING_APPROVAL'] },
          scheduledFor: { lt: now },
        },
        include: {
          customer: { select: { id: true, displayName: true } },
          opportunity: { select: { id: true, reference: true, title: true } },
          assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { scheduledFor: 'asc' },
        take: 20,
      }),
      this.prisma.task.count({
        where: {
          deletedAt: null,
          status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.OVERDUE] },
          dueAt: { lt: now },
        },
      }),
      this.prisma.opportunity.findMany({
        where: { deletedAt: null, status: 'OPEN', ownerId: null },
        include: { customer: { select: { id: true, displayName: true } } },
        take: 15,
      }),
      this.prisma.quotation.findMany({
        where: { deletedAt: null, status: QuotationStatus.SENT },
        include: {
          customer: { select: { id: true, displayName: true } },
          assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { issueDate: 'asc' },
        take: 20,
      }),
      this.prisma.lead.findMany({
        where: {
          deletedAt: null,
          status: { notIn: [LeadStatus.WON, LeadStatus.LOST, LeadStatus.MERGED] },
          OR: [
            { nextFollowUpAt: { lt: now } },
            { lastContactAt: null, createdAt: { lt: riskCutoff } },
          ],
        },
        include: { owner: { select: { id: true, firstName: true, lastName: true } } },
        take: 20,
      }),
      this.prisma.opportunity.count({ where: { deletedAt: null, status: 'LOST' } }),
      this.prisma.communicationThread.findMany({
        where: { firstInboundAt: { not: null }, firstRespondedAt: { not: null } },
        select: { firstInboundAt: true, firstRespondedAt: true },
        take: 200,
      }),
      this.prisma.lead.findMany({
        where: {
          deletedAt: null,
          ownerId: null,
          status: { notIn: [LeadStatus.WON, LeadStatus.LOST, LeadStatus.MERGED] },
        },
        take: 15,
      }),
      this.prisma.customerIdentity.findMany({
        where: {
          mergedIntoIdentityId: null,
          isMarketingOnly: false,
          nextActionAt: null,
        },
        include: { customer: { select: { id: true, displayName: true } } },
        take: 15,
      }),
      this.prisma.opportunity.findMany({
        where: {
          deletedAt: null,
          status: 'OPEN',
          OR: [
            { lastInteractionAt: { lt: stalledCutoff } },
            { escalationLevel: { gte: 1 } },
            { quotations: { some: { status: QuotationStatus.SENT, deletedAt: null } } },
          ],
        },
        include: {
          customer: { select: { id: true, displayName: true } },
          owner: { select: { id: true, firstName: true, lastName: true } },
          quotations: { where: { status: QuotationStatus.SENT, deletedAt: null }, take: 1 },
        },
        take: 20,
      }),
      this.prisma.acquisitionEvent.findMany({
        where: { processingStatus: { in: ['NEEDS_MANUAL_REVIEW', 'FAILED'] } },
        take: 15,
      }),
      this.prisma.automationExecution.findMany({
        where: { status: { in: ['DEAD_LETTER', 'FAILED'] } },
        include: { workflow: { select: { name: true } } },
        take: 15,
      }),
      this.prisma.communicationThread.findMany({
        where: { status: { in: ['ESCALATED', 'NEEDS_HUMAN_REVIEW'] } },
        include: { identity: { select: { id: true, displayName: true, customerId: true } } },
        take: 15,
      }),
    ]);

    const srcMap = new Map(sources.map((s) => [s.id, s.name]));
    const catMap = new Map(categories.map((c) => [c.id, c.name]));

    let avgFirstResponseMinutes: number | null = null;
    if (respondedThreads.length > 0) {
      const totalMins = respondedThreads.reduce((acc, t) => {
        const diffMs = Math.max(
          0,
          t.firstRespondedAt!.getTime() - t.firstInboundAt!.getTime(),
        );
        return acc + diffMs / 60_000;
      }, 0);
      avgFirstResponseMinutes = Math.round(totalMins / respondedThreads.length);
    }

    const conversionRatePercent =
      totalLeads > 0 ? Number(((wonLeads / totalLeads) * 100).toFixed(1)) : 0;

    // Build Customer Loss Prevention Center alerts (8 operational buckets, every alert deep-linked)
    const lossPreventionAlerts: Array<{
      id: string;
      bucket:
        | 'LEADS_WITHOUT_OWNER'
        | 'CUSTOMERS_WITHOUT_NEXT_ACTION'
        | 'UNANSWERED_MESSAGES'
        | 'OVERDUE_FOLLOW_UPS'
        | 'STALLED_OPPORTUNITIES'
        | 'FAILED_AUTOMATIONS'
        | 'APPOINTMENTS_AWAITING_CONFIRMATION'
        | 'HUMAN_INTERVENTION_REQUIRED';
      severity: 'critical' | 'warning';
      title: string;
      detail: string;
      ownerName: string;
      href: string;
      entityType: string;
      entityId: string;
    }> = [];

    for (const l of unownedLeads) {
      lossPreventionAlerts.push({
        id: `unowned-lead-${l.id}`,
        bucket: 'LEADS_WITHOUT_OWNER',
        severity: 'critical',
        title: `Prospect sans responsable : ${l.fullName} (${l.reference})`,
        detail: `${l.companyName || 'Individuel'} | Statut: ${l.status}`,
        ownerName: 'Non assigne',
        href: '/crm?tab=leads',
        entityType: 'LEAD',
        entityId: l.id,
      });
    }

    for (const idn of identitiesWithoutNextAction) {
      lossPreventionAlerts.push({
        id: `no-next-${idn.id}`,
        bucket: 'CUSTOMERS_WITHOUT_NEXT_ACTION',
        severity: 'warning',
        title: `Compte sans prochaine action : ${idn.displayName} (${idn.reference})`,
        detail: `Etape cycle: ${idn.lifecycleStage}`,
        ownerName: 'Conseiller a planifier',
        href: idn.customerId ? `/crm/customers/${idn.customerId}` : '/crm?tab=identities',
        entityType: 'IDENTITY',
        entityId: idn.id,
      });
    }

    for (const th of unansweredEmails.slice(0, 5)) {
      lossPreventionAlerts.push({
        id: `unans-mail-${th.id}`,
        bucket: 'UNANSWERED_MESSAGES',
        severity: 'critical',
        title: `Email client sans reponse : ${th.subject}`,
        detail: `Contact: ${th.contact?.fullName || th.customer?.displayName || 'Expediteur'}`,
        ownerName: 'Boite Outlook',
        href: '/communications?channel=outlook',
        entityType: 'EMAIL_THREAD',
        entityId: th.id,
      });
    }

    for (const wa of unansweredWhatsapp.slice(0, 5)) {
      lossPreventionAlerts.push({
        id: `unans-wa-${wa.id}`,
        bucket: 'UNANSWERED_MESSAGES',
        severity: 'critical',
        title: `WhatsApp sans reponse : ${wa.profileName || wa.waPhone}`,
        detail: `Langue: ${wa.detectedLanguage} | Etat: ${wa.state}`,
        ownerName: 'Boite WhatsApp',
        href: '/communications?channel=whatsapp',
        entityType: 'WHATSAPP',
        entityId: wa.id,
      });
    }

    for (const fup of overdueFollowUpTasks.slice(0, 8)) {
      lossPreventionAlerts.push({
        id: `overdue-fup-${fup.id}`,
        bucket: 'OVERDUE_FOLLOW_UPS',
        severity: fup.escalationLevel >= 2 ? 'critical' : 'warning',
        title: `Relance en retard (${fup.reference}) : ${fup.title}`,
        detail: `${fup.customer?.displayName || fup.opportunity?.title || 'Dossier commercial'} | Prevue le ${fup.scheduledFor.toISOString().slice(0, 10)}`,
        ownerName: fup.assignedEmployee
          ? `${fup.assignedEmployee.firstName} ${fup.assignedEmployee.lastName}`
          : 'A assigner',
        href: fup.customer?.id ? `/crm/customers/${fup.customer.id}` : '/crm?tab=followups',
        entityType: 'FOLLOW_UP_TASK',
        entityId: fup.id,
      });
    }

    for (const opp of stalledOpportunities.slice(0, 8)) {
      const sentQuote = opp.quotations[0];
      lossPreventionAlerts.push({
        id: `stalled-opp-${opp.id}`,
        bucket: 'STALLED_OPPORTUNITIES',
        severity: opp.escalationLevel >= 2 ? 'critical' : 'warning',
        title: `Opportunite stagnante / devis en attente : ${opp.title} (${opp.reference})`,
        detail: `${opp.customer?.displayName || ''} | Montant: ${opp.amountMad} MAD${sentQuote ? ` | Devis envoye: ${sentQuote.reference}` : ''}`,
        ownerName: opp.owner ? `${opp.owner.firstName} ${opp.owner.lastName}` : 'Non assigne',
        href: opp.customer?.id ? `/crm/customers/${opp.customer.id}` : '/crm?tab=opportunities',
        entityType: 'OPPORTUNITY',
        entityId: opp.id,
      });
    }

    for (const acq of failedAcquisitionEvents) {
      lossPreventionAlerts.push({
        id: `failed-acq-${acq.id}`,
        bucket: 'FAILED_AUTOMATIONS',
        severity: 'critical',
        title: `Acquisition en file de revue manuelle : ${acq.reference} (${acq.sourceCode})`,
        detail: acq.errorMessage || 'Classification IA interrompue - evenement conserve',
        ownerName: 'Operations CRM',
        href: '/crm?tab=acquisition',
        entityType: 'ACQUISITION_EVENT',
        entityId: acq.id,
      });
    }

    for (const dlq of deadLetterExecs) {
      lossPreventionAlerts.push({
        id: `dlq-${dlq.id}`,
        bucket: 'FAILED_AUTOMATIONS',
        severity: 'critical',
        title: `Workflow en echec (${dlq.status}) : ${dlq.workflow.name}`,
        detail: dlq.errorMessage || 'Rejeu manuel disponible',
        ownerName: 'Automation Engine',
        href: '/automations',
        entityType: 'AUTOMATION_EXECUTION',
        entityId: dlq.id,
      });
    }

    for (const rdv of pendingAppointmentReqs) {
      lossPreventionAlerts.push({
        id: `pending-rdv-${rdv.id}`,
        bucket: 'APPOINTMENTS_AWAITING_CONFIRMATION',
        severity: 'warning',
        title: `Rendez-vous en attente de confirmation : ${rdv.companyName} (${rdv.reference})`,
        detail: `Type: ${rdv.requestedType} | Statut: ${rdv.status}`,
        ownerName: rdv.assignedEmployee
          ? `${rdv.assignedEmployee.firstName} ${rdv.assignedEmployee.lastName}`
          : 'A assigner',
        href: '/crm?tab=appointments',
        entityType: 'APPOINTMENT_REQUEST',
        entityId: rdv.id,
      });
    }

    for (const hTh of humanInterventionThreads) {
      lossPreventionAlerts.push({
        id: `human-int-${hTh.id}`,
        bucket: 'HUMAN_INTERVENTION_REQUIRED',
        severity: 'critical',
        title: `Intervention humaine requise (${hTh.status}) : ${hTh.subject}`,
        detail: `Client: ${hTh.identity?.displayName || 'Contact externe'}`,
        ownerName: 'Supervision Humaine',
        href: hTh.identity?.customerId
          ? `/crm/customers/${hTh.identity.customerId}`
          : '/communications',
        entityType: 'COMMUNICATION_THREAD',
        entityId: hTh.id,
      });
    }

    const existingResolutions = await this.prisma.operationalAlertResolution.findMany();
    const resolutionMap = new Map(existingResolutions.map((r) => [r.alertKey, r.status]));
    const slaDeadlineIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

    const enrichedAlerts = lossPreventionAlerts.map((a) => ({
      ...a,
      description: `${a.title} - ${a.detail}`,
      responsibleEmployee: a.ownerName,
      relatedCustomer: a.detail.split('|')[0]?.trim() || a.title,
      recommendedAction:
        a.bucket === 'LEADS_WITHOUT_OWNER'
          ? 'Affecter un conseiller commercial et planifier un appel J0'
          : a.bucket === 'UNANSWERED_MESSAGES'
            ? 'Verifier le brouillon IA et repondre dans le SLA 24h'
            : a.bucket === 'STALLED_OPPORTUNITIES'
              ? 'Relancer le decideur sur le devis envoye ou le dossier CSF'
              : a.bucket === 'APPOINTMENTS_AWAITING_CONFIRMATION'
                ? 'Proposer ou confirmer un creneau ferme avec le client'
                : 'Ouvrir le dossier et traiter l action en attente',
      deadline: slaDeadlineIso,
      resolutionStatus: resolutionMap.get(a.id) || 'OPEN',
    }));

    return {
      kpis: {
        newContacts,
        qualifiedLeads,
        leadsBySource: leadsBySourceRaw.map((r) => ({
          source: r.sourceId ? srcMap.get(r.sourceId) || 'Autre' : 'Direct',
          count: r._count._all,
        })),
        leadsByCategory: leadsByCategoryRaw.map((r) => ({
          category: r.interestedCategoryId
            ? catMap.get(r.interestedCategoryId) || 'Autre'
            : 'A qualifier',
          count: r._count._all,
        })),
        unansweredEmails: unansweredEmails.length,
        unansweredWhatsapp: unansweredWhatsapp.length,
        pendingAppointments: pendingAppointmentReqs.length + proposedAppointments,
        overdueFollowUps: overdueFollowUpTasks.length + overdueCrmTasks,
        unassignedOpportunities: unassignedOpportunities.length,
        proposalsAwaitingResponse: proposalsAwaitingResponse.length,
        leadsAtRisk: leadsAtRiskList.length,
        lostOpportunities,
        avgFirstResponseMinutes,
        conversionRatePercent,
      },
      lossPreventionCenter: {
        totalAlerts: enrichedAlerts.filter((a) => a.resolutionStatus !== 'RESOLVED').length,
        countsByBucket: {
          leadsWithoutOwner: unownedLeads.length,
          customersWithoutNextAction: identitiesWithoutNextAction.length,
          unansweredMessages: unansweredEmails.length + unansweredWhatsapp.length,
          overdueFollowUps: overdueFollowUpTasks.length,
          stalledOpportunities: stalledOpportunities.length,
          failedAutomations: failedAcquisitionEvents.length + deadLetterExecs.length,
          appointmentsAwaitingConfirmation: pendingAppointmentReqs.length,
          humanInterventionRequired: humanInterventionThreads.length,
        },
        alerts: enrichedAlerts,
      },
    };
  }

  async updateLossPreventionAlertResolution(
    alertKey: string,
    body: { status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'; bucket?: string; severity?: string; notes?: string },
    userId: string,
  ) {
    return this.prisma.operationalAlertResolution.upsert({
      where: { alertKey },
      update: {
        status: body.status,
        resolvedById: userId,
        resolutionNotes: body.notes || '',
        resolvedAt: body.status === 'RESOLVED' ? new Date() : null,
      },
      create: {
        alertKey,
        bucket: body.bucket || 'GENERAL',
        severity: body.severity || 'HIGH',
        status: body.status,
        resolvedById: userId,
        resolutionNotes: body.notes || '',
        resolvedAt: body.status === 'RESOLVED' ? new Date() : null,
      },
    });
  }
}

@ApiTags('Dashboard & Analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard')
  @RequirePermissions('dashboard:read')
  @ApiOperation({
    summary:
      'CEO Command Center & Role-Based Executive Dashboard with proactive Intelligent Operations alerts',
  })
  dashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getExecutiveDashboard(user, from, to);
  }

  @Get('customer-operations')
  @RequirePermissions('dashboard:read')
  @ApiOperation({
    summary:
      'CEO Customer Operations Control Center (14 KPIs) & Customer Loss Prevention Center',
  })
  customerOperations() {
    return this.reportsService.getCustomerOperationsDashboard();
  }

  @Post('alerts/:alertKey/resolve')
  @RequirePermissions('crm:write')
  resolveAlert(
    @Param('alertKey') alertKey: string,
    @Body() body: ResolveAlertDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reportsService.updateLossPreventionAlertResolution(alertKey, body, user.id);
  }

  @Post('intelligent-ops/escalate')
  @RequirePermissions('crm:write')
  @ApiOperation({
    summary: 'Escalate a detected business alert into an assigned follow-up Task and Notification',
  })
  escalate(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: EscalateActionDto,
  ) {
    return this.reportsService.escalateActionItem(user, body);
  }

  @Get('analytics')
  @RequirePermissions('reports:read')
  analytics(@CurrentUser() user: AuthenticatedUser) {
    return this.reportsService.getAnalyticalSummary(user);
  }

  @Get('export')
  @RequirePermissions('reports:export')
  @ApiOperation({ summary: 'Export commercial, training, or finance reports as CSV, Excel XML, or PDF' })
  async exportFile(
    @Query('domain') domain = 'commercial',
    @Query('format') format: 'csv' | 'xlsx' | 'pdf' = 'csv',
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const allowedDomains = new Set(['commercial', 'training', 'finance']);
    if (!allowedDomains.has(domain)) {
      throw new BadRequestException('Invalid export domain (allowed: commercial, training, finance)');
    }
    const isDirector =
      user.roles.includes('SUPER_ADMIN') || user.roles.includes('COMPANY_OWNER');
    if (domain === 'finance' && !isDirector && !user.permissions.includes('finance:read')) {
      throw new ForbiddenException('Exporting finance reports requires finance:read permission');
    }
    const out = await this.reportsService.exportReport(domain, format, from, to);
    res.setHeader('Content-Type', out.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.buffer);
  }
}

@Module({
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
