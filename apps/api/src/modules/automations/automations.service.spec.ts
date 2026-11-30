import { AutomationsService } from './automations.module';

describe('AutomationsService Condition Engine', () => {
  let service: AutomationsService;

  beforeEach(() => {
    service = new AutomationsService({} as any, {} as any);
  });

  it('evaluates exists, equals, contains, and numeric comparisons accurately', () => {
    const payload = {
      email: 'direction@client.ma',
      isDuplicate: false,
      category: 'Informatique & Digital',
      balanceDueMad: 24000,
    };

    expect(
      service.evaluateConditions(
        [
          { field: 'email', operator: 'exists' },
          { field: 'isDuplicate', operator: 'equals', value: false },
          { field: 'category', operator: 'contains', value: 'informatique' },
          { field: 'balanceDueMad', operator: 'gt', value: 10000 },
        ],
        payload,
      ),
    ).toBe(true);

    expect(
      service.evaluateConditions(
        [{ field: 'isDuplicate', operator: 'equals', value: true }],
        payload,
      ),
    ).toBe(false);
  });

  it('supports OR logic, IN, NOT_CONTAINS, and nested dot paths', () => {
    const payload = {
      source: 'WHATSAPP',
      meta: { city: 'Casablanca', score: 85 },
    };

    expect(
      service.evaluateConditions(
        [
          { field: 'source', operator: 'equals', value: 'EMAIL' },
          { field: 'meta.city', operator: 'in', value: ['Casablanca', 'Rabat'] },
        ],
        payload,
        'OR',
      ),
    ).toBe(true);

    expect(
      service.evaluateConditions(
        [{ field: 'meta.city', operator: 'not_contains', value: 'marrakech' }],
        payload,
      ),
    ).toBe(true);
  });

  it('pauses workflow execution on DELAY and resumes idempotently without re-running completed steps', async () => {
    const executionState: any = {
      id: 'exec-delay-1',
      workflowId: 'wf-1',
      status: 'RUNNING',
      attemptCount: 0,
      triggerPayloadJson: {
        leadId: 'lead-1',
        ownerId: 'user-1',
        companyName: 'TestCorp',
        participantCount: 6,
        _authContext: { trustedSystem: true },
      },
      stepLogsJson: [],
    };
    const workflow = {
      id: 'wf-1',
      name: 'Delayed Lead Sequence',
      triggerType: 'NEW_WEBSITE_LEAD',
      conditionsJson: [],
      branchesJson: [],
      actionsJson: [
        { type: 'CALCULATE_PRIORITY' },
        { type: 'DELAY', delayMinutes: 15, title: 'Pause 15 min' },
        { type: 'NOTIFY_OWNER', title: 'Rappel apres pause' },
      ],
      maxRetries: 2,
      approvalRoleCode: null,
    };

    let priorityUpdates = 0;
    let notificationCreates = 0;
    const enqueuedJobs: any[] = [];

    const prismaMock: any = {
      automationWorkflow: { findUniqueOrThrow: jest.fn().mockResolvedValue(workflow) },
      automationExecution: {
        findUnique: jest.fn().mockImplementation(async () => ({ ...executionState, workflow })),
        findUniqueOrThrow: jest.fn().mockImplementation(async () => ({ ...executionState, workflow })),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(executionState, data);
          return { ...executionState };
        }),
        updateMany: jest.fn().mockImplementation(async ({ where, data }: any) => {
          if (executionState.status !== where.status) return { count: 0 };
          Object.assign(executionState, data);
          return { count: 1 };
        }),
      },
      lead: {
        update: jest.fn().mockImplementation(async () => {
          priorityUpdates++;
          return {};
        }),
      },
      notification: {
        create: jest.fn().mockImplementation(async () => {
          notificationCreates++;
          return { id: 'notif-1' };
        }),
      },
    };
    const jobsMock: any = {
      registerHandler: jest.fn(),
      enqueue: jest.fn().mockImplementation(async (job) => {
        enqueuedJobs.push(job);
        return job;
      }),
    };

    const delayService = new AutomationsService(prismaMock, {} as any, jobsMock);
    const paused = await (delayService as any).runActionsWithRetry('wf-1', 'exec-delay-1', 2, 0);

    expect(paused.status).toBe('PENDING');
    expect(priorityUpdates).toBe(1);
    expect(notificationCreates).toBe(0);
    expect(enqueuedJobs).toHaveLength(1);
    expect(enqueuedJobs[0].payload.resumeFromIndex).toBe(2);

    const completed = await delayService.resumeDelayedExecution('exec-delay-1', 2);
    expect(completed?.status).toBe('COMPLETED');
    expect(priorityUpdates).toBe(1);
    expect(notificationCreates).toBe(1);
  });

  it('enforces approvalRoleCode on approveAndResume and rejects invalid workflow definitions', async () => {
    const prismaMock: any = {
      automationExecution: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'exec-1',
          workflowId: 'wf-1',
          status: 'WAITING_APPROVAL',
          workflow: { approvalRoleCode: 'FINANCE_ADMIN', maxRetries: 2 },
        }),
      },
    };
    const svc = new AutomationsService(prismaMock, {} as any);
    await expect(svc.approveAndResume('exec-1', 'user-1', ['COMMERCIAL'])).rejects.toThrow(
      'Approval requires role FINANCE_ADMIN',
    );

    const badValidation = svc.validateWorkflowDefinition({
      name: '',
      triggerType: 'NEW_WEBSITE_LEAD' as any,
      actions: [{ type: 'DELAY', delayMinutes: 0 }],
    });
    expect(badValidation.valid).toBe(false);
    expect(badValidation.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('retries failed step idempotently without repeating already completed steps and recovers DELAY across restart', async () => {
    const executionState: any = {
      id: 'exec-retry-restart-1',
      workflowId: 'wf-retry-1',
      status: 'RUNNING',
      attemptCount: 0,
      triggerPayloadJson: {
        leadId: 'lead-1',
        ownerId: 'user-1',
        participantCount: 10,
        companyName: 'ACME',
        _authContext: { trustedSystem: true },
      },
      stepLogsJson: [],
    };
    const workflow = {
      id: 'wf-retry-1',
      name: 'Retry & Restart Sequence',
      triggerType: 'NEW_WEBSITE_LEAD',
      conditionsJson: [],
      branchesJson: [],
      actionsJson: [
        { type: 'CALCULATE_PRIORITY' },
        { type: 'NOTIFY_OWNER', title: 'Step 2 flaky' },
        { type: 'DELAY', delayMinutes: 5, title: 'Wait 5m' },
        { type: 'NOTIFY_MANAGER', title: 'Final step' },
      ],
      escalationConfigJson: {},
      maxRetries: 3,
      approvalRoleCode: null,
    };

    let priorityRuns = 0;
    let ownerNotifAttempts = 0;
    let managerNotifs = 0;
    const prismaMock: any = {
      automationWorkflow: { findUniqueOrThrow: jest.fn().mockResolvedValue(workflow) },
      automationExecution: {
        findUnique: jest.fn().mockImplementation(async () => ({ ...executionState, workflow })),
        findUniqueOrThrow: jest.fn().mockImplementation(async () => ({ ...executionState, workflow })),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(executionState, data);
          return { ...executionState };
        }),
        updateMany: jest.fn().mockImplementation(async ({ where, data }: any) => {
          if (executionState.status !== where.status) return { count: 0 };
          Object.assign(executionState, data);
          return { count: 1 };
        }),
      },
      lead: {
        update: jest.fn().mockImplementation(async () => {
          priorityRuns++;
          return {};
        }),
      },
      notification: {
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          if (data.type === 'AUTOMATION_ALERT') {
            ownerNotifAttempts++;
            if (ownerNotifAttempts === 1) {
              throw new Error('Transient DB notification blip');
            }
          } else {
            managerNotifs++;
          }
          return { id: `notif-${ownerNotifAttempts}-${managerNotifs}` };
        }),
      },
    };
    const jobsMock: any = { registerHandler: jest.fn(), enqueue: jest.fn().mockResolvedValue({}) };

    const worker1 = new AutomationsService(prismaMock, {} as any, jobsMock);
    const pausedAtDelay = await (worker1 as any).runActionsWithRetry('wf-retry-1', 'exec-retry-restart-1', 3, 0);

    expect(pausedAtDelay.status).toBe('PENDING');
    expect(priorityRuns).toBe(1);
    expect(ownerNotifAttempts).toBe(2);
    expect(managerNotifs).toBe(0);

    // Simulate brand-new AutomationsService instance after API/worker restart resuming DELAY
    const workerAfterRestart = new AutomationsService(prismaMock, {} as any, jobsMock);
    const finished = await workerAfterRestart.resumeDelayedExecution('exec-retry-restart-1', 3);
    expect(finished?.status).toBe('COMPLETED');
    expect(priorityRuns).toBe(1);
    expect(ownerNotifAttempts).toBe(2);
    expect(managerNotifs).toBe(1);
  });

  it('rejects unauthorized workflow actions and disallowed workflow allowlist actions', async () => {
    const executionState: any = {
      id: 'exec-unauth-1',
      workflowId: 'wf-sec-1',
      status: 'RUNNING',
      attemptCount: 0,
      triggerPayloadJson: {
        actorPermissions: ['crm:read'],
      },
      stepLogsJson: [],
    };
    const workflow = {
      id: 'wf-sec-1',
      name: 'Restricted Finance Workflow',
      conditionsJson: [],
      branchesJson: [],
      actionsJson: [{ type: 'CREATE_QUOTATION_DRAFT' }],
      escalationConfigJson: {},
      maxRetries: 1,
    };

    const prismaMock: any = {
      automationWorkflow: { findUniqueOrThrow: jest.fn().mockResolvedValue(workflow) },
      automationExecution: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(executionState),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(executionState, data);
          return { ...executionState };
        }),
      },
      user: { findFirst: jest.fn().mockResolvedValue(null) },
    };

    const svc = new AutomationsService(prismaMock, {} as any);
    const res = await (svc as any).runActionsWithRetry('wf-sec-1', 'exec-unauth-1', 1, 0);
    expect(res.status).toBe('DEAD_LETTER');
    expect(res.errorMessage).toContain('Unauthorized workflow action CREATE_QUOTATION_DRAFT');
  });
});
