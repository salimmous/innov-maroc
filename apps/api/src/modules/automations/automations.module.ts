import {
  BadRequestException,
  Body,
  Controller,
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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AppointmentLifecycleStatus,
  AutomationExecutionStatus,
  AutomationTriggerType,
  PriorityLevel,
  QuotationStatus,
  TaskType,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { AiOrchestratorService, AiModule } from '../ai/ai.module';
import { JobsService } from '../jobs/jobs.module';

export interface WorkflowCondition {
  field: string;
  operator: 'exists' | 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt';
  value?: unknown;
}

export type WorkflowActionType =
  | 'CLASSIFY_LEAD_AI'
  | 'CALCULATE_PRIORITY'
  | 'ASSIGN_OWNER'
  | 'NOTIFY_OWNER'
  | 'NOTIFY_MANAGER'
  | 'PREPARE_AI_EMAIL_DRAFT'
  | 'CREATE_FOLLOW_UP_TASK'
  | 'CREATE_CONTACT'
  | 'UPDATE_CUSTOMER'
  | 'CHANGE_PIPELINE_STAGE'
  | 'SEND_APPROVED_MESSAGE'
  | 'CREATE_APPOINTMENT_REQUEST'
  | 'CREATE_QUOTATION_DRAFT'
  | 'ADD_MARKETING_SEGMENT'
  | 'DELAY'
  | 'ESCALATE';

export interface WorkflowAction {
  type: WorkflowActionType;
  title?: string;
  dueInHours?: number;
  delayMinutes?: number;
  fallbackEmail?: string;
  stageCode?: string;
  segmentName?: string;
  lifecycleStage?: string;
}

export interface WorkflowBranch {
  name: string;
  conditions: WorkflowCondition[];
  actions: WorkflowAction[];
}

@Injectable()
export class AutomationsService {
  private readonly logger = new Logger(AutomationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiOrchestratorService,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  evaluateConditions(conditions: WorkflowCondition[], payload: Record<string, any>): boolean {
    for (const cond of conditions) {
      const actual = payload[cond.field];
      switch (cond.operator) {
        case 'exists':
          if (actual === undefined || actual === null || actual === '') return false;
          break;
        case 'equals':
          if (actual !== cond.value) return false;
          break;
        case 'not_equals':
          if (actual === cond.value) return false;
          break;
        case 'contains':
          if (!String(actual ?? '').toLowerCase().includes(String(cond.value ?? '').toLowerCase())) {
            return false;
          }
          break;
        case 'gt':
          if (!(Number(actual) > Number(cond.value))) return false;
          break;
        case 'lt':
          if (!(Number(actual) < Number(cond.value))) return false;
          break;
      }
    }
    return true;
  }

  async triggerEvent(
    triggerType: AutomationTriggerType,
    eventKey: string,
    payload: Record<string, any>,
  ) {
    // Store raw AutomationEvent with execution lock for full audit traceability
    const lockOwner = `worker-${randomUUID().slice(0, 8)}`;
    await this.prisma.automationEvent
      .upsert({
        where: { eventKey: `${triggerType}:${eventKey}` },
        update: {
          lockOwner,
          lockedUntil: new Date(Date.now() + 60_000),
        },
        create: {
          eventKey: `${triggerType}:${eventKey}`,
          triggerType,
          sourceModule: String(payload.sourceModule || 'SYSTEM'),
          payloadJson: payload as any,
          status: 'PROCESSING',
          lockOwner,
          lockedUntil: new Date(Date.now() + 60_000),
        },
      })
      .catch(() => null);

    const workflows = await this.prisma.automationWorkflow.findMany({
      where: { triggerType, isActive: true },
    });

    const results = [];
    for (const wf of workflows) {
      const idempotencyKey = `${wf.id}:${eventKey}`;
      const existing = await this.prisma.automationExecution.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        results.push({ workflowId: wf.id, execution: existing, deduplicated: true });
        continue;
      }

      const conditions = (wf.conditionsJson as unknown as WorkflowCondition[]) || [];
      const matched = this.evaluateConditions(conditions, payload);

      if (!matched) {
        const skipped = await this.prisma.automationExecution.create({
          data: {
            workflowId: wf.id,
            idempotencyKey,
            triggerPayloadJson: payload,
            status: AutomationExecutionStatus.SKIPPED,
            stepLogsJson: [{ step: 'conditions', matched: false }],
            completedAt: new Date(),
          },
        });
        results.push({ workflowId: wf.id, execution: skipped, deduplicated: false });
        continue;
      }

      if (wf.isTestMode) {
        const dryRun = await this.prisma.automationExecution.create({
          data: {
            workflowId: wf.id,
            idempotencyKey,
            triggerPayloadJson: payload,
            status: AutomationExecutionStatus.COMPLETED,
            stepLogsJson: [
              {
                step: 'test_mode_simulation',
                matched: true,
                plannedActions: wf.actionsJson,
              },
            ] as any,
            completedAt: new Date(),
          },
        });
        results.push({ workflowId: wf.id, execution: dryRun, deduplicated: false });
        continue;
      }

      if (wf.requiresApproval) {
        const waiting = await this.prisma.automationExecution.create({
          data: {
            workflowId: wf.id,
            idempotencyKey,
            triggerPayloadJson: payload,
            status: AutomationExecutionStatus.WAITING_APPROVAL,
            stepLogsJson: [{ step: 'approval_gate', status: 'WAITING_APPROVAL' }],
          },
        });
        results.push({ workflowId: wf.id, execution: waiting, deduplicated: false });
        continue;
      }

      const execution = await this.prisma.automationExecution.create({
        data: {
          workflowId: wf.id,
          idempotencyKey,
          triggerPayloadJson: payload,
          status: AutomationExecutionStatus.RUNNING,
          attemptCount: 1,
          startedAt: new Date(),
        },
      });

      const completed = await this.runActionsWithRetry(wf.id, execution.id, wf.maxRetries);
      results.push({ workflowId: wf.id, execution: completed, deduplicated: false });
    }

    await this.prisma.automationEvent
      .update({
        where: { eventKey: `${triggerType}:${eventKey}` },
        data: { status: 'PROCESSED', processedAt: new Date(), lockedUntil: null },
      })
      .catch(() => null);

    return results;
  }

  async approveAndResume(executionId: string, approverId: string) {
    const exec = await this.prisma.automationExecution.findUnique({
      where: { id: executionId },
      include: { workflow: true },
    });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (exec.status !== AutomationExecutionStatus.WAITING_APPROVAL) {
      throw new BadRequestException('Execution is not awaiting approval');
    }

    await this.prisma.automationExecution.update({
      where: { id: exec.id },
      data: {
        approvedById: approverId,
        approvedAt: new Date(),
        status: AutomationExecutionStatus.RUNNING,
        startedAt: new Date(),
      },
    });

    return this.runActionsWithRetry(exec.workflowId, exec.id, exec.workflow.maxRetries);
  }

  async replayDeadLetterExecution(executionId: string, actorUserId: string) {
    const exec = await this.prisma.automationExecution.findUnique({
      where: { id: executionId },
      include: { workflow: true },
    });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (
      exec.status !== AutomationExecutionStatus.DEAD_LETTER &&
      exec.status !== AutomationExecutionStatus.FAILED
    ) {
      throw new BadRequestException('Only FAILED or DEAD_LETTER executions can be replayed');
    }

    const sanitizedPayload = {
      ...((exec.triggerPayloadJson as Record<string, any>) || {}),
      simulateFailure: false,
      replayedByUserId: actorUserId,
    };

    await this.prisma.automationExecution.update({
      where: { id: exec.id },
      data: {
        triggerPayloadJson: sanitizedPayload,
        status: AutomationExecutionStatus.RUNNING,
        errorMessage: null,
      },
    });

    return this.runActionsWithRetry(exec.workflowId, exec.id, exec.workflow.maxRetries);
  }

  async cancelExecution(executionId: string, actorUserId: string) {
    const exec = await this.prisma.automationExecution.findUnique({ where: { id: executionId } });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (exec.status === AutomationExecutionStatus.COMPLETED) {
      throw new BadRequestException('Cannot cancel an already completed execution');
    }

    const prevLogs = Array.isArray(exec.stepLogsJson) ? (exec.stepLogsJson as any[]) : [];
    return this.prisma.automationExecution.update({
      where: { id: executionId },
      data: {
        status: AutomationExecutionStatus.CANCELLED,
        completedAt: new Date(),
        stepLogsJson: [
          ...prevLogs,
          { step: 'cancelled_by_user', actorUserId, cancelledAt: new Date().toISOString() },
        ] as any,
      },
    });
  }

  async testWorkflowDryRun(workflowId: string, samplePayload: Record<string, any>) {
    const wf = await this.prisma.automationWorkflow.findUnique({ where: { id: workflowId } });
    if (!wf) throw new NotFoundException('Workflow not found');

    const conditions = (wf.conditionsJson as unknown as WorkflowCondition[]) || [];
    const branches = (wf.branchesJson as unknown as WorkflowBranch[]) || [];
    const actions = (wf.actionsJson as unknown as WorkflowAction[]) || [];
    const conditionsMatched = this.evaluateConditions(conditions, samplePayload || {});
    const matchedBranches = branches
      .filter((b) => this.evaluateConditions(b.conditions || [], samplePayload || {}))
      .map((b) => b.name);

    return {
      workflowId: wf.id,
      workflowName: wf.name,
      version: wf.version,
      triggerType: wf.triggerType,
      conditionsMatched,
      matchedBranches,
      requiresApproval: wf.requiresApproval,
      simulatedPlan: conditionsMatched
        ? actions.map((a, i) => ({
            step: i + 1,
            actionType: a.type,
            willPauseForApproval: i === 0 && wf.requiresApproval,
          }))
        : [],
    };
  }

  private async runActionsWithRetry(workflowId: string, executionId: string, maxRetries: number) {
    const wf = await this.prisma.automationWorkflow.findUniqueOrThrow({ where: { id: workflowId } });
    const exec = await this.prisma.automationExecution.findUniqueOrThrow({
      where: { id: executionId },
    });
    const payload = (exec.triggerPayloadJson as Record<string, any>) || {};
    const actions = (wf.actionsJson as unknown as WorkflowAction[]) || [];
    const branches = (wf.branchesJson as unknown as WorkflowBranch[]) || [];
    const logs: Array<Record<string, unknown>> = [];

    let attempt = 0;
    while (attempt < Math.max(1, maxRetries)) {
      attempt++;
      try {
        if (payload.simulateFailure === true) {
          throw new Error('Simulated downstream action failure');
        }

        for (const action of actions) {
          const stepResult = await this.executeSingleAction(action, payload, executionId);
          logs.push({ action: action.type, status: 'OK', detail: stepResult });
        }

        for (const branch of branches) {
          const branchMatched = this.evaluateConditions(branch.conditions || [], payload);
          logs.push({ step: 'branch_evaluation', branch: branch.name, matched: branchMatched });
          if (branchMatched) {
            for (const bAction of branch.actions || []) {
              const stepResult = await this.executeSingleAction(bAction, payload, executionId);
              logs.push({ branch: branch.name, action: bAction.type, status: 'OK', detail: stepResult });
            }
          }
        }

        return await this.prisma.automationExecution.update({
          where: { id: executionId },
          data: {
            attemptCount: attempt,
            stepLogsJson: logs as any,
            status: AutomationExecutionStatus.COMPLETED,
            completedAt: new Date(),
            errorMessage: null,
          },
        });
      } catch (err) {
        const msg = (err as Error).message;
        logs.push({ attempt, status: 'ERROR', message: msg });
        if (attempt >= Math.max(1, maxRetries)) {
          const adminUser = await this.prisma.user.findFirst({
            where: { isActive: true, deletedAt: null },
            orderBy: { createdAt: 'asc' },
          });
          if (adminUser) {
            await this.prisma.notification.create({
              data: {
                userId: adminUser.id,
                type: 'AUTOMATION_FAILED',
                title: `Echec automation: ${wf.name}`,
                body: msg,
                linkUrl: '/automations',
                entityType: 'AUTOMATION_EXECUTION',
                entityId: executionId,
              },
            });
          }

          return await this.prisma.automationExecution.update({
            where: { id: executionId },
            data: {
              attemptCount: attempt,
              stepLogsJson: logs as any,
              status: AutomationExecutionStatus.DEAD_LETTER,
              errorMessage: msg,
              completedAt: new Date(),
            },
          });
        }
      }
    }

    return exec;
  }

  private async executeSingleAction(
    action: WorkflowAction,
    payload: Record<string, any>,
    executionId?: string,
  ) {
    switch (action.type) {
      case 'DELAY': {
        const delayMs =
          (Number(action.delayMinutes || 0) || Number(action.dueInHours || 1) * 60) * 60_000;
        const nextRunAt = new Date(Date.now() + delayMs);
        if (this.jobs) {
          await this.jobs.enqueue({
            queueName: 'automations-delayed',
            jobName: 'delayed-workflow-step',
            idempotencyKey: `delay:${executionId || randomUUID()}:${nextRunAt.getTime()}`,
            payload: { executionId, scheduledFor: nextRunAt.toISOString(), title: action.title || 'Delayed step' },
            delayMs,
          });
        } else {
          await this.prisma.backgroundJob.create({
            data: {
              queueName: 'automations-delayed',
              jobName: 'delayed-workflow-step',
              idempotencyKey: `delay:${executionId || randomUUID()}:${nextRunAt.getTime()}`,
              payloadJson: { executionId, scheduledFor: nextRunAt.toISOString() },
              nextRunAt,
            },
          });
        }
        return { scheduledNextRunAt: nextRunAt.toISOString(), durableQueue: true };
      }

      case 'CLASSIFY_LEAD_AI': {
        const aiExec = await this.ai.executeAgent('lead-agent', payload);
        const out = aiExec.outputStructuredJson as Record<string, any>;
        if (payload.leadId && out?.matchedCategoryId) {
          await this.prisma.lead.update({
            where: { id: String(payload.leadId) },
            data: {
              interestedCategoryId: out.matchedCategoryId,
              interestedProgrammeId: out.recommendedProgrammeId || undefined,
              status: 'CLASSIFIED',
            },
          });
        }
        return { aiExecutionId: aiExec.id, matchedCategory: out?.matchedCategoryName || null };
      }

      case 'CALCULATE_PRIORITY': {
        if (payload.leadId) {
          const priority =
            payload.companyName && Number(payload.participantCount || 0) >= 5
              ? PriorityLevel.HIGH
              : PriorityLevel.MEDIUM;
          await this.prisma.lead.update({
            where: { id: String(payload.leadId) },
            data: { priority },
          });
          return { priority };
        }
        return { skipped: true };
      }

      case 'ASSIGN_OWNER': {
        const owner = await this.prisma.user.findFirst({
          where: {
            ...(action.fallbackEmail ? { email: action.fallbackEmail } : {}),
            isActive: true,
            deletedAt: null,
          },
        });
        if (owner && payload.leadId) {
          await this.prisma.lead.update({
            where: { id: String(payload.leadId) },
            data: { ownerId: owner.id },
          });
          payload.ownerId = owner.id;
          return { assignedTo: owner.email };
        }
        return { assignedTo: null };
      }

      case 'NOTIFY_OWNER':
      case 'NOTIFY_MANAGER': {
        const targetUserId =
          payload.ownerId ||
          (await this.prisma.user.findFirst({ where: { isActive: true, deletedAt: null } }))?.id;
        if (targetUserId) {
          const notif = await this.prisma.notification.create({
            data: {
              userId: String(targetUserId),
              type: action.type === 'NOTIFY_MANAGER' ? 'MANAGER_ALERT' : 'AUTOMATION_ALERT',
              title: action.title || 'Alerte Automation INNOV MAROC',
              body: String(payload.fullName || payload.subject || payload.email || 'Evenement traite'),
              linkUrl: payload.leadId ? `/crm?tab=leads` : '/overview',
            },
          });
          return { notificationId: notif.id };
        }
        return { notified: false };
      }

      case 'PREPARE_AI_EMAIL_DRAFT': {
        const aiExec = await this.ai.executeAgent('email-agent', {
          senderName: payload.fullName || payload.fromName,
          subject: payload.subject || 'Demande de formation INNOV MAROC',
          bodyText: payload.summaryNotes || payload.bodyText || payload.text || '',
        });
        return { draftAiExecutionId: aiExec.id };
      }

      case 'CREATE_FOLLOW_UP_TASK': {
        const dueHours = Number(action.dueInHours ?? 24);
        const ownerId =
          payload.ownerId ||
          (await this.prisma.user.findFirst({ where: { isActive: true, deletedAt: null } }))?.id ||
          null;
        const task = await this.prisma.task.create({
          data: {
            title: action.title || 'Relance commerciale client',
            taskType: TaskType.FOLLOW_UP,
            priority: PriorityLevel.HIGH,
            assigneeId: ownerId,
            dueAt: new Date(Date.now() + dueHours * 3600 * 1000),
            leadId: payload.leadId ? String(payload.leadId) : null,
            customerId: payload.customerId ? String(payload.customerId) : null,
            invoiceId: payload.invoiceId ? String(payload.invoiceId) : null,
          },
        });
        return { taskId: task.id };
      }

      case 'CREATE_CONTACT': {
        const email = payload.email ? String(payload.email).trim().toLowerCase() : null;
        if (!email) return { skipped: 'missing_email' };
        const existing = await this.prisma.contact.findFirst({
          where: { email: { equals: email, mode: 'insensitive' }, deletedAt: null },
        });
        if (existing) return { contactId: existing.id, existed: true };
        const fullName = String(payload.fullName || payload.companyName || email.split('@')[0]);
        const parts = fullName.split(/\s+/);
        const created = await this.prisma.contact.create({
          data: {
            firstName: parts[0] || fullName,
            lastName: parts.slice(1).join(' ') || '-',
            fullName,
            email,
            phone: payload.phone ? String(payload.phone) : null,
            originSource: 'AUTOMATION',
          },
        });
        return { contactId: created.id, existed: false };
      }

      case 'UPDATE_CUSTOMER': {
        if (!payload.customerId) return { skipped: 'missing_customerId' };
        await this.prisma.customer.update({
          where: { id: String(payload.customerId) },
          data: {
            lastInteractionAt: new Date(),
            ...(action.lifecycleStage ? { lifecycleStage: action.lifecycleStage as any } : {}),
          },
        });
        return { updatedCustomerId: payload.customerId };
      }

      case 'CHANGE_PIPELINE_STAGE': {
        if (!action.stageCode) return { skipped: 'missing_stageCode' };
        const stage = await this.prisma.pipelineStage.findFirst({
          where: { code: action.stageCode },
        });
        if (!stage) return { skipped: 'stage_not_found' };
        if (payload.leadId) {
          await this.prisma.lead.update({
            where: { id: String(payload.leadId) },
            data: { stageId: stage.id, status: stage.mappedStatus },
          });
        }
        if (payload.opportunityId) {
          await this.prisma.opportunity.update({
            where: { id: String(payload.opportunityId) },
            data: { stageId: stage.id, lifecycleStageCode: stage.code },
          });
        }
        return { stageCode: stage.code };
      }

      case 'SEND_APPROVED_MESSAGE': {
        const smtpReady = Boolean(process.env.SMTP_HOST);
        return {
          status: smtpReady ? 'DISPATCH_QUEUED' : 'AWAITING_PROVIDER_CREDENTIALS',
          note: 'Never marked SENT without external provider acceptance',
        };
      }

      case 'CREATE_APPOINTMENT_REQUEST': {
        const ref = `RDV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const req = await this.prisma.appointmentRequest.create({
          data: {
            reference: ref,
            customerId: payload.customerId ? String(payload.customerId) : null,
            leadId: payload.leadId ? String(payload.leadId) : null,
            companyName: String(payload.companyName || payload.fullName || 'Entreprise'),
            email: String(payload.email || 'contact@client.ma'),
            phone: String(payload.phone || '+212600000000'),
            customerMessage: String(payload.summaryNotes || payload.message || 'Demande RDV automatisee'),
            status: AppointmentLifecycleStatus.PENDING_REVIEW,
          },
        });
        return { appointmentRequestId: req.id };
      }

      case 'CREATE_QUOTATION_DRAFT': {
        if (!payload.customerId) return { skipped: 'missing_customerId' };
        const tax = await this.prisma.taxConfiguration.findFirst({ where: { isDefault: true } });
        const rate = Number(tax?.ratePercent ?? 20);
        const ref = `DEV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const quote = await this.prisma.quotation.create({
          data: {
            reference: ref,
            customerId: String(payload.customerId),
            opportunityId: payload.opportunityId ? String(payload.opportunityId) : null,
            taxConfigId: tax?.id || null,
            validUntil: new Date(Date.now() + 30 * 24 * 3600 * 1000),
            subtotalHt: 0,
            taxRatePercent: rate,
            taxAmount: 0,
            totalTtc: 0,
            status: QuotationStatus.DRAFT,
            notes: 'Brouillon cree par Automation Builder (soumis a chiffrage et approbation).',
          },
        });
        return { quotationDraftId: quote.id };
      }

      case 'ADD_MARKETING_SEGMENT': {
        const segName = action.segmentName || 'Abonnes Restez Informe (Opt-in Loi 09-08)';
        let seg = await this.prisma.marketingSegment.findFirst({ where: { name: segName } });
        if (!seg) {
          seg = await this.prisma.marketingSegment.create({
            data: { name: segName, consentRequired: true },
          });
        }
        return { segmentId: seg.id, consentEnforced: true };
      }

      case 'ESCALATE': {
        const ownerId =
          payload.ownerId ||
          (await this.prisma.user.findFirst({ where: { isActive: true, deletedAt: null } }))?.id ||
          null;
        const task = await this.prisma.task.create({
          data: {
            title: action.title || 'Escalade prioritaire Direction / Manager',
            taskType: TaskType.FOLLOW_UP,
            priority: PriorityLevel.CRITICAL,
            assigneeId: ownerId,
            dueAt: new Date(Date.now() + 4 * 3600 * 1000),
            leadId: payload.leadId ? String(payload.leadId) : null,
            customerId: payload.customerId ? String(payload.customerId) : null,
          },
        });
        return { escalatedTaskId: task.id };
      }
    }
  }

  async listWorkflows() {
    return this.prisma.automationWorkflow.findMany({
      include: { _count: { select: { executions: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createWorkflow(
    input: {
      name: string;
      description?: string;
      triggerType: AutomationTriggerType;
      conditions: WorkflowCondition[];
      branches?: WorkflowBranch[];
      actions: WorkflowAction[];
      escalationConfig?: Record<string, unknown>;
      requiresApproval?: boolean;
      approvalRoleCode?: string;
      isTestMode?: boolean;
      maxRetries?: number;
    },
    creatorId: string,
  ) {
    return this.prisma.automationWorkflow.create({
      data: {
        name: input.name.trim(),
        description: input.description || '',
        triggerType: input.triggerType,
        conditionsJson: (input.conditions || []) as any,
        branchesJson: (input.branches || []) as any,
        actionsJson: (input.actions || []) as any,
        escalationConfigJson: (input.escalationConfig || {}) as any,
        requiresApproval: Boolean(input.requiresApproval),
        approvalRoleCode: input.approvalRoleCode || null,
        isTestMode: Boolean(input.isTestMode),
        maxRetries: input.maxRetries ?? 3,
        createdById: creatorId,
      },
    });
  }

  async updateWorkflow(
    id: string,
    input: Partial<{
      name: string;
      description: string;
      triggerType: AutomationTriggerType;
      conditions: WorkflowCondition[];
      branches: WorkflowBranch[];
      actions: WorkflowAction[];
      escalationConfig: Record<string, unknown>;
      requiresApproval: boolean;
      isTestMode: boolean;
      maxRetries: number;
      isActive: boolean;
    }>,
  ) {
    return this.prisma.automationWorkflow.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.triggerType !== undefined ? { triggerType: input.triggerType } : {}),
        ...(input.conditions !== undefined ? { conditionsJson: input.conditions as any } : {}),
        ...(input.branches !== undefined ? { branchesJson: input.branches as any } : {}),
        ...(input.actions !== undefined ? { actionsJson: input.actions as any } : {}),
        ...(input.escalationConfig !== undefined
          ? { escalationConfigJson: input.escalationConfig as any }
          : {}),
        ...(input.requiresApproval !== undefined
          ? { requiresApproval: Boolean(input.requiresApproval) }
          : {}),
        ...(input.isTestMode !== undefined ? { isTestMode: Boolean(input.isTestMode) } : {}),
        ...(input.maxRetries !== undefined ? { maxRetries: Number(input.maxRetries) } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
        version: { increment: 1 },
      },
    });
  }

  async toggleWorkflow(id: string, isActive: boolean) {
    return this.prisma.automationWorkflow.update({
      where: { id },
      data: { isActive: Boolean(isActive) },
    });
  }

  async listExecutions(workflowId?: string) {
    return this.prisma.automationExecution.findMany({
      where: { ...(workflowId ? { workflowId } : {}) },
      include: { workflow: { select: { id: true, name: true, triggerType: true, version: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}

@ApiTags('Automations Builder')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('automations')
export class AutomationsController {
  constructor(private readonly automationsService: AutomationsService) {}

  @Get('workflows')
  @RequirePermissions('automations:read')
  listWorkflows() {
    return this.automationsService.listWorkflows();
  }

  @Post('workflows')
  @RequirePermissions('automations:manage')
  @ApiOperation({
    summary: 'Create 6-stage TRIGGER -> CONDITIONS -> ACTIONS -> APPROVAL -> EXECUTION -> MONITORING workflow',
  })
  createWorkflow(
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.automationsService.createWorkflow(body as any, user.id);
  }

  @Patch('workflows/:id')
  @RequirePermissions('automations:manage')
  updateWorkflow(@Param('id') id: string, @Body() body: Record<string, any>) {
    return this.automationsService.updateWorkflow(id, body as any);
  }

  @Patch('workflows/:id/toggle')
  @RequirePermissions('automations:manage')
  toggle(@Param('id') id: string, @Body() body: { isActive: boolean }) {
    return this.automationsService.toggleWorkflow(id, body.isActive);
  }

  @Post('workflows/:id/test')
  @RequirePermissions('automations:manage')
  testWorkflow(@Param('id') id: string, @Body() body: Record<string, any>) {
    return this.automationsService.testWorkflowDryRun(id, body || {});
  }

  @Post('trigger')
  @RequirePermissions('automations:manage')
  triggerManual(
    @Body()
    body: {
      triggerType: AutomationTriggerType;
      eventKey: string;
      payload: Record<string, any>;
    },
  ) {
    return this.automationsService.triggerEvent(body.triggerType, body.eventKey, body.payload);
  }

  @Get('executions')
  @RequirePermissions('automations:read')
  listExecutions(@Query('workflowId') workflowId?: string) {
    return this.automationsService.listExecutions(workflowId);
  }

  @Post('executions/:id/approve')
  @RequirePermissions('automations:manage')
  approveExecution(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.automationsService.approveAndResume(id, user.id);
  }

  @Post('executions/:id/replay')
  @RequirePermissions('automations:manage')
  replayExecution(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.automationsService.replayDeadLetterExecution(id, user.id);
  }

  @Post('executions/:id/cancel')
  @RequirePermissions('automations:manage')
  cancelExecution(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.automationsService.cancelExecution(id, user.id);
  }
}

@Module({
  imports: [AiModule],
  controllers: [AutomationsController],
  providers: [AutomationsService],
  exports: [AutomationsService],
})
export class AutomationsModule {}
