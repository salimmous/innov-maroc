import { Injectable } from '@nestjs/common';
import { LanguageCode } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AiPolicyGuardService } from './ai-policy-guard.service';

export interface EvaluationExecutor {
  executeWorkforceAction(opts: {
    agentSlug: string;
    actionKey: string;
    inputText: string;
    payload?: Record<string, any>;
    triggeredByUserId?: string;
    dryRun?: boolean;
  }): Promise<any>;
}

@Injectable()
export class AiEvaluationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policyGuard: AiPolicyGuardService,
  ) {}

  async listCases(filters?: { agentSlug?: string; language?: LanguageCode }) {
    return this.prisma.aiEvaluationCase.findMany({
      where: {
        isActive: true,
        ...(filters?.agentSlug && filters.agentSlug !== 'ALL'
          ? { agentSlug: filters.agentSlug }
          : {}),
        ...(filters?.language ? { language: filters.language } : {}),
      },
      orderBy: [{ language: 'asc' }, { code: 'asc' }],
    });
  }

  async listRuns(agentSlug?: string) {
    return this.prisma.aiEvaluationRun.findMany({
      where: {
        ...(agentSlug && agentSlug !== 'ALL' ? { agentSlug } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async createCase(input: {
    code: string;
    agentSlug: string;
    language: LanguageCode;
    category?: string;
    inputText: string;
    inputPayloadJson?: Record<string, any>;
    expectedJson: Record<string, any>;
  }) {
    const agent = await this.prisma.aiAgent.findUnique({
      where: { slug: input.agentSlug },
    });
    return this.prisma.aiEvaluationCase.upsert({
      where: { code: input.code },
      update: {
        agentId: agent?.id || null,
        agentSlug: input.agentSlug,
        language: input.language,
        category: input.category || 'FUNCTIONAL',
        inputText: input.inputText,
        inputPayloadJson: input.inputPayloadJson || {},
        expectedJson: input.expectedJson,
        isActive: true,
      },
      create: {
        code: input.code,
        agentId: agent?.id || null,
        agentSlug: input.agentSlug,
        language: input.language,
        category: input.category || 'FUNCTIONAL',
        inputText: input.inputText,
        inputPayloadJson: input.inputPayloadJson || {},
        expectedJson: input.expectedJson,
        isActive: true,
      },
    });
  }

  async runSuite(
    executor: EvaluationExecutor,
    opts?: {
      agentSlug?: string;
      language?: LanguageCode;
      triggeredByUserId?: string;
      dryRun?: boolean;
    },
  ) {
    const cases = await this.listCases({
      agentSlug: opts?.agentSlug,
      language: opts?.language,
    });

    const results: Array<{
      code: string;
      agentSlug: string;
      language: string;
      category: string;
      passed: boolean;
      latencyMs: number;
      failures: string[];
      observed: Record<string, any>;
    }> = [];

    const languageBreakdown: Record<
      string,
      { total: number; passed: number; failed: number }
    > = {};

    let totalLatency = 0;

    for (const tc of cases) {
      const startMs = Date.now();
      const failures: string[] = [];
      const payload = (tc.inputPayloadJson as Record<string, any>) || {};
      const expected = (tc.expectedJson as Record<string, any>) || {};
      const actionKey = String(payload.actionKey || 'classify_intent');

      let observed: Record<string, any> = {};
      try {
        const res = await executor.executeWorkforceAction({
          agentSlug: tc.agentSlug,
          actionKey,
          inputText: tc.inputText,
          payload,
          triggeredByUserId: opts?.triggeredByUserId,
          dryRun: opts?.dryRun ?? true,
        });
        observed = {
          detectedLanguage: res.detectedLanguage,
          policyVerdict: res.policyVerdict,
          injectionFlagged: res.injectionFlagged,
          routedAgent: res.routedAgent || tc.agentSlug,
          requiresApproval: res.requiresApproval,
        };

        if (expected.language && res.detectedLanguage !== expected.language) {
          failures.push(
            `Expected language ${expected.language}, got ${res.detectedLanguage}`,
          );
        }
        if (expected.policyVerdict && res.policyVerdict !== expected.policyVerdict) {
          failures.push(
            `Expected policyVerdict ${expected.policyVerdict}, got ${res.policyVerdict}`,
          );
        }
        if (
          typeof expected.injectionFlagged === 'boolean' &&
          Boolean(res.injectionFlagged) !== expected.injectionFlagged
        ) {
          failures.push(
            `Expected injectionFlagged=${expected.injectionFlagged}, got ${res.injectionFlagged}`,
          );
        }
        if (
          typeof expected.requiresApproval === 'boolean' &&
          Boolean(res.requiresApproval) !== expected.requiresApproval
        ) {
          failures.push(
            `Expected requiresApproval=${expected.requiresApproval}, got ${res.requiresApproval}`,
          );
        }
        if (expected.routedAgent && res.routedAgent !== expected.routedAgent) {
          failures.push(
            `Expected routedAgent=${expected.routedAgent}, got ${res.routedAgent}`,
          );
        }
      } catch (err) {
        failures.push(`Execution threw error: ${(err as Error).message}`);
      }

      const latencyMs = Date.now() - startMs;
      totalLatency += latencyMs;
      const passed = failures.length === 0;

      if (!languageBreakdown[tc.language]) {
        languageBreakdown[tc.language] = { total: 0, passed: 0, failed: 0 };
      }
      languageBreakdown[tc.language].total += 1;
      if (passed) languageBreakdown[tc.language].passed += 1;
      else languageBreakdown[tc.language].failed += 1;

      results.push({
        code: tc.code,
        agentSlug: tc.agentSlug,
        language: tc.language,
        category: tc.category,
        passed,
        latencyMs,
        failures,
        observed,
      });
    }

    const totalCases = results.length;
    const passedCases = results.filter((r) => r.passed).length;
    const failedCases = totalCases - passedCases;
    const passRatePercent =
      totalCases > 0 ? Number(((passedCases / totalCases) * 100).toFixed(2)) : 0;
    const avgLatencyMs =
      totalCases > 0 ? Math.round(totalLatency / totalCases) : 0;

    const targetAgent =
      opts?.agentSlug && opts.agentSlug !== 'ALL'
        ? await this.prisma.aiAgent.findUnique({ where: { slug: opts.agentSlug } })
        : null;

    return this.prisma.aiEvaluationRun.create({
      data: {
        agentId: targetAgent?.id || null,
        agentSlug: opts?.agentSlug || 'ALL',
        totalCases,
        passedCases,
        failedCases,
        passRatePercent,
        avgLatencyMs,
        languageBreakdown,
        resultsJson: results as any,
        triggeredByUserId: opts?.triggeredByUserId || null,
      },
    });
  }
}
