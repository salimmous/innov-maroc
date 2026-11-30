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
  OnModuleInit,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AppointmentLifecycleStatus,
  AutomationExecutionStatus,
  AutomationTriggerType,
  Prisma,
  PriorityLevel,
  QuotationStatus,
  TaskType,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { AiOrchestratorService, AiModule } from '../ai/ai.module';
import { JobsService, OutboxService } from '../jobs/jobs.module';
import {
  CreateWorkflowDto,
  RejectExecutionDto,
  ToggleWorkflowDto,
  TriggerAutomationDto,
  UpdateWorkflowDto,
} from './dto/automations.dto';

export interface AutomationTriggerContext {
  actorUserId?: string;
  actorPermissions?: string[];
  trustedSystem?: boolean;
  correlationId?: string;
  executionDepth?: number;
}

const OUTBOX_EVENT_TRIGGER_MAP: Array<[string, AutomationTriggerType]> = [
  ['INCOMING_EMAIL', AutomationTriggerType.INCOMING_EMAIL],
  ['INCOMING_WHATSAPP', AutomationTriggerType.INCOMING_WHATSAPP],
  ['NEW_FACEBOOK_LEAD', AutomationTriggerType.NEW_FACEBOOK_LEAD],
  ['APPOINTMENT_REQUEST', AutomationTriggerType.APPOINTMENT_REQUEST],
  ['APPOINTMENT_CONFIRMED', AutomationTriggerType.APPOINTMENT_CONFIRMED],
  ['CUSTOMER_REPLY', AutomationTriggerType.CUSTOMER_REPLY],
  ['QUOTATION_SENT', AutomationTriggerType.QUOTATION_SENT],
  ['REGISTRATION_CONFIRMED', AutomationTriggerType.REGISTRATION_CONFIRMED],
  ['TRAINING_APPROACHING', AutomationTriggerType.TRAINING_APPROACHING],
  ['TRAINING_COMPLETED', AutomationTriggerType.TRAINING_COMPLETED],
  ['PAYMENT_RECEIVED', AutomationTriggerType.PAYMENT_RECEIVED],
  ['INVOICE_OVERDUE', AutomationTriggerType.INVOICE_OVERDUE],
  ['CUSTOMER_INACTIVE', AutomationTriggerType.CUSTOMER_INACTIVE],
  ['SUPPORT_TICKET_CREATED', AutomationTriggerType.SUPPORT_TICKET_CREATED],
  ['CONTRACT_EXPIRING', AutomationTriggerType.CONTRACT_EXPIRING],
];

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface WorkflowCondition {
  field: string;
  operator: 'exists' | 'equals' | 'not_equals' | 'contains' | 'not_contains' | 'in' | 'gt' | 'lt';
  value?: unknown;
}

const VALID_WORKFLOW_ACTION_TYPES = new Set<string>([
  'CLASSIFY_LEAD_AI',
  'CALCULATE_PRIORITY',
  'ASSIGN_OWNER',
  'NOTIFY_OWNER',
  'NOTIFY_MANAGER',
  'PREPARE_AI_EMAIL_DRAFT',
  'CREATE_FOLLOW_UP_TASK',
  'CREATE_CONTACT',
  'UPDATE_CUSTOMER',
  'CHANGE_PIPELINE_STAGE',
  'SEND_APPROVED_MESSAGE',
  'CREATE_APPOINTMENT_REQUEST',
  'CREATE_QUOTATION_DRAFT',
  'ADD_MARKETING_SEGMENT',
  'DELAY',
  'ESCALATE',
]);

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
  conditionLogic?: 'AND' | 'OR';
  conditions: WorkflowCondition[];
  actions: WorkflowAction[];
}

export const WORKFLOW_ACTION_REGISTRY: Record<
  WorkflowActionType,
  {
    description: string;
    requiredPermission: string;
    sensitive: boolean;
    timeoutMs: number;
  }
> = {
  CLASSIFY_LEAD_AI: {
    description: 'Classify incoming lead with policy-guarded AI agent',
    requiredPermission: 'automations:execute',
    sensitive: false,
    timeoutMs: 15_000,
  },
  CALCULATE_PRIORITY: {
    description: 'Compute deterministic lead priority score',
    requiredPermission: 'automations:execute',
    sensitive: false,
    timeoutMs: 5_000,
  },
  ASSIGN_OWNER: {
    description: 'Assign active employee owner to lead',
    requiredPermission: 'crm:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
  NOTIFY_OWNER: {
    description: 'Send internal notification to record owner',
    requiredPermission: 'automations:execute',
    sensitive: false,
    timeoutMs: 5_000,
  },
  NOTIFY_MANAGER: {
    description: 'Send internal alert notification to manager',
    requiredPermission: 'automations:execute',
    sensitive: false,
    timeoutMs: 5_000,
  },
  PREPARE_AI_EMAIL_DRAFT: {
    description: 'Generate supervised AI email draft without sending',
    requiredPermission: 'communications:write',
    sensitive: false,
    timeoutMs: 15_000,
  },
  CREATE_FOLLOW_UP_TASK: {
    description: 'Create CRM follow-up task with SLA due date',
    requiredPermission: 'tasks:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
  CREATE_CONTACT: {
    description: 'Create or deduplicate CRM contact record',
    requiredPermission: 'crm:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
  UPDATE_CUSTOMER: {
    description: 'Update customer lifecycle timestamp or stage',
    requiredPermission: 'crm:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
  CHANGE_PIPELINE_STAGE: {
    description: 'Move lead or opportunity to target pipeline stage',
    requiredPermission: 'crm:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
  SEND_APPROVED_MESSAGE: {
    description: 'Dispatch human-approved SMTP message after suppression check',
    requiredPermission: 'communications:send',
    sensitive: true,
    timeoutMs: 15_000,
  },
  CREATE_APPOINTMENT_REQUEST: {
    description: 'Create PENDING_REVIEW appointment request',
    requiredPermission: 'crm:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
  CREATE_QUOTATION_DRAFT: {
    description: 'Create DRAFT quotation awaiting commercial pricing',
    requiredPermission: 'finance:write',
    sensitive: true,
    timeoutMs: 8_000,
  },
  ADD_MARKETING_SEGMENT: {
    description: 'Enroll consented non-suppressed contact in marketing segment',
    requiredPermission: 'marketing:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
  DELAY: {
    description: 'Durable timer pause with persistent resume cursor',
    requiredPermission: 'automations:execute',
    sensitive: false,
    timeoutMs: 5_000,
  },
  ESCALATE: {
    description: 'Create CRITICAL escalation task for management',
    requiredPermission: 'tasks:write',
    sensitive: false,
    timeoutMs: 5_000,
  },
};

@Injectable()
export class AutomationsService implements OnModuleInit {
  private readonly logger = new Logger(AutomationsService.name);
  private isRecoveringStale = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiOrchestratorService,
    @Optional() private readonly jobs?: JobsService,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  onModuleInit(): void {
    this.jobs?.registerHandler(
      'automations-delayed',
      'delayed-workflow-step',
      async (jobPayload) => {
        const executionId = String(jobPayload.executionId || '');
        const resumeFromIndex = Number(jobPayload.resumeFromIndex ?? 0);
        if (!executionId) return;
        await this.resumeDelayedExecution(executionId, resumeFromIndex);
      },
    );

    this.outbox?.registerSubscriber('LEAD_CREATED', async (event) => {
      const trigger =
        String(event.payload?.source || '').toUpperCase() === 'WEBSITE'
          ? AutomationTriggerType.NEW_WEBSITE_LEAD
          : AutomationTriggerType.NEW_LEAD;
      const eventKey = String(event.payload?.eventKey || `outbox:${event.idempotencyKey}`);
      const correlationId = event.payload?.correlationId
        ? String(event.payload.correlationId)
        : event.idempotencyKey;
      await this.triggerEvent(
        trigger,
        eventKey,
        {
          ...event.payload,
          outboxEventId: event.id,
        },
        {
          trustedSystem: true,
          correlationId,
        },
      );
    });

    for (const [eventName, triggerType] of OUTBOX_EVENT_TRIGGER_MAP) {
      this.outbox?.registerSubscriber(eventName, async (event) => {
        const eventKey = String(event.payload?.eventKey || `outbox:${event.idempotencyKey}`);
        const correlationId = event.payload?.correlationId
          ? String(event.payload.correlationId)
          : event.idempotencyKey;
        await this.triggerEvent(
          triggerType,
          eventKey,
          {
            ...event.payload,
            outboxEventId: event.id,
          },
          {
            trustedSystem: true,
            correlationId,
          },
        );
      });
    }
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async recoverStaleExecutions(): Promise<void> {
    if (this.isRecoveringStale || !this.prisma.automationExecution?.findMany) {
      return;
    }
    this.isRecoveringStale = true;
    try {
      const now = new Date();
      const staleStartedCutoff = new Date(now.getTime() - 120_000);
      const stale = await this.prisma.automationExecution.findMany({
        where: {
          status: AutomationExecutionStatus.RUNNING,
          OR: [
            { lockedUntil: { lt: now } },
            { lockedUntil: null, startedAt: { lt: staleStartedCutoff } },
          ],
        },
        include: { workflow: { select: { id: true, maxRetries: true } } },
        take: 25,
      });
      if (!Array.isArray(stale) || stale.length === 0) return;

      for (const exec of stale) {
        const lockOwner = `recovery-${randomUUID().slice(0, 8)}`;
        const nextLockUntil = new Date(Date.now() + 90_000);
        const claimed = await this.prisma.automationExecution.updateMany({
          where: {
            id: exec.id,
            status: AutomationExecutionStatus.RUNNING,
            OR: [
              { lockedUntil: { lt: now } },
              { lockedUntil: null, startedAt: { lt: staleStartedCutoff } },
            ],
          },
          data: {
            lockOwner,
            lockedUntil: nextLockUntil,
          },
        });
        if (!claimed?.count) continue;

        const maxRetries = Math.max(1, Number(exec.workflow?.maxRetries ?? 3));
        if ((exec.attemptCount || 0) >= maxRetries) {
          const prevLogs = Array.isArray(exec.stepLogsJson) ? (exec.stepLogsJson as any[]) : [];
          await this.prisma.automationExecution.updateMany({
            where: { id: exec.id, status: AutomationExecutionStatus.RUNNING },
            data: {
              status: AutomationExecutionStatus.DEAD_LETTER,
              errorMessage: 'Stale worker lock recovery exceeded max retries',
              lockedUntil: null,
              lockOwner: null,
              completedAt: new Date(),
              stepLogsJson: [
                ...prevLogs,
                { step: 'stale_lock_recovery', status: 'DEAD_LETTER', at: new Date().toISOString() },
              ] as any,
            },
          });
          continue;
        }

        await this.runActionsWithRetry(exec.workflowId, exec.id, maxRetries).catch((err) => {
          this.logger.warn(
            `Stale automation execution recovery failed for ${exec.id}: ${(err as Error).message}`,
          );
        });
      }
    } finally {
      this.isRecoveringStale = false;
    }
  }

  private resolveConditionField(payload: Record<string, any>, field: string): unknown {
    if (!field || !payload || typeof payload !== 'object') return undefined;
    if (UNSAFE_OBJECT_KEYS.has(field)) return undefined;
    if (Object.prototype.hasOwnProperty.call(payload, field)) {
      return payload[field];
    }
    let current: any = payload;
    for (const key of field.split('.')) {
      if (!key || UNSAFE_OBJECT_KEYS.has(key) || current == null || typeof current !== 'object') {
        return undefined;
      }
      if (!Object.prototype.hasOwnProperty.call(current, key)) {
        return undefined;
      }
      current = current[key];
    }
    return current;
  }

  private evaluateSingleCondition(cond: WorkflowCondition, payload: Record<string, any>): boolean {
    const actual = this.resolveConditionField(payload, cond.field);
    switch (cond.operator) {
      case 'exists':
        return actual !== undefined && actual !== null && actual !== '';
      case 'equals':
        return actual === cond.value;
      case 'not_equals':
        return actual !== cond.value;
      case 'contains':
        return String(actual ?? '')
          .toLowerCase()
          .includes(String(cond.value ?? '').toLowerCase());
      case 'not_contains':
        return !String(actual ?? '')
          .toLowerCase()
          .includes(String(cond.value ?? '').toLowerCase());
      case 'in': {
        const list = Array.isArray(cond.value)
          ? cond.value
          : String(cond.value ?? '')
              .split(',')
              .map((v) => v.trim());
        return list.includes(actual as any) || list.includes(String(actual ?? ''));
      }
      case 'gt': {
        if (actual === null || actual === undefined || actual === '' || Array.isArray(actual)) {
          return false;
        }
        const lhs = Number(actual);
        const rhs = Number(cond.value);
        return Number.isFinite(lhs) && Number.isFinite(rhs) && lhs > rhs;
      }
      case 'lt': {
        if (actual === null || actual === undefined || actual === '' || Array.isArray(actual)) {
          return false;
        }
        const lhs = Number(actual);
        const rhs = Number(cond.value);
        return Number.isFinite(lhs) && Number.isFinite(rhs) && lhs < rhs;
      }
      default:
        return false;
    }
  }

  evaluateConditions(
    conditions: WorkflowCondition[],
    payload: Record<string, any>,
    logic: 'AND' | 'OR' = 'AND',
  ): boolean {
    if (!conditions || conditions.length === 0) return true;
    return logic === 'OR'
      ? conditions.some((cond) => this.evaluateSingleCondition(cond, payload))
      : conditions.every((cond) => this.evaluateSingleCondition(cond, payload));
  }

  private buildDefinitionSnapshot(wf: {
    version?: number;
    triggerType: AutomationTriggerType;
    conditionsJson: unknown;
    branchesJson: unknown;
    actionsJson: unknown;
    escalationConfigJson: unknown;
    requiresApproval: boolean;
    approvalRoleCode?: string | null;
    maxRetries: number;
  }) {
    return {
      version: Number(wf.version ?? 1),
      triggerType: wf.triggerType,
      conditionsJson: wf.conditionsJson,
      branchesJson: wf.branchesJson,
      actionsJson: wf.actionsJson,
      escalationConfigJson: wf.escalationConfigJson,
      requiresApproval: Boolean(wf.requiresApproval),
      approvalRoleCode: wf.approvalRoleCode || null,
      maxRetries: Number(wf.maxRetries ?? 3),
    };
  }

  private async createExecutionIdempotent(
    idempotencyKey: string,
    data: Prisma.AutomationExecutionUncheckedCreateInput,
  ): Promise<{ execution: any; deduplicated: boolean }> {
    try {
      const created = await this.prisma.automationExecution.create({ data });
      return { execution: created, deduplicated: false };
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        const existing = await this.prisma.automationExecution.findUnique({
          where: { idempotencyKey },
        });
        if (existing) {
          return { execution: existing, deduplicated: true };
        }
      }
      throw err;
    }
  }

  async triggerEvent(
    triggerType: AutomationTriggerType,
    eventKey: string,
    payload: Record<string, any>,
    context?: AutomationTriggerContext,
  ) {
    const executionDepth = Number(context?.executionDepth ?? payload?._authContext?.executionDepth ?? 0);
    if (executionDepth > 5) {
      throw new BadRequestException('Automation execution depth limit exceeded (cycle guard)');
    }

    const correlationId =
      context?.correlationId ||
      (typeof payload?.correlationId === 'string' && payload.correlationId.trim()) ||
      `corr-${randomUUID().slice(0, 12)}`;

    const {
      _authContext: _ignoredAuthCtx,
      actorPermissions: _ignoredPerms,
      approved: _ignoredApproved,
      actorUserId: _ignoredActorUserId,
      ...cleanPayload
    } = payload || {};

    const trustedSystem = context?.trustedSystem ?? true;
    const safePayload: Record<string, any> = {
      ...cleanPayload,
      correlationId,
      ...(context?.actorUserId ? { actorUserId: context.actorUserId } : {}),
      _authContext: {
        trustedSystem,
        actorUserId: context?.actorUserId,
        actorPermissions: Array.isArray(context?.actorPermissions)
          ? context!.actorPermissions.map(String)
          : [],
        correlationId,
        executionDepth: executionDepth + 1,
      } satisfies AutomationTriggerContext,
    };

    const fullEventKey = `${triggerType}:${eventKey}`;
    const lockOwner = `worker-${randomUUID().slice(0, 8)}`;
    const now = new Date();
    const lockExpiry = new Date(now.getTime() + 60_000);

    let eventLockAcquired = true;
    if (this.prisma.automationEvent?.create) {
      try {
        await this.prisma.automationEvent.create({
          data: {
            eventKey: fullEventKey,
            triggerType,
            sourceModule: String(cleanPayload.sourceModule || 'SYSTEM'),
            payloadJson: cleanPayload as any,
            status: 'PROCESSING',
            lockOwner,
            lockedUntil: lockExpiry,
          },
        });
      } catch (err) {
        if ((err as { code?: string })?.code === 'P2002') {
          const claimed = await this.prisma.automationEvent
            .updateMany({
              where: {
                eventKey: fullEventKey,
                OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
              },
              data: {
                lockOwner,
                lockedUntil: lockExpiry,
                status: 'PROCESSING',
              },
            })
            .catch(() => ({ count: 0 }));
          if (!claimed || claimed.count === 0) {
            eventLockAcquired = false;
          }
        }
      }
    }

    if (!eventLockAcquired) {
      return [{ eventKey: fullEventKey, deduplicated: true, lockActive: true }];
    }

    const results = [];
    try {
      const workflows = await this.prisma.automationWorkflow.findMany({
        where: { triggerType, isActive: true },
      });

      for (const wf of workflows) {
        const idempotencyKey = `${wf.id}:${eventKey}`;
        const existing = await this.prisma.automationExecution.findUnique({
          where: { idempotencyKey },
        });
        if (existing) {
          results.push({ workflowId: wf.id, execution: existing, deduplicated: true });
          continue;
        }

        const snapshot = this.buildDefinitionSnapshot(wf);
        const conditions = (wf.conditionsJson as unknown as WorkflowCondition[]) || [];
        const conditionLogic =
          (wf.escalationConfigJson as Record<string, unknown> | null)?.conditionLogic === 'OR'
            ? 'OR'
            : 'AND';
        const matched = this.evaluateConditions(conditions, safePayload, conditionLogic);

        if (!matched) {
          const { execution, deduplicated } = await this.createExecutionIdempotent(idempotencyKey, {
            workflowId: wf.id,
            idempotencyKey,
            workflowVersion: wf.version ?? 1,
            definitionSnapshotJson: snapshot as any,
            correlationId,
            executionDepth: executionDepth + 1,
            triggerPayloadJson: safePayload,
            status: AutomationExecutionStatus.SKIPPED,
            stepLogsJson: [{ step: 'conditions', matched: false }],
            completedAt: new Date(),
          });
          results.push({ workflowId: wf.id, execution, deduplicated });
          continue;
        }

        if (wf.isTestMode) {
          const { execution, deduplicated } = await this.createExecutionIdempotent(idempotencyKey, {
            workflowId: wf.id,
            idempotencyKey,
            workflowVersion: wf.version ?? 1,
            definitionSnapshotJson: snapshot as any,
            correlationId,
            executionDepth: executionDepth + 1,
            triggerPayloadJson: safePayload,
            status: AutomationExecutionStatus.COMPLETED,
            stepLogsJson: [
              {
                step: 'test_mode_simulation',
                matched: true,
                plannedActions: wf.actionsJson,
              },
            ] as any,
            completedAt: new Date(),
          });
          results.push({ workflowId: wf.id, execution, deduplicated });
          continue;
        }

        if (wf.requiresApproval) {
          const { execution, deduplicated } = await this.createExecutionIdempotent(idempotencyKey, {
            workflowId: wf.id,
            idempotencyKey,
            workflowVersion: wf.version ?? 1,
            definitionSnapshotJson: snapshot as any,
            correlationId,
            executionDepth: executionDepth + 1,
            triggerPayloadJson: safePayload,
            status: AutomationExecutionStatus.WAITING_APPROVAL,
            stepLogsJson: [{ step: 'approval_gate', status: 'WAITING_APPROVAL' }],
          });
          results.push({ workflowId: wf.id, execution, deduplicated });
          continue;
        }

        const execLockOwner = `exec-${randomUUID().slice(0, 8)}`;
        const execLockUntil = new Date(Date.now() + 90_000);
        const { execution, deduplicated } = await this.createExecutionIdempotent(idempotencyKey, {
          workflowId: wf.id,
          idempotencyKey,
          workflowVersion: wf.version ?? 1,
          definitionSnapshotJson: snapshot as any,
          correlationId,
          executionDepth: executionDepth + 1,
          triggerPayloadJson: safePayload,
          status: AutomationExecutionStatus.RUNNING,
          attemptCount: 1,
          lockOwner: execLockOwner,
          lockedUntil: execLockUntil,
          startedAt: new Date(),
        });
        if (deduplicated) {
          results.push({ workflowId: wf.id, execution, deduplicated: true });
          continue;
        }

        const completed = await this.runActionsWithRetry(wf.id, execution.id, wf.maxRetries);
        results.push({ workflowId: wf.id, execution: completed, deduplicated: false });
      }
    } finally {
      await this.prisma.automationEvent
        ?.updateMany?.({
          where: { eventKey: fullEventKey, lockOwner },
          data: {
            status: 'PROCESSED',
            processedAt: new Date(),
            lockedUntil: null,
            lockOwner: null,
          },
        })
        ?.catch(() => null);
    }

    return results;
  }

  async approveAndResume(
    executionId: string,
    approverId: string,
    approverRoles?: string[],
  ) {
    const exec = await this.prisma.automationExecution.findUnique({
      where: { id: executionId },
      include: { workflow: true },
    });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (exec.status !== AutomationExecutionStatus.WAITING_APPROVAL) {
      throw new BadRequestException('Execution is not awaiting approval');
    }

    if (
      exec.workflow.approvalRoleCode &&
      Array.isArray(approverRoles) &&
      !approverRoles.includes(exec.workflow.approvalRoleCode) &&
      !approverRoles.includes('SUPER_ADMIN')
    ) {
      throw new ForbiddenException(
        `Approval requires role ${exec.workflow.approvalRoleCode}`,
      );
    }

    const prevLogs = Array.isArray(exec.stepLogsJson) ? (exec.stepLogsJson as any[]) : [];
    const lockOwner = `exec-${randomUUID().slice(0, 8)}`;
    const lockedUntil = new Date(Date.now() + 90_000);
    const claimed = await this.prisma.automationExecution.updateMany({
      where: { id: exec.id, status: AutomationExecutionStatus.WAITING_APPROVAL },
      data: {
        approvedById: approverId,
        approvedAt: new Date(),
        status: AutomationExecutionStatus.RUNNING,
        lockOwner,
        lockedUntil,
        startedAt: new Date(),
        stepLogsJson: [
          ...prevLogs,
          { step: 'approval_granted', approverId, approvedAt: new Date().toISOString() },
        ] as any,
      },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('Execution is no longer awaiting approval');
    }

    await this.prisma.auditLog
      ?.create({
        data: {
          actorUserId: approverId,
          action: 'AUTOMATION_EXECUTION_APPROVED',
          entityType: 'AutomationExecution',
          entityId: exec.id,
        },
      })
      ?.catch(() => null);

    return this.runActionsWithRetry(exec.workflowId, exec.id, exec.workflow.maxRetries);
  }

  async rejectExecution(
    executionId: string,
    actorId: string,
    approverRoles?: string[],
    reason?: string,
  ) {
    const exec = await this.prisma.automationExecution.findUnique({
      where: { id: executionId },
      include: { workflow: true },
    });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (exec.status !== AutomationExecutionStatus.WAITING_APPROVAL) {
      throw new BadRequestException('Execution is not awaiting approval');
    }

    if (
      exec.workflow.approvalRoleCode &&
      Array.isArray(approverRoles) &&
      !approverRoles.includes(exec.workflow.approvalRoleCode) &&
      !approverRoles.includes('SUPER_ADMIN')
    ) {
      throw new ForbiddenException(
        `Rejection requires role ${exec.workflow.approvalRoleCode}`,
      );
    }

    const prevLogs = Array.isArray(exec.stepLogsJson) ? (exec.stepLogsJson as any[]) : [];
    const now = new Date();
    const updated = await this.prisma.automationExecution.updateMany({
      where: { id: exec.id, status: AutomationExecutionStatus.WAITING_APPROVAL },
      data: {
        status: AutomationExecutionStatus.REJECTED,
        rejectedById: actorId,
        rejectedAt: now,
        rejectionReason: reason?.trim() || 'Rejected by approver',
        completedAt: now,
        lockOwner: null,
        lockedUntil: null,
        stepLogsJson: [
          ...prevLogs,
          {
            step: 'approval_rejected',
            actorId,
            reason: reason?.trim() || 'Rejected by approver',
            rejectedAt: now.toISOString(),
          },
        ] as any,
      },
    });
    if (updated.count === 0) {
      throw new BadRequestException('Execution is no longer awaiting approval');
    }

    await this.prisma.auditLog
      ?.create({
        data: {
          actorUserId: actorId,
          action: 'AUTOMATION_EXECUTION_REJECTED',
          entityType: 'AutomationExecution',
          entityId: exec.id,
          afterJson: { reason: reason?.trim() || null } as any,
        },
      })
      ?.catch(() => null);

    return this.prisma.automationExecution.findUnique({ where: { id: exec.id } });
  }

  async pauseExecution(executionId: string, actorUserId: string) {
    const exec = await this.prisma.automationExecution.findUnique({ where: { id: executionId } });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (exec.status === AutomationExecutionStatus.WAITING_APPROVAL) {
      throw new BadRequestException(
        'Cannot pause an execution awaiting approval; approve or reject it instead',
      );
    }
    if (exec.status !== AutomationExecutionStatus.RUNNING) {
      throw new BadRequestException('Only RUNNING executions can be paused');
    }

    const prevLogs = Array.isArray(exec.stepLogsJson) ? (exec.stepLogsJson as any[]) : [];
    const completedMainSteps = prevLogs.filter(
      (l) => typeof l?.stepKey === 'string' && l.stepKey.startsWith('main:') && l.status === 'OK',
    ).length;

    const claimed = await this.prisma.automationExecution.updateMany({
      where: { id: executionId, status: AutomationExecutionStatus.RUNNING },
      data: {
        status: AutomationExecutionStatus.PENDING,
        lockOwner: null,
        lockedUntil: null,
        stepLogsJson: [
          ...prevLogs,
          {
            step: 'paused_by_user',
            actorUserId,
            resumeFromIndex: completedMainSteps,
            pausedAt: new Date().toISOString(),
          },
        ] as any,
      },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('Execution state changed before pause completed');
    }
    return this.prisma.automationExecution.findUnique({ where: { id: executionId } });
  }

  async resumeExecution(executionId: string, actorUserId: string) {
    const exec = await this.prisma.automationExecution.findUnique({
      where: { id: executionId },
      include: { workflow: true },
    });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (exec.status !== AutomationExecutionStatus.PENDING) {
      throw new BadRequestException('Only paused or delayed (PENDING) executions can be resumed');
    }
    if (exec.workflow.requiresApproval && !exec.approvedById) {
      throw new ForbiddenException('Execution requires human approval before resuming');
    }

    const prevLogs = Array.isArray(exec.stepLogsJson) ? (exec.stepLogsJson as any[]) : [];
    const lastResumeEntry = [...prevLogs]
      .reverse()
      .find((entry) => typeof entry?.resumeFromIndex === 'number');
    const resumeFromIndex = Number(lastResumeEntry?.resumeFromIndex ?? 0);

    const lockOwner = `exec-${randomUUID().slice(0, 8)}`;
    const lockedUntil = new Date(Date.now() + 90_000);
    const claimed = await this.prisma.automationExecution.updateMany({
      where: { id: executionId, status: AutomationExecutionStatus.PENDING },
      data: {
        status: AutomationExecutionStatus.RUNNING,
        lockOwner,
        lockedUntil,
        stepLogsJson: [
          ...prevLogs,
          { step: 'resumed_by_user', actorUserId, resumedAt: new Date().toISOString() },
        ] as any,
      },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('Execution is no longer paused');
    }

    return this.runActionsWithRetry(
      exec.workflowId,
      exec.id,
      exec.workflow.maxRetries,
      resumeFromIndex,
    );
  }

  async resumeDelayedExecution(executionId: string, resumeFromIndex = 0) {
    const exec = await this.prisma.automationExecution.findUnique({
      where: { id: executionId },
      include: { workflow: true },
    });
    if (
      !exec ||
      exec.status === AutomationExecutionStatus.CANCELLED ||
      exec.status === AutomationExecutionStatus.COMPLETED ||
      exec.status === AutomationExecutionStatus.DEAD_LETTER ||
      exec.status === AutomationExecutionStatus.REJECTED
    ) {
      return exec;
    }
    if (exec.workflow.requiresApproval && !exec.approvedById) {
      return exec;
    }

    const lockOwner = `delay-${randomUUID().slice(0, 8)}`;
    const lockedUntil = new Date(Date.now() + 90_000);
    const claimed = await this.prisma.automationExecution.updateMany({
      where: { id: executionId, status: AutomationExecutionStatus.PENDING },
      data: { status: AutomationExecutionStatus.RUNNING, lockOwner, lockedUntil },
    });
    if (claimed.count === 0) {
      return exec;
    }

    return this.runActionsWithRetry(
      exec.workflowId,
      exec.id,
      exec.workflow.maxRetries,
      resumeFromIndex,
    );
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

    const lockOwner = `replay-${randomUUID().slice(0, 8)}`;
    const lockedUntil = new Date(Date.now() + 90_000);
    const claimed = await this.prisma.automationExecution.updateMany({
      where: {
        id: exec.id,
        status: { in: [AutomationExecutionStatus.DEAD_LETTER, AutomationExecutionStatus.FAILED] },
      },
      data: {
        triggerPayloadJson: sanitizedPayload,
        status: AutomationExecutionStatus.RUNNING,
        attemptCount: 0,
        errorMessage: null,
        lockOwner,
        lockedUntil,
      },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('Execution was already claimed or replayed');
    }

    return this.runActionsWithRetry(exec.workflowId, exec.id, exec.workflow.maxRetries);
  }

  async cancelExecution(executionId: string, actorUserId: string) {
    const exec = await this.prisma.automationExecution.findUnique({ where: { id: executionId } });
    if (!exec) throw new NotFoundException('Automation execution not found');
    if (
      exec.status === AutomationExecutionStatus.COMPLETED ||
      exec.status === AutomationExecutionStatus.REJECTED ||
      exec.status === AutomationExecutionStatus.CANCELLED
    ) {
      throw new BadRequestException(`Cannot cancel execution in ${exec.status} state`);
    }

    const prevLogs = Array.isArray(exec.stepLogsJson) ? (exec.stepLogsJson as any[]) : [];
    const claimed = await this.prisma.automationExecution.updateMany({
      where: {
        id: executionId,
        status: {
          notIn: [
            AutomationExecutionStatus.COMPLETED,
            AutomationExecutionStatus.REJECTED,
            AutomationExecutionStatus.CANCELLED,
          ],
        },
      },
      data: {
        status: AutomationExecutionStatus.CANCELLED,
        completedAt: new Date(),
        lockOwner: null,
        lockedUntil: null,
        stepLogsJson: [
          ...prevLogs,
          { step: 'cancelled_by_user', actorUserId, cancelledAt: new Date().toISOString() },
        ] as any,
      },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('Execution reached terminal state before cancellation');
    }

    await this.prisma.backgroundJob
      ?.updateMany?.({
        where: {
          idempotencyKey: { startsWith: `delay:${executionId}:` },
          status: { in: ['QUEUED', 'PENDING'] },
        },
        data: { status: 'CANCELLED', completedAt: new Date() },
      })
      ?.catch(() => null);

    return this.prisma.automationExecution.findUnique({ where: { id: executionId } });
  }

  async testWorkflowDryRun(workflowId: string, samplePayload: Record<string, any>) {
    const wf = await this.prisma.automationWorkflow.findUnique({ where: { id: workflowId } });
    if (!wf) throw new NotFoundException('Workflow not found');

    const conditions = (wf.conditionsJson as unknown as WorkflowCondition[]) || [];
    const conditionLogic =
      (wf.escalationConfigJson as Record<string, unknown> | null)?.conditionLogic === 'OR'
        ? 'OR'
        : 'AND';
    const branches = (wf.branchesJson as unknown as WorkflowBranch[]) || [];
    const actions = (wf.actionsJson as unknown as WorkflowAction[]) || [];
    const conditionsMatched = this.evaluateConditions(
      conditions,
      samplePayload || {},
      conditionLogic,
    );
    const matchedBranches = branches
      .filter((b) =>
        this.evaluateConditions(b.conditions || [], samplePayload || {}, b.conditionLogic || 'AND'),
      )
      .map((b) => b.name);

    return {
      workflowId: wf.id,
      workflowName: wf.name,
      version: wf.version,
      triggerType: wf.triggerType,
      conditionLogic,
      conditionsMatched,
      matchedBranches,
      requiresApproval: wf.requiresApproval,
      simulatedPlan: conditionsMatched
        ? actions.map((a, i) => ({
            step: i + 1,
            actionType: a.type,
            willPauseForApproval: i === 0 && wf.requiresApproval,
            willPauseForDelay: a.type === 'DELAY',
          }))
        : [],
    };
  }

  private async scheduleDelayStep(
    action: WorkflowAction,
    executionId: string,
    stepIndex: number,
    stepKey: string,
  ) {
    const delayMs =
      Math.max(0, Number(action.delayMinutes || 0) || Number(action.dueInHours || 1) * 60) *
      60_000;
    const nextRunAt = new Date(Date.now() + delayMs);
    const payload = {
      executionId,
      resumeFromIndex: stepIndex,
      scheduledFor: nextRunAt.toISOString(),
      title: action.title || 'Delayed step',
    };
    const idempotencyKey = `delay:${executionId}:${stepKey}`;

    if (this.jobs) {
      await this.jobs.enqueue({
        queueName: 'automations-delayed',
        jobName: 'delayed-workflow-step',
        idempotencyKey,
        payload,
        delayMs,
      });
    } else {
      await this.prisma.backgroundJob.upsert({
        where: { idempotencyKey },
        update: {},
        create: {
          queueName: 'automations-delayed',
          jobName: 'delayed-workflow-step',
          idempotencyKey,
          payloadJson: payload,
          nextRunAt,
        },
      });
    }

    return {
      scheduledNextRunAt: nextRunAt.toISOString(),
      delayMs,
      durableQueue: true,
    };
  }

  getActionRegistry() {
    return Object.entries(WORKFLOW_ACTION_REGISTRY).map(([type, meta]) => ({
      type,
      ...meta,
    }));
  }

  private async runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Automation action ${label} timed out after ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async authorizeAndExecuteAction(
    wf: { id: string; escalationConfigJson?: unknown },
    execution: { id: string; approvedById?: string | null },
    action: WorkflowAction,
    payload: Record<string, any>,
  ) {
    const policy = WORKFLOW_ACTION_REGISTRY[action.type];
    if (!policy) {
      throw new BadRequestException(`Unsupported automation action: ${String(action.type)}`);
    }

    const cfg = (wf.escalationConfigJson as Record<string, unknown> | null) || {};
    if (Array.isArray(cfg.allowedActions) && !cfg.allowedActions.includes(action.type)) {
      throw new ForbiddenException(
        `Action ${action.type} is not in workflow allowlist`,
      );
    }

    const authCtx = payload._authContext as AutomationTriggerContext | undefined;
    if (authCtx?.trustedSystem !== true) {
      const rawPerms = authCtx?.actorPermissions ?? payload.actorPermissions;
      const perms = Array.isArray(rawPerms) ? rawPerms.map(String) : [];
      if (
        !perms.includes('*') &&
        !perms.includes('automations:manage') &&
        !perms.includes(policy.requiredPermission)
      ) {
        throw new ForbiddenException(
          `Unauthorized workflow action ${action.type}: requires ${policy.requiredPermission}`,
        );
      }
    }

    if (action.type === 'SEND_APPROVED_MESSAGE' && !execution.approvedById) {
      throw new ForbiddenException(
        'SEND_APPROVED_MESSAGE requires explicit human approval prior to execution',
      );
    }

    const result = await this.runWithTimeout(
      this.executeSingleAction(action, payload, execution.id),
      policy.timeoutMs,
      action.type,
    );

    const actorId = authCtx?.actorUserId || payload.actorUserId;
    if (this.prisma.auditLog?.create) {
      await this.prisma.auditLog
        .create({
          data: {
            actorUserId: actorId ? String(actorId) : null,
            action: 'AUTOMATION_ACTION_EXECUTED',
            entityType: 'AutomationExecution',
            entityId: execution.id,
            afterJson: {
              workflowId: wf.id,
              actionType: action.type,
              sensitive: policy.sensitive,
            } as any,
          },
        })
        .catch(() => null);
    }

    return result;
  }

  private async runActionsWithRetry(
    workflowId: string,
    executionId: string,
    maxRetries: number,
    startStepIndex = 0,
  ) {
    const wf = await this.prisma.automationWorkflow.findUniqueOrThrow({ where: { id: workflowId } });
    const exec = await this.prisma.automationExecution.findUniqueOrThrow({
      where: { id: executionId },
    });
    const payload = (exec.triggerPayloadJson as Record<string, any>) || {};
    const snapshot =
      exec.definitionSnapshotJson && typeof exec.definitionSnapshotJson === 'object'
        ? (exec.definitionSnapshotJson as Record<string, any>)
        : null;
    const actions =
      (snapshot?.actionsJson as WorkflowAction[] | undefined) ??
      ((wf.actionsJson as unknown as WorkflowAction[]) || []);
    const branches =
      (snapshot?.branchesJson as WorkflowBranch[] | undefined) ??
      ((wf.branchesJson as unknown as WorkflowBranch[]) || []);
    const escalationConfig =
      (snapshot?.escalationConfigJson as Record<string, unknown> | undefined) ??
      ((wf.escalationConfigJson as Record<string, unknown> | null) || {});
    const wfView = {
      id: wf.id,
      escalationConfigJson: escalationConfig,
    };

    const logs: Array<Record<string, unknown>> = Array.isArray(exec.stepLogsJson)
      ? [...(exec.stepLogsJson as Array<Record<string, unknown>>)]
      : [];
    const completedKeys = new Set(
      logs
        .filter((entry) => typeof entry?.stepKey === 'string' && entry.status === 'OK')
        .map((entry) => String(entry.stepKey)),
    );

    let attempt = exec.attemptCount || 0;
    const maxTotalAttempts = Math.max(1, Number(snapshot?.maxRetries ?? maxRetries ?? 1));
    while (attempt < maxTotalAttempts) {
      if (attempt > (exec.attemptCount || 0)) {
        const currentExec = await this.prisma.automationExecution.findUnique({
          where: { id: executionId },
          select: { status: true },
        });
        if (
          !currentExec ||
          currentExec.status === AutomationExecutionStatus.CANCELLED ||
          currentExec.status === AutomationExecutionStatus.REJECTED
        ) {
          return this.prisma.automationExecution.findUniqueOrThrow({ where: { id: executionId } });
        }
        const backoffMs =
          process.env.NODE_ENV === 'test' ? 10 : Math.min(2000, 150 * Math.pow(2, attempt - 1));
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }

      attempt++;
      try {
        if (payload.simulateFailure === true) {
          throw new Error('Simulated downstream action failure');
        }

        for (let i = Math.max(0, startStepIndex); i < actions.length; i++) {
          const action = actions[i];
          const stepKey = `main:${i}:${action.type}`;
          if (completedKeys.has(stepKey)) {
            continue;
          }

          if (action.type === 'DELAY') {
            const detail = await this.scheduleDelayStep(action, executionId, i + 1, stepKey);
            logs.push({
              stepKey,
              action: 'DELAY',
              status: 'WAITING_TIMER',
              resumeFromIndex: i + 1,
              at: new Date().toISOString(),
              detail,
            });
            return await this.prisma.automationExecution.update({
              where: { id: executionId },
              data: {
                attemptCount: attempt,
                stepLogsJson: logs as any,
                status: AutomationExecutionStatus.PENDING,
                lockOwner: null,
                lockedUntil: null,
              },
            });
          }

          const stepStartedAt = Date.now();
          const stepResult = await this.authorizeAndExecuteAction(wfView, exec, action, payload);
          logs.push({
            stepKey,
            action: action.type,
            status: 'OK',
            startedAt: new Date(stepStartedAt).toISOString(),
            durationMs: Date.now() - stepStartedAt,
            detail: stepResult,
          });
          completedKeys.add(stepKey);
          await this.prisma.automationExecution.update({
            where: { id: executionId },
            data: { stepLogsJson: logs as any },
          });
        }

        const parallelBranches =
          escalationConfig.parallelBranches === true &&
          !branches.some((b) => (b.actions || []).some((a) => a.type === 'DELAY'));

        if (parallelBranches && branches.length > 0) {
          await Promise.all(
            branches.map(async (branch, bIdx) => {
              const branchMatched = this.evaluateConditions(
                branch.conditions || [],
                payload,
                branch.conditionLogic || 'AND',
              );
              const evalKey = `branch_eval:${bIdx}:${branch.name}`;
              if (!completedKeys.has(evalKey)) {
                logs.push({
                  stepKey: evalKey,
                  step: 'branch_evaluation',
                  branch: branch.name,
                  status: 'OK',
                  matched: branchMatched,
                  at: new Date().toISOString(),
                });
                completedKeys.add(evalKey);
              }
              if (branchMatched) {
                for (let j = 0; j < (branch.actions || []).length; j++) {
                  const bAction = branch.actions[j];
                  const bStepKey = `branch:${bIdx}:${j}:${bAction.type}`;
                  if (completedKeys.has(bStepKey)) continue;
                  const stepStartedAt = Date.now();
                  const stepResult = await this.authorizeAndExecuteAction(
                    wfView,
                    exec,
                    bAction,
                    payload,
                  );
                  logs.push({
                    stepKey: bStepKey,
                    branch: branch.name,
                    action: bAction.type,
                    status: 'OK',
                    startedAt: new Date(stepStartedAt).toISOString(),
                    durationMs: Date.now() - stepStartedAt,
                    detail: stepResult,
                  });
                  completedKeys.add(bStepKey);
                }
              }
            }),
          );
          await this.prisma.automationExecution.update({
            where: { id: executionId },
            data: { stepLogsJson: logs as any },
          });
        } else {
          for (let bIdx = 0; bIdx < branches.length; bIdx++) {
            const branch = branches[bIdx];
            const branchMatched = this.evaluateConditions(
              branch.conditions || [],
              payload,
              branch.conditionLogic || 'AND',
            );
            const evalKey = `branch_eval:${bIdx}:${branch.name}`;
            if (!completedKeys.has(evalKey)) {
              logs.push({
                stepKey: evalKey,
                step: 'branch_evaluation',
                branch: branch.name,
                status: 'OK',
                matched: branchMatched,
                at: new Date().toISOString(),
              });
              completedKeys.add(evalKey);
            }

            if (branchMatched) {
              const branchActions = branch.actions || [];
              for (let j = 0; j < branchActions.length; j++) {
                const bAction = branchActions[j];
                const bStepKey = `branch:${bIdx}:${j}:${bAction.type}`;
                if (completedKeys.has(bStepKey)) {
                  continue;
                }
                if (bAction.type === 'DELAY') {
                  const detail = await this.scheduleDelayStep(
                    bAction,
                    executionId,
                    actions.length,
                    bStepKey,
                  );
                  logs.push({
                    stepKey: bStepKey,
                    branch: branch.name,
                    action: 'DELAY',
                    status: 'WAITING_TIMER',
                    at: new Date().toISOString(),
                    detail,
                  });
                  completedKeys.add(bStepKey);
                  return await this.prisma.automationExecution.update({
                    where: { id: executionId },
                    data: {
                      attemptCount: attempt,
                      stepLogsJson: logs as any,
                      status: AutomationExecutionStatus.PENDING,
                      lockOwner: null,
                      lockedUntil: null,
                    },
                  });
                }

                const stepStartedAt = Date.now();
                const stepResult = await this.authorizeAndExecuteAction(
                  wfView,
                  exec,
                  bAction,
                  payload,
                );
                logs.push({
                  stepKey: bStepKey,
                  branch: branch.name,
                  action: bAction.type,
                  status: 'OK',
                  startedAt: new Date(stepStartedAt).toISOString(),
                  durationMs: Date.now() - stepStartedAt,
                  detail: stepResult,
                });
                completedKeys.add(bStepKey);
                await this.prisma.automationExecution.update({
                  where: { id: executionId },
                  data: { stepLogsJson: logs as any },
                });
              }
            }
          }
        }

        if (this.prisma.automationExecution.updateMany) {
          const completedClaim = await this.prisma.automationExecution.updateMany({
            where: {
              id: executionId,
              status: AutomationExecutionStatus.RUNNING,
            },
            data: {
              attemptCount: attempt,
              stepLogsJson: logs as any,
              status: AutomationExecutionStatus.COMPLETED,
              completedAt: new Date(),
              errorMessage: null,
              lockOwner: null,
              lockedUntil: null,
            },
          });
          if (completedClaim?.count === 0) {
            return this.prisma.automationExecution.findUniqueOrThrow({ where: { id: executionId } });
          }
          return this.prisma.automationExecution.findUniqueOrThrow({ where: { id: executionId } });
        }

        return await this.prisma.automationExecution.update({
          where: { id: executionId },
          data: {
            attemptCount: attempt,
            stepLogsJson: logs as any,
            status: AutomationExecutionStatus.COMPLETED,
            completedAt: new Date(),
            errorMessage: null,
            lockOwner: null,
            lockedUntil: null,
          },
        });
      } catch (err) {
        const msg = (err as Error).message;
        logs.push({ attempt, status: 'ERROR', message: msg, at: new Date().toISOString() });
        if (attempt >= maxTotalAttempts) {
          const adminUser = this.prisma.user?.findFirst
            ? await this.prisma.user.findFirst({
                where: { isActive: true, deletedAt: null },
                orderBy: { createdAt: 'asc' },
              })
            : null;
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
              lockOwner: null,
              lockedUntil: null,
            },
          });
        }

        await this.prisma.automationExecution
          .update({
            where: { id: executionId },
            data: {
              attemptCount: attempt,
              stepLogsJson: logs as any,
              errorMessage: msg,
            },
          })
          .catch(() => null);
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
        return this.scheduleDelayStep(
          action,
          executionId || randomUUID(),
          0,
          'standalone:DELAY',
        );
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
        const execRecord = executionId
          ? await this.prisma.automationExecution.findUnique({
              where: { id: executionId },
              include: { workflow: { select: { requiresApproval: true } } },
            })
          : null;
        if (!execRecord?.approvedById) {
          return { status: 'BLOCKED_REQUIRES_HUMAN_APPROVAL' };
        }

        const recipientEmail = payload.email ? String(payload.email).trim().toLowerCase() : '';
        if (recipientEmail) {
          const emailHash = createHash('sha256').update(recipientEmail).digest('hex');
          const suppressed = this.prisma.suppressionEntry.findFirst
            ? await this.prisma.suppressionEntry.findFirst({
                where: { OR: [{ email: recipientEmail }, { emailHash }] },
              })
            : await this.prisma.suppressionEntry.findUnique({
                where: { email: recipientEmail },
              });
          if (suppressed) {
            return { status: 'BLOCKED_SUPPRESSED_RECIPIENT', reason: suppressed.reason };
          }
        }

        const smtpHost = process.env.SMTP_HOST?.trim();
        if (!smtpHost || !recipientEmail) {
          return {
            status: 'AWAITING_PROVIDER_CREDENTIALS',
            note: 'Configure SMTP_HOST and recipient email to deliver external messages natively.',
          };
        }

        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: Number(process.env.SMTP_PORT || 587),
          secure: process.env.SMTP_SECURE === 'true',
          auth:
            process.env.SMTP_USER && process.env.SMTP_PASS
              ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
              : undefined,
        });
        const info = await transporter.sendMail({
          from: process.env.SMTP_FROM_EMAIL || 'contact@innov-maroc.com',
          to: recipientEmail,
          subject: String(payload.subject || action.title || 'INNOV MAROC — Suivi dossier'),
          text: String(payload.messageBody || payload.bodyText || payload.summaryNotes || ''),
        });
        return {
          status: 'SENT',
          provider: 'SMTP',
          messageId: info.messageId,
          recipient: recipientEmail,
        };
      }

      case 'CREATE_APPOINTMENT_REQUEST': {
        const ref = this.prisma.nextDocumentReference
          ? await this.prisma.nextDocumentReference('RDV', () =>
              this.prisma.appointmentRequest.count(),
            )
          : `RDV-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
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
        const ref = this.prisma.nextDocumentReference
          ? await this.prisma.nextDocumentReference('DEV', () => this.prisma.quotation.count())
          : `DEV-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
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
        const email = payload.email ? String(payload.email).trim().toLowerCase() : null;

        if (email) {
          const emailHash = createHash('sha256').update(email).digest('hex');
          const suppressed = this.prisma.suppressionEntry.findFirst
            ? await this.prisma.suppressionEntry.findFirst({
                where: { OR: [{ email }, { emailHash }] },
              })
            : await this.prisma.suppressionEntry.findUnique({
                where: { email },
              });
          if (suppressed) {
            return {
              segmentId: null,
              memberAdded: false,
              consentEnforced: true,
              reason: `SUPPRESSED (${suppressed.reason})`,
            };
          }
        }

        let seg = await this.prisma.marketingSegment.findFirst({ where: { name: segName } });
        if (!seg) {
          seg = await this.prisma.marketingSegment.create({
            data: { name: segName, consentRequired: true, filterCriteriaJson: { memberContactIds: [] } },
          });
        }

        if (!email) {
          return { segmentId: seg.id, memberAdded: false, consentEnforced: true };
        }

        const contact = await this.prisma.contact.findFirst({
          where: { email: { equals: email, mode: 'insensitive' }, deletedAt: null },
        });
        if (contact && contact.unsubscribedAt) {
          return {
            segmentId: seg.id,
            contactId: contact.id,
            memberAdded: false,
            consentEnforced: true,
            reason: 'UNSUBSCRIBED',
          };
        }
        if (seg.consentRequired && contact && !contact.marketingConsent) {
          return {
            segmentId: seg.id,
            contactId: contact.id,
            memberAdded: false,
            consentEnforced: true,
            reason: 'MARKETING_CONSENT_REQUIRED',
          };
        }

        const criteria =
          seg.filterCriteriaJson && typeof seg.filterCriteriaJson === 'object'
            ? { ...(seg.filterCriteriaJson as Record<string, unknown>) }
            : {};
        const existingIds = Array.isArray(criteria.memberContactIds)
          ? criteria.memberContactIds.map(String)
          : [];
        const targetRef = contact ? contact.id : email;
        if (!existingIds.includes(targetRef)) {
          await this.prisma.marketingSegment.update({
            where: { id: seg.id },
            data: {
              filterCriteriaJson: {
                ...criteria,
                memberContactIds: [...existingIds, targetRef],
              } as any,
            },
          });
        }

        return {
          segmentId: seg.id,
          contactId: contact?.id || null,
          memberAdded: true,
          consentEnforced: true,
        };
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

  validateWorkflowDefinition(input: {
    name?: string;
    triggerType?: AutomationTriggerType;
    actions?: WorkflowAction[];
    branches?: WorkflowBranch[];
  }) {
    const errors: string[] = [];
    if (!input.name || !input.name.trim()) {
      errors.push('Le nom du workflow est obligatoire.');
    }
    const validTriggers = new Set<string>(Object.values(AutomationTriggerType));
    if (!input.triggerType || !validTriggers.has(String(input.triggerType))) {
      errors.push(`TriggerType invalide: ${String(input.triggerType || 'missing')}.`);
    }

    const actions = Array.isArray(input.actions) ? input.actions : [];
    const branches = Array.isArray(input.branches) ? input.branches : [];
    if (actions.length === 0 && branches.length === 0) {
      errors.push('Au moins une action ou une branche conditionnelle est requise.');
    }

    const allActions = [
      ...actions.map((a, idx) => ({ scope: `action[${idx}]`, action: a })),
      ...branches.flatMap((b, bIdx) =>
        (b.actions || []).map((a, aIdx) => ({
          scope: `branch[${bIdx}:${b.name || bIdx}].action[${aIdx}]`,
          action: a,
        })),
      ),
    ];

    for (const { scope, action } of allActions) {
      if (!action?.type || !VALID_WORKFLOW_ACTION_TYPES.has(action.type)) {
        errors.push(`${scope}: type d'action non supporte (${String(action?.type || 'empty')}).`);
        continue;
      }
      if (
        action.type === 'DELAY' &&
        !(Number(action.delayMinutes || 0) > 0 || Number(action.dueInHours || 0) > 0)
      ) {
        errors.push(`${scope}: DELAY requiert delayMinutes > 0 ou dueInHours > 0.`);
      }
      if (action.type === 'CHANGE_PIPELINE_STAGE' && !action.stageCode?.trim()) {
        errors.push(`${scope}: CHANGE_PIPELINE_STAGE requiert stageCode.`);
      }
    }

    return { valid: errors.length === 0, errors };
  }

  private async recordWorkflowVersion(wf: any, actorUserId?: string) {
    if (!this.prisma.automationWorkflowVersion?.create) return;
    await this.prisma.automationWorkflowVersion
      .create({
        data: {
          workflowId: wf.id,
          version: wf.version ?? 1,
          definitionJson: this.buildDefinitionSnapshot(wf) as any,
          createdById: actorUserId || null,
        },
      })
      .catch(() => null);
  }

  async listWorkflowVersions(workflowId: string) {
    const wf = await this.prisma.automationWorkflow.findUnique({ where: { id: workflowId } });
    if (!wf) throw new NotFoundException('Workflow not found');
    return this.prisma.automationWorkflowVersion.findMany({
      where: { workflowId },
      orderBy: { version: 'desc' },
    });
  }

  async createWorkflow(
    input: {
      name: string;
      description?: string;
      triggerType: AutomationTriggerType;
      conditions?: WorkflowCondition[];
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
    const validation = this.validateWorkflowDefinition(input);
    if (!validation.valid) {
      throw new BadRequestException(validation.errors.join(' '));
    }

    const created = await this.prisma.automationWorkflow.create({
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
    await this.recordWorkflowVersion(created, creatorId);
    return created;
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
      approvalRoleCode: string | null;
      isTestMode: boolean;
      maxRetries: number;
      isActive: boolean;
    }>,
    actorUserId?: string,
  ) {
    const existing = await this.prisma.automationWorkflow.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Workflow not found');

    if (
      input.name !== undefined ||
      input.triggerType !== undefined ||
      input.actions !== undefined ||
      input.branches !== undefined
    ) {
      const validation = this.validateWorkflowDefinition({
        name: input.name ?? existing.name,
        triggerType: input.triggerType ?? existing.triggerType,
        actions: input.actions ?? ((existing.actionsJson as unknown as WorkflowAction[]) || []),
        branches: input.branches ?? ((existing.branchesJson as unknown as WorkflowBranch[]) || []),
      });
      if (!validation.valid) {
        throw new BadRequestException(validation.errors.join(' '));
      }
    }

    const updated = await this.prisma.automationWorkflow.update({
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
        ...(input.approvalRoleCode !== undefined
          ? { approvalRoleCode: input.approvalRoleCode || null }
          : {}),
        ...(input.isTestMode !== undefined ? { isTestMode: Boolean(input.isTestMode) } : {}),
        ...(input.maxRetries !== undefined ? { maxRetries: Number(input.maxRetries) } : {}),
        ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
        version: { increment: 1 },
      },
    });
    await this.recordWorkflowVersion(updated, actorUserId);
    return updated;
  }

  async toggleWorkflow(id: string, isActive: boolean) {
    const existing = await this.prisma.automationWorkflow.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Workflow not found');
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
  async getMetrics() {
    const [workflowCounts, execCounts, pendingEvents] = await Promise.all([
      this.prisma.automationWorkflow.groupBy({
        by: ['isActive', 'isTestMode'],
        _count: { _all: true },
      }),
      this.prisma.automationExecution.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.automationEvent.count({ where: { status: { not: 'PROCESSED' } } }),
    ]);

    const executionsByStatus = execCounts.reduce<Record<string, number>>((acc, row) => {
      acc[row.status] = row._count._all;
      return acc;
    }, {});

    const totalExecutions = Object.values(executionsByStatus).reduce((sum, n) => sum + n, 0);
    const failedOrDlq =
      (executionsByStatus.DEAD_LETTER || 0) + (executionsByStatus.FAILED || 0);

    return {
      workflows: {
        total: workflowCounts.reduce((sum, row) => sum + row._count._all, 0),
        active: workflowCounts
          .filter((r) => r.isActive && !r.isTestMode)
          .reduce((sum, row) => sum + row._count._all, 0),
        testMode: workflowCounts
          .filter((r) => r.isTestMode)
          .reduce((sum, row) => sum + row._count._all, 0),
      },
      executionsByStatus,
      totalExecutions,
      deadLetterCount: executionsByStatus.DEAD_LETTER || 0,
      failureRatePercent:
        totalExecutions > 0 ? Math.round((failedOrDlq / totalExecutions) * 1000) / 10 : 0,
      backlogEvents: pendingEvents,
    };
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

  @Get('metrics')
  @RequirePermissions('automations:read')
  metrics() {
    return this.automationsService.getMetrics();
  }

  @Get('action-registry')
  @RequirePermissions('automations:read')
  actionRegistry() {
    return this.automationsService.getActionRegistry();
  }

  @Post('workflows/validate')
  @RequirePermissions('automations:read')
  validateWorkflow(@Body() body: Record<string, any>) {
    return this.automationsService.validateWorkflowDefinition(body || {});
  }

  @Post('workflows')
  @RequirePermissions('automations:manage')
  @ApiOperation({
    summary: 'Create 6-stage TRIGGER -> CONDITIONS -> ACTIONS -> APPROVAL -> EXECUTION -> MONITORING workflow',
  })
  createWorkflow(
    @Body() body: CreateWorkflowDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.automationsService.createWorkflow(body as any, user.id);
  }

  @Patch('workflows/:id')
  @RequirePermissions('automations:manage')
  updateWorkflow(
    @Param('id') id: string,
    @Body() body: UpdateWorkflowDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.automationsService.updateWorkflow(id, body as any, user.id);
  }

  @Get('workflows/:id/versions')
  @RequirePermissions('automations:read')
  listWorkflowVersions(@Param('id') id: string) {
    return this.automationsService.listWorkflowVersions(id);
  }

  @Patch('workflows/:id/toggle')
  @RequirePermissions('automations:manage')
  toggle(@Param('id') id: string, @Body() body: ToggleWorkflowDto) {
    return this.automationsService.toggleWorkflow(id, body.isActive);
  }

  @Post('workflows/:id/test')
  @RequirePermissions('automations:manage')
  testWorkflow(@Param('id') id: string, @Body() body: Record<string, any>) {
    return this.automationsService.testWorkflowDryRun(id, body || {});
  }

  @Post('trigger')
  @RequirePermissions('automations:manage')
  triggerManual(@Body() body: TriggerAutomationDto, @CurrentUser() user: AuthenticatedUser) {
    return this.automationsService.triggerEvent(body.triggerType, body.eventKey, body.payload, {
      trustedSystem: false,
      actorUserId: user.id,
      actorPermissions: user.permissions || [],
    });
  }

  @Get('executions')
  @RequirePermissions('automations:read')
  listExecutions(@Query('workflowId') workflowId?: string) {
    return this.automationsService.listExecutions(workflowId);
  }

  @Post('executions/:id/approve')
  @RequirePermissions('automations:manage')
  approveExecution(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.automationsService.approveAndResume(id, user.id, user.roles || []);
  }

  @Post('executions/:id/reject')
  @RequirePermissions('automations:manage')
  rejectExecution(
    @Param('id') id: string,
    @Body() body: RejectExecutionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.automationsService.rejectExecution(id, user.id, user.roles || [], body?.reason);
  }

  @Post('executions/:id/pause')
  @RequirePermissions('automations:manage')
  pauseExecution(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.automationsService.pauseExecution(id, user.id);
  }

  @Post('executions/:id/resume')
  @RequirePermissions('automations:manage')
  resumeExecution(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.automationsService.resumeExecution(id, user.id);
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
