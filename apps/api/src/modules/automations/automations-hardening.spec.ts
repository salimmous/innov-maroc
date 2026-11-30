import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AutomationExecutionStatus } from '@prisma/client';
import { AutomationsService } from './automations.module';

describe('AutomationsService State Machine, Prototype Safety & Stale Recovery', () => {
  it('blocks prototype pollution and does not coerce null/empty strings to numeric 0', () => {
    const service = new AutomationsService({} as any, {} as any);

    const malicious = JSON.parse('{"__proto__":{"isAdmin":true}}');
    expect(
      service.evaluateConditions(
        [{ field: '__proto__.isAdmin', operator: 'equals', value: true }],
        malicious,
      ),
    ).toBe(false);
    expect(
      service.evaluateConditions(
        [{ field: 'constructor.prototype', operator: 'exists' }],
        { name: 'ok' },
      ),
    ).toBe(false);

    expect(
      service.evaluateConditions(
        [{ field: 'amountMad', operator: 'lt', value: 100 }],
        { amountMad: null },
      ),
    ).toBe(false);
    expect(
      service.evaluateConditions(
        [{ field: 'amountMad', operator: 'equals', value: 0 }],
        { amountMad: '' },
      ),
    ).toBe(false);
  });

  it('blocks pausing WAITING_APPROVAL execution and blocks unapproved resume when approval is required', async () => {
    const execWaiting = {
      id: 'exec-1',
      status: AutomationExecutionStatus.WAITING_APPROVAL,
      approvedById: null,
      workflow: { requiresApproval: true },
    };
    const prismaMock: any = {
      automationExecution: {
        findUnique: jest.fn(async () => execWaiting),
      },
    };
    const service = new AutomationsService(prismaMock, {} as any);

    await expect(service.pauseExecution('exec-1', 'user-1')).rejects.toThrow(BadRequestException);

    prismaMock.automationExecution.findUnique.mockResolvedValueOnce({
      id: 'exec-2',
      status: AutomationExecutionStatus.PENDING,
      approvedById: null,
      workflow: { requiresApproval: true },
    });
    await expect(service.resumeExecution('exec-2', 'user-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('enforces approval role check and locks REJECTED executions against replay/resume', async () => {
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce({
        id: 'exec-3',
        status: AutomationExecutionStatus.WAITING_APPROVAL,
        workflowId: 'wf-1',
        workflow: { approvalRoleCode: 'COMPANY_OWNER' },
      })
      .mockResolvedValueOnce({
        id: 'exec-3',
        status: AutomationExecutionStatus.WAITING_APPROVAL,
        workflowId: 'wf-1',
        workflow: { approvalRoleCode: 'COMPANY_OWNER' },
      })
      .mockResolvedValueOnce({
        id: 'exec-3',
        status: AutomationExecutionStatus.REJECTED,
        workflowId: 'wf-1',
      });
    const prismaMock: any = {
      automationExecution: {
        findUnique,
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      auditLog: {
        create: jest.fn(async () => ({})),
      },
    };
    const service = new AutomationsService(prismaMock, {} as any);

    await expect(
      service.rejectExecution('exec-3', 'user-emp', ['EMPLOYEE'], 'No'),
    ).rejects.toThrow(ForbiddenException);

    const rejected = await service.rejectExecution(
      'exec-3',
      'user-owner',
      ['COMPANY_OWNER'],
      'Budget non valide',
    );
    expect(rejected?.status).toBe(AutomationExecutionStatus.REJECTED);
    expect(prismaMock.automationExecution.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: AutomationExecutionStatus.REJECTED }),
      }),
    );
    expect(prismaMock.auditLog.create).toHaveBeenCalled();
  });

  it('cancels execution and removes linked queued/retry background jobs', async () => {
    const prismaMock: any = {
      automationExecution: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({
            id: 'exec-4',
            status: AutomationExecutionStatus.PENDING,
            workflow: { name: 'Test WF' },
          })
          .mockResolvedValueOnce({
            id: 'exec-4',
            status: AutomationExecutionStatus.CANCELLED,
          }),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      backgroundJob: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const service = new AutomationsService(prismaMock, {} as any);
    const res = await service.cancelExecution('exec-4', 'owner-1');
    expect(res?.status).toBe(AutomationExecutionStatus.CANCELLED);
    expect(prismaMock.backgroundJob.updateMany).toHaveBeenCalled();
  });

  it('claims lease via updateMany and marks stale RUNNING executions for recovery', async () => {
    const prismaMock: any = {
      automationExecution: {
        findMany: jest.fn(async () => [
          {
            id: 'stale-1',
            workflowId: 'wf-1',
            triggerEvent: 'NEW_LEAD',
            payloadJson: {},
            status: AutomationExecutionStatus.RUNNING,
            stepLogsJson: [],
            attemptCount: 1,
          },
        ]),
        findUniqueOrThrow: jest.fn(async () => ({
          id: 'stale-1',
          workflowId: 'wf-1',
          triggerEvent: 'NEW_LEAD',
          payloadJson: {},
          status: AutomationExecutionStatus.RUNNING,
          stepLogsJson: [],
          attemptCount: 1,
          workflow: { name: 'Stale WF', retryDelaySeconds: 60 },
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
        update: jest.fn(async ({ data }: any) => ({ id: 'stale-1', ...data })),
      },
      automationWorkflow: {
        findUniqueOrThrow: jest.fn(async () => ({
          id: 'wf-1',
          name: 'Stale WF',
          retryDelaySeconds: 60,
          isActive: true,
        })),
      },
    };
    const service = new AutomationsService(prismaMock, {} as any);
    await service.recoverStaleExecutions();
    expect(prismaMock.automationExecution.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lockOwner: expect.stringMatching(/^recovery-/),
        }),
      }),
    );
  });
});
