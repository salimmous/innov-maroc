import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  FollowUpTaskStatus,
  PriorityLevel,
  Prisma,
  TaskType,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AiOrchestratorService } from '../ai/ai.module';
import { IdentityService } from './identity.service';

export interface FollowUpStepSpec {
  dayOffset: number;
  action: string;
  priority: PriorityLevel;
  escalationLevel: number;
  title: string;
}

@Injectable()
export class FollowUpService {
  private readonly logger = new Logger(FollowUpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiOrchestratorService,
    private readonly identityService: IdentityService,
  ) {}

  private async nextFollowUpRef(): Promise<string> {
    const year = new Date().getFullYear();
    const count = await this.prisma.followUpTask.count();
    const rand = Math.floor(100 + Math.random() * 900);
    return `FUP-${year}-${String(count + 1).padStart(4, '0')}-${rand}`;
  }

  async listRules() {
    return this.prisma.followUpRule.findMany({
      include: { _count: { select: { tasks: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async upsertRule(input: {
    code: string;
    name: string;
    description?: string;
    pipelineScope?: string;
    channel?: string;
    steps: FollowUpStepSpec[];
    stopConditions?: string[];
    isActive?: boolean;
  }) {
    const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    return this.prisma.followUpRule.upsert({
      where: { code },
      update: {
        name: input.name.trim(),
        description: input.description ?? '',
        pipelineScope: input.pipelineScope || 'INNOV_COMMERCIAL_B2B',
        channel: input.channel || 'EMAIL',
        stepsJson: input.steps as unknown as Prisma.InputJsonValue,
        ...(input.stopConditions
          ? { stopConditionsJson: input.stopConditions as unknown as Prisma.InputJsonValue }
          : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
      },
      create: {
        code,
        name: input.name.trim(),
        description: input.description ?? '',
        pipelineScope: input.pipelineScope || 'INNOV_COMMERCIAL_B2B',
        channel: input.channel || 'EMAIL',
        stepsJson: input.steps as unknown as Prisma.InputJsonValue,
        stopConditionsJson: (input.stopConditions || [
          'CUSTOMER_REPLIED',
          'CUSTOMER_DECLINED',
          'DO_NOT_CONTACT',
          'OPPORTUNITY_WON',
          'OPPORTUNITY_LOST',
          'HUMAN_TAKEOVER',
        ]) as unknown as Prisma.InputJsonValue,
        isActive: input.isActive !== false,
      },
    });
  }

  async listFollowUpTasks(query: {
    status?: FollowUpTaskStatus;
    opportunityId?: string;
    customerId?: string;
    identityId?: string;
  }) {
    return this.prisma.followUpTask.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.opportunityId ? { opportunityId: query.opportunityId } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.identityId ? { identityId: query.identityId } : {}),
      },
      include: {
        rule: { select: { code: true, name: true } },
        identity: { select: { id: true, reference: true, displayName: true } },
        opportunity: { select: { id: true, reference: true, title: true, status: true } },
        quotation: { select: { id: true, reference: true, totalTtc: true, status: true } },
        assignedEmployee: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: { scheduledFor: 'asc' },
      take: 150,
    });
  }

  /**
   * Schedules a configurable multi-step persistent follow-up sequence (e.g. Day 0, 2, 5, 10, 15).
   * Respects customer preferences, suppression records, do-not-contact, and human takeover.
   */
  async scheduleSequence(opts: {
    ruleCode: string;
    identityId?: string | null;
    opportunityId?: string | null;
    leadId?: string | null;
    customerId?: string | null;
    quotationId?: string | null;
    assignedEmployeeId?: string | null;
    channelOverride?: string;
    contextSummary?: string;
    anchorDate?: Date;
  }) {
    let identityId = opts.identityId || null;
    if (!identityId && opts.customerId) {
      const idn = await this.prisma.customerIdentity.findUnique({
        where: { customerId: opts.customerId },
      });
      identityId = idn?.id || null;
    }

    if (identityId) {
      const idn = await this.prisma.customerIdentity.findUnique({
        where: { id: identityId },
        include: { preference: true },
      });
      if (
        idn?.doNotContact ||
        idn?.humanTakeoverActive ||
        idn?.preference?.doNotContactCommercial
      ) {
        return { scheduled: 0, skippedReason: 'DO_NOT_CONTACT_OR_HUMAN_TAKEOVER', tasks: [] };
      }
    }

    const rule = await this.prisma.followUpRule.findFirst({
      where: { code: opts.ruleCode, isActive: true },
    });
    const steps: FollowUpStepSpec[] = Array.isArray(rule?.stepsJson)
      ? (rule!.stepsJson as unknown as FollowUpStepSpec[])
      : [
          { dayOffset: 0, action: 'FIRST_RESPONSE_AND_TASK', priority: PriorityLevel.HIGH, escalationLevel: 0, title: 'J0 : Premiere action de suivi' },
          { dayOffset: 2, action: 'SUGGEST_FOLLOW_UP_1', priority: PriorityLevel.HIGH, escalationLevel: 0, title: 'J+2 : Premiere relance suggeree' },
          { dayOffset: 5, action: 'SUGGEST_FOLLOW_UP_2', priority: PriorityLevel.HIGH, escalationLevel: 1, title: 'J+5 : Deuxieme relance suggeree' },
          { dayOffset: 10, action: 'NOTIFY_MANAGER', priority: PriorityLevel.CRITICAL, escalationLevel: 2, title: 'J+10 : Escalade responsable commercial' },
          { dayOffset: 15, action: 'FINAL_FOLLOW_UP_OR_NURTURING', priority: PriorityLevel.MEDIUM, escalationLevel: 3, title: 'J+15 : Derniere relance ou transition Nurturing' },
        ];

    const assigneeId =
      opts.assignedEmployeeId ||
      (
        await this.prisma.user.findFirst({
          where: { isActive: true, deletedAt: null },
          orderBy: { createdAt: 'asc' },
        })
      )?.id ||
      null;

    const anchor = opts.anchorDate || new Date();
    const channel = opts.channelOverride || rule?.channel || 'EMAIL';
    const createdTasks = [];

    for (let idx = 0; idx < steps.length; idx++) {
      const step = steps[idx];
      const scheduledFor = new Date(anchor.getTime() + Number(step.dayOffset) * 24 * 3600 * 1000);
      const ref = await this.nextFollowUpRef();
      const contextualDraft = this.buildContextualFollowUpSuggestion({
        stepIndex: idx,
        dayOffset: Number(step.dayOffset),
        channel,
        contextSummary: opts.contextSummary || step.title,
      });

      const fTask = await this.prisma.followUpTask.create({
        data: {
          reference: ref,
          ruleId: rule?.id || null,
          identityId,
          opportunityId: opts.opportunityId || null,
          leadId: opts.leadId || null,
          customerId: opts.customerId || null,
          quotationId: opts.quotationId || null,
          assignedEmployeeId: assigneeId,
          stepIndex: idx,
          dayOffset: Number(step.dayOffset),
          channel,
          priority: step.priority || PriorityLevel.MEDIUM,
          escalationLevel: Number(step.escalationLevel ?? 0),
          title: step.title,
          aiSuggestedMessage: contextualDraft,
          status: idx === 0 ? FollowUpTaskStatus.SUGGESTED : FollowUpTaskStatus.SCHEDULED,
          scheduledFor,
        },
      });
      createdTasks.push(fTask);
    }

    const firstNextDate =
      createdTasks.find((t) => t.dayOffset > 0)?.scheduledFor ||
      createdTasks[0]?.scheduledFor ||
      new Date(Date.now() + 48 * 3600 * 1000);
    const firstNextTitle =
      createdTasks.find((t) => t.dayOffset > 0)?.title ||
      createdTasks[0]?.title ||
      'Suivi commercial planifie';

    if (opts.opportunityId) {
      await this.prisma.opportunity.update({
        where: { id: opts.opportunityId },
        data: {
          ownerId: assigneeId || undefined,
          lastInteractionAt: anchor,
          nextAction: firstNextTitle,
          nextActionAt: firstNextDate,
          followUpPaused: false,
          followUpPauseReason: null,
        },
      });
    }

    if (identityId) {
      await this.prisma.customerIdentity.update({
        where: { id: identityId },
        data: {
          nextActionText: firstNextTitle,
          nextActionAt: firstNextDate,
        },
      });

      await this.identityService.appendTimelineEvent({
        identityId,
        customerId: opts.customerId,
        leadId: opts.leadId,
        opportunityId: opts.opportunityId,
        eventCategory: 'FOLLOW_UP',
        eventType: 'SEQUENCE_SCHEDULED',
        title: `Sequence de relance ${opts.ruleCode} planifiee (${createdTasks.length} etapes)`,
        description: opts.contextSummary || '',
      });
    }

    if (assigneeId) {
      await this.prisma.notification.create({
        data: {
          userId: assigneeId,
          type: 'FOLLOW_UP_SCHEDULED',
          title: `Suivi actif planifie : ${opts.contextSummary || opts.ruleCode}`,
          body: `Prochaine action programmee le ${firstNextDate.toISOString().slice(0, 10)}.`,
          linkUrl: opts.customerId ? `/crm/customers/${opts.customerId}` : '/crm?tab=opportunities',
          entityType: 'FOLLOW_UP_SEQUENCE',
          entityId: createdTasks[0]?.id,
        },
      });
    }

    return { scheduled: createdTasks.length, tasks: createdTasks };
  }

  private buildContextualFollowUpSuggestion(opts: {
    stepIndex: number;
    dayOffset: number;
    channel: string;
    contextSummary: string;
  }): string {
    if (opts.dayOffset === 0) {
      return `Bonjour, suite a notre echange concernant (${opts.contextSummary}), nous preparons les elements pedagogiques et restons a votre ecoute pour toute precision.`;
    }
    if (opts.dayOffset <= 2) {
      return `Bonjour, avez-vous pu prendre connaissance de notre proposition (${opts.contextSummary}) ? Souhaitez-vous ajuster le format Intra/Inter ou le calendrier ?`;
    }
    if (opts.dayOffset <= 5) {
      return `Bonjour, nous restons disponibles pour vous accompagner sur le montage du dossier CSF / OFPPT lie a votre projet (${opts.contextSummary}).`;
    }
    if (opts.dayOffset <= 10) {
      return `Escalade interne responsable commercial : opportunite sans retour depuis 10 jours (${opts.contextSummary}). Verification telephonique recommandee.`;
    }
    return `Bonjour, sans retour de votre part sur (${opts.contextSummary}), nous maintenons votre dossier ouvert et vous tiendrons informe uniquement des prochaines sessions pertinentes.`;
  }

  /**
   * STOP AUTOMATION IMMEDIATELY WHEN:
   * - Customer replies (CUSTOMER_REPLIED)
   * - Customer declines (CUSTOMER_DECLINED)
   * - Customer requests no further contact (DO_NOT_CONTACT)
   * - Opportunity is won (OPPORTUNITY_WON)
   * - Opportunity is lost (OPPORTUNITY_LOST)
   * - Human employee takes over (HUMAN_TAKEOVER)
   */
  async stopActiveFollowUps(opts: {
    identityId?: string | null;
    customerId?: string | null;
    leadId?: string | null;
    opportunityId?: string | null;
    stopReason:
      | 'CUSTOMER_REPLIED'
      | 'CUSTOMER_DECLINED'
      | 'DO_NOT_CONTACT'
      | 'OPPORTUNITY_WON'
      | 'OPPORTUNITY_LOST'
      | 'HUMAN_TAKEOVER';
    actorUserId?: string | null;
    recalculateNextActionText?: string;
  }) {
    const orFilters: Prisma.FollowUpTaskWhereInput[] = [];
    if (opts.identityId) orFilters.push({ identityId: opts.identityId });
    if (opts.customerId) orFilters.push({ customerId: opts.customerId });
    if (opts.leadId) orFilters.push({ leadId: opts.leadId });
    if (opts.opportunityId) orFilters.push({ opportunityId: opts.opportunityId });

    if (orFilters.length === 0) return { stoppedCount: 0 };

    const activeTasks = await this.prisma.followUpTask.findMany({
      where: {
        status: {
          in: [
            FollowUpTaskStatus.SCHEDULED,
            FollowUpTaskStatus.SUGGESTED,
            FollowUpTaskStatus.PENDING_APPROVAL,
          ],
        },
        OR: orFilters,
      },
      select: { id: true, assignedEmployeeId: true, opportunityId: true, identityId: true, customerId: true },
    });

    if (activeTasks.length === 0) return { stoppedCount: 0 };

    const ids = activeTasks.map((t) => t.id);
    const now = new Date();
    await this.prisma.followUpTask.updateMany({
      where: { id: { in: ids } },
      data: {
        status: FollowUpTaskStatus.STOPPED,
        stopReason: opts.stopReason,
        stoppedAt: now,
        updatedAt: now,
      },
    });

    const nextAction =
      opts.recalculateNextActionText ||
      (opts.stopReason === 'CUSTOMER_REPLIED'
        ? 'Analyser la reponse du client et adapter la proposition'
        : `Sequence arretee (${opts.stopReason})`);

    const oppIds = Array.from(
      new Set(activeTasks.map((t) => t.opportunityId).filter(Boolean) as string[]),
    );
    if (opts.opportunityId && !oppIds.includes(opts.opportunityId)) {
      oppIds.push(opts.opportunityId);
    }

    if (oppIds.length > 0) {
      await this.prisma.opportunity.updateMany({
        where: { id: { in: oppIds } },
        data: {
          lastInteractionAt: now,
          followUpPaused: true,
          followUpPauseReason: opts.stopReason,
          nextAction,
          nextActionAt:
            opts.stopReason === 'CUSTOMER_REPLIED'
              ? new Date(now.getTime() + 4 * 3600 * 1000)
              : null,
          updatedAt: now,
        },
      });
    }

    const targetIdentityId = opts.identityId || activeTasks.find((t) => t.identityId)?.identityId || null;
    const targetCustomerId = opts.customerId || activeTasks.find((t) => t.customerId)?.customerId || null;

    if (targetIdentityId) {
      await this.prisma.customerIdentity.update({
        where: { id: targetIdentityId },
        data: {
          lastInteractionAt: now,
          nextActionText: nextAction,
          nextActionAt:
            opts.stopReason === 'CUSTOMER_REPLIED'
              ? new Date(now.getTime() + 4 * 3600 * 1000)
              : null,
        },
      });

      await this.identityService.appendTimelineEvent({
        identityId: targetIdentityId,
        customerId: targetCustomerId,
        leadId: opts.leadId,
        opportunityId: oppIds[0] || null,
        eventCategory: 'FOLLOW_UP',
        eventType: 'SEQUENCE_STOPPED',
        title: `Arret immediat de ${ids.length} relance(s) programmee(s) : ${opts.stopReason}`,
        description: nextAction,
        actorUserId: opts.actorUserId || null,
      });
    }

    const notifyUserId = activeTasks.find((t) => t.assignedEmployeeId)?.assignedEmployeeId;
    if (notifyUserId) {
      await this.prisma.notification.create({
        data: {
          userId: notifyUserId,
          type: 'FOLLOW_UP_STOPPED',
          title: `Sequence de relance arretee (${opts.stopReason})`,
          body: `${ids.length} relance(s) automatique(s) annulee(s). Action : ${nextAction}`,
          linkUrl: targetCustomerId ? `/crm/customers/${targetCustomerId}` : '/crm?tab=opportunities',
        },
      });
    }

    return { stoppedCount: ids.length, stopReason: opts.stopReason, nextAction };
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async cronSweepDueFollowUps() {
    await this.evaluateDueFollowUps(new Date());
  }

  /**
   * Persistent server-side follow-up evaluator (never relies on browser timers).
   */
  async evaluateDueFollowUps(asOf = new Date()) {
    const due = await this.prisma.followUpTask.findMany({
      where: {
        status: FollowUpTaskStatus.SCHEDULED,
        scheduledFor: { lte: asOf },
      },
      include: {
        identity: { include: { preference: true } },
        opportunity: true,
        quotation: true,
      },
      orderBy: { scheduledFor: 'asc' },
      take: 50,
    });

    let promoted = 0;
    let escalated = 0;
    let stopped = 0;

    for (const fTask of due) {
      // Re-verify stop conditions before suggesting or escalating
      if (
        fTask.identity?.doNotContact ||
        fTask.identity?.humanTakeoverActive ||
        fTask.identity?.preference?.doNotContactCommercial ||
        fTask.opportunity?.status === 'WON' ||
        fTask.opportunity?.status === 'LOST'
      ) {
        await this.prisma.followUpTask.update({
          where: { id: fTask.id },
          data: {
            status: FollowUpTaskStatus.STOPPED,
            stopReason:
              fTask.opportunity?.status === 'WON'
                ? 'OPPORTUNITY_WON'
                : fTask.opportunity?.status === 'LOST'
                  ? 'OPPORTUNITY_LOST'
                  : 'DO_NOT_CONTACT',
            stoppedAt: new Date(),
          },
        });
        stopped++;
        continue;
      }

      const nextStatus =
        fTask.escalationLevel >= 2
          ? FollowUpTaskStatus.PENDING_APPROVAL
          : FollowUpTaskStatus.SUGGESTED;

      await this.prisma.followUpTask.update({
        where: { id: fTask.id },
        data: { status: nextStatus },
      });
      promoted++;

      // Create actionable CRM task for advisor / manager
      const assigneeId =
        fTask.assignedEmployeeId ||
        (await this.prisma.user.findFirst({ where: { isActive: true, deletedAt: null } }))?.id ||
        null;

      await this.prisma.task.create({
        data: {
          title: fTask.title,
          description: fTask.aiSuggestedMessage,
          taskType: TaskType.FOLLOW_UP,
          priority: fTask.priority,
          assigneeId,
          dueAt: asOf,
          leadId: fTask.leadId,
          customerId: fTask.customerId,
        },
      });

      if (fTask.opportunityId && fTask.escalationLevel > (fTask.opportunity?.escalationLevel ?? 0)) {
        await this.prisma.opportunity.update({
          where: { id: fTask.opportunityId },
          data: {
            escalationLevel: fTask.escalationLevel,
            nextAction: fTask.title,
            ...(fTask.dayOffset >= 15 ? { lifecycleStageCode: 'NURTURING' } : {}),
          },
        });
      }

      if (fTask.escalationLevel >= 2 && assigneeId) {
        escalated++;
        await this.prisma.notification.create({
          data: {
            userId: assigneeId,
            type: 'STALLED_OPPORTUNITY_ESCALATION',
            title: `Escalade J+${fTask.dayOffset} : ${fTask.title}`,
            body: fTask.aiSuggestedMessage,
            linkUrl: fTask.customerId ? `/crm/customers/${fTask.customerId}` : '/overview',
            entityType: 'FOLLOW_UP_TASK',
            entityId: fTask.id,
          },
        });
      }
    }

    return { evaluatedAt: asOf.toISOString(), promoted, escalated, stopped };
  }

  async executeFollowUpTask(followUpTaskId: string, actorUserId: string) {
    const task = await this.prisma.followUpTask.findUnique({ where: { id: followUpTaskId } });
    if (!task) throw new NotFoundException('Follow-up task not found');

    const updated = await this.prisma.followUpTask.update({
      where: { id: task.id },
      data: { status: FollowUpTaskStatus.EXECUTED, executedAt: new Date() },
    });

    await this.identityService.appendTimelineEvent({
      identityId: task.identityId,
      customerId: task.customerId,
      leadId: task.leadId,
      opportunityId: task.opportunityId,
      eventCategory: 'FOLLOW_UP',
      eventType: 'FOLLOW_UP_EXECUTED',
      title: `Relance executee : ${task.title}`,
      description: task.aiSuggestedMessage,
      actorUserId,
    });

    return updated;
  }
}
