import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { PrismaService } from '../../common/prisma/prisma.service';

export type ModelTaskTier =
  | 'FAST_CLASSIFICATION'
  | 'BALANCED_EXECUTION'
  | 'DEEP_REASONING';

export interface ModelRouteTarget {
  provider: 'GEMINI' | 'OPENAI';
  model: string;
  inputCostPer1kUsd: number;
  outputCostPer1kUsd: number;
}

export interface ModelGatewayRequest {
  taskTier: ModelTaskTier;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  agentDailyCapUsd?: number;
  agentId?: string;
}

export interface ModelGatewayResponse {
  text: string | null;
  providerUsed: 'GEMINI' | 'OPENAI' | 'DETERMINISTIC_POLICY_FALLBACK';
  modelUsed: string;
  routingTier: ModelTaskTier;
  fallbackUsed: boolean;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  providerAttempts: Array<{ provider: string; model: string; status: string; error?: string }>;
}

const DEFAULT_ROUTES: Record<
  ModelTaskTier,
  {
    label: string;
    primary: ModelRouteTarget;
    fallbacks: ModelRouteTarget[];
    dailyBudgetUsd: number;
  }
> = {
  FAST_CLASSIFICATION: {
    label: 'Fast Classification & Triage',
    primary: {
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      inputCostPer1kUsd: 0.00015,
      outputCostPer1kUsd: 0.0006,
    },
    fallbacks: [
      {
        provider: 'OPENAI',
        model: 'gpt-4o-mini',
        inputCostPer1kUsd: 0.00015,
        outputCostPer1kUsd: 0.0006,
      },
    ],
    dailyBudgetUsd: 15,
  },
  BALANCED_EXECUTION: {
    label: 'Balanced Autonomous Workforce',
    primary: {
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      inputCostPer1kUsd: 0.0003,
      outputCostPer1kUsd: 0.0012,
    },
    fallbacks: [
      {
        provider: 'OPENAI',
        model: 'gpt-4o-mini',
        inputCostPer1kUsd: 0.00015,
        outputCostPer1kUsd: 0.0006,
      },
    ],
    dailyBudgetUsd: 35,
  },
  DEEP_REASONING: {
    label: 'Executive Intelligence & Complex Reasoning',
    primary: {
      provider: 'GEMINI',
      model: 'gemini-2.5-pro',
      inputCostPer1kUsd: 0.00125,
      outputCostPer1kUsd: 0.005,
    },
    fallbacks: [
      {
        provider: 'OPENAI',
        model: 'gpt-4o',
        inputCostPer1kUsd: 0.0025,
        outputCostPer1kUsd: 0.01,
      },
      {
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        inputCostPer1kUsd: 0.0003,
        outputCostPer1kUsd: 0.0012,
      },
    ],
    dailyBudgetUsd: 50,
  },
};

@Injectable()
export class AiModelGatewayService {
  private readonly logger = new Logger(AiModelGatewayService.name);
  private readonly openai: OpenAI | null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    const openaiKey =
      this.config.get<string>('RELAYROUTER_API_KEY')?.trim() ||
      this.config.get<string>('OPENAI_API_KEY')?.trim();
    const baseURL =
      this.config.get<string>('RELAYROUTER_BASE_URL')?.trim() ||
      this.config.get<string>('OPENAI_BASE_URL')?.trim() ||
      undefined;
    this.openai = openaiKey ? new OpenAI({ apiKey: openaiKey, ...(baseURL ? { baseURL } : {}) }) : null;
  }

  getProviderHealth() {
    const geminiConfigured = Boolean(this.config.get<string>('GEMINI_API_KEY')?.trim());
    const openaiConfigured = Boolean(this.openai);
    return {
      gemini: {
        provider: 'GEMINI',
        configured: geminiConfigured,
        state: geminiConfigured ? 'READY' : 'CONFIGURATION_INCOMPLETE',
      },
      openai: {
        provider: 'OPENAI',
        configured: openaiConfigured,
        state: openaiConfigured ? 'READY' : 'CONFIGURATION_INCOMPLETE',
      },
      deterministicPolicyEngine: {
        provider: 'DETERMINISTIC_POLICY_FALLBACK',
        configured: true,
        state: 'ACTIVE',
      },
    };
  }

  async resolveRouteChain(taskTier: ModelTaskTier): Promise<{
    targets: ModelRouteTarget[];
    dailyBudgetUsd: number;
  }> {
    const fallbackDef = DEFAULT_ROUTES[taskTier] || DEFAULT_ROUTES.BALANCED_EXECUTION;
    try {
      const dbPolicy = await this.prisma.aiModelRoutePolicy.findUnique({
        where: { taskTier },
      });
      if (dbPolicy && dbPolicy.isActive) {
        const primary: ModelRouteTarget = {
          provider: dbPolicy.primaryProvider === 'OPENAI' ? 'OPENAI' : 'GEMINI',
          model: dbPolicy.primaryModel,
          inputCostPer1kUsd: Number(dbPolicy.inputCostPer1kUsd),
          outputCostPer1kUsd: Number(dbPolicy.outputCostPer1kUsd),
        };
        const rawChain = Array.isArray(dbPolicy.fallbackChainJson)
          ? (dbPolicy.fallbackChainJson as any[])
          : [];
        const fallbacks: ModelRouteTarget[] = rawChain.map((item) => ({
          provider: item.provider === 'OPENAI' ? 'OPENAI' : 'GEMINI',
          model: String(item.model || 'gpt-4o-mini'),
          inputCostPer1kUsd: Number(item.inputCostPer1kUsd ?? primary.inputCostPer1kUsd),
          outputCostPer1kUsd: Number(item.outputCostPer1kUsd ?? primary.outputCostPer1kUsd),
        }));
        return {
          targets: [primary, ...fallbacks],
          dailyBudgetUsd: Number(dbPolicy.dailyBudgetUsd),
        };
      }
    } catch {
      // Fallback to in-code defaults when prisma mock is used in unit tests
    }
    return {
      targets: [fallbackDef.primary, ...fallbackDef.fallbacks],
      dailyBudgetUsd: fallbackDef.dailyBudgetUsd,
    };
  }

  private async isWithinDailyCostCap(agentId?: string, capUsd?: number): Promise<boolean> {
    if (!agentId || !capUsd || capUsd <= 0) return true;
    try {
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const agg = await this.prisma.aiAgentExecution.aggregate({
        where: { agentId, createdAt: { gte: dayStart } },
        _sum: { estimatedCostUsd: true },
      });
      return Number(agg._sum.estimatedCostUsd ?? 0) < capUsd;
    } catch {
      return true;
    }
  }

  private estimateCost(
    target: ModelRouteTarget,
    promptTokens: number,
    completionTokens: number,
  ): number {
    return Number(
      (
        (promptTokens / 1000) * target.inputCostPer1kUsd +
        (completionTokens / 1000) * target.outputCostPer1kUsd
      ).toFixed(6),
    );
  }

  private async invokeGemini(
    target: ModelRouteTarget,
    req: ModelGatewayRequest,
  ): Promise<{ text: string; promptTokens: number; completionTokens: number }> {
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY not configured');
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), req.timeoutMs || 20000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        target.model,
      )}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
          generationConfig: {
            temperature: req.temperature ?? 0.2,
            maxOutputTokens: req.maxTokens ?? 1000,
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Gemini HTTP ${res.status}`);
      }
      const data: any = await res.json();
      const text =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: any) => p.text || '')
          .join('')
          .trim() || '';
      const promptTokens = Number(data?.usageMetadata?.promptTokenCount ?? 0);
      const completionTokens = Number(data?.usageMetadata?.candidatesTokenCount ?? 0);
      return { text, promptTokens, completionTokens };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async invokeOpenAi(
    target: ModelRouteTarget,
    req: ModelGatewayRequest,
  ): Promise<{ text: string; promptTokens: number; completionTokens: number }> {
    if (!this.openai) {
      throw new Error('OPENAI_API_KEY not configured');
    }
    const completion = await this.openai.chat.completions.create(
      {
        model: target.model,
        temperature: req.temperature ?? 0.2,
        max_tokens: req.maxTokens ?? 1000,
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt },
        ],
      },
      { timeout: req.timeoutMs || 20000 },
    );
    return {
      text: completion.choices[0]?.message?.content?.trim() || '',
      promptTokens: completion.usage?.prompt_tokens ?? 0,
      completionTokens: completion.usage?.completion_tokens ?? 0,
    };
  }

  async generate(req: ModelGatewayRequest): Promise<ModelGatewayResponse> {
    const startMs = Date.now();
    const { targets, dailyBudgetUsd } = await this.resolveRouteChain(req.taskTier);
    const attempts: ModelGatewayResponse['providerAttempts'] = [];

    const effectiveCap =
      req.agentDailyCapUsd && req.agentDailyCapUsd > 0
        ? Math.min(req.agentDailyCapUsd, dailyBudgetUsd || req.agentDailyCapUsd)
        : dailyBudgetUsd;
    const withinCap = await this.isWithinDailyCostCap(req.agentId, effectiveCap);
    if (!withinCap) {
      return {
        text: null,
        providerUsed: 'DETERMINISTIC_POLICY_FALLBACK',
        modelUsed: 'daily-cost-cap-guard',
        routingTier: req.taskTier,
        fallbackUsed: true,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        latencyMs: Date.now() - startMs,
        providerAttempts: [
          {
            provider: 'COST_GUARD',
            model: 'cap',
            status: 'BLOCKED_CAP_REACHED',
            error: `Daily cost cap ($${req.agentDailyCapUsd}) reached`,
          },
        ],
      };
    }

    for (let idx = 0; idx < targets.length; idx++) {
      const target = targets[idx];
      try {
        const res =
          target.provider === 'GEMINI'
            ? await this.invokeGemini(target, req)
            : await this.invokeOpenAi(target, req);
        attempts.push({
          provider: target.provider,
          model: target.model,
          status: 'SUCCEEDED',
        });
        const cost = this.estimateCost(target, res.promptTokens, res.completionTokens);
        return {
          text: res.text,
          providerUsed: target.provider,
          modelUsed: target.model,
          routingTier: req.taskTier,
          fallbackUsed: idx > 0,
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens,
          totalTokens: res.promptTokens + res.completionTokens,
          estimatedCostUsd: cost,
          latencyMs: Date.now() - startMs,
          providerAttempts: attempts,
        };
      } catch (err) {
        const msg = (err as Error).message || 'Provider unavailable';
        attempts.push({
          provider: target.provider,
          model: target.model,
          status: 'FAILED',
          error: msg,
        });
        this.logger.debug(
          `Model gateway target ${target.provider}/${target.model} skipped: ${msg}`,
        );
      }
    }

    // Honest deterministic fallback when no live provider key is configured or all providers errored
    return {
      text: null,
      providerUsed: 'DETERMINISTIC_POLICY_FALLBACK',
      modelUsed: 'deterministic-policy',
      routingTier: req.taskTier,
      fallbackUsed: true,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      latencyMs: Date.now() - startMs,
      providerAttempts: attempts,
    };
  }

  async listRoutePolicies() {
    const existing = await this.prisma.aiModelRoutePolicy.findMany({
      orderBy: { taskTier: 'asc' },
    });
    return {
      providers: this.getProviderHealth(),
      policies: existing,
    };
  }

  async ensureDefaultRoutePolicy(input: {
    taskTier: ModelTaskTier;
    label: string;
    primaryProvider: 'GEMINI' | 'OPENAI';
    primaryModel: string;
    fallbackChainJson?: any[];
    maxLatencyMs?: number;
    inputCostPer1kUsd?: number;
    outputCostPer1kUsd?: number;
    dailyBudgetUsd?: number;
    isActive?: boolean;
  }) {
    const existing = await this.prisma.aiModelRoutePolicy.findUnique({
      where: { taskTier: input.taskTier },
    });
    if (existing) return existing;
    return this.upsertRoutePolicy(input);
  }

  async upsertRoutePolicy(input: {
    taskTier: ModelTaskTier;
    label: string;
    primaryProvider: 'GEMINI' | 'OPENAI';
    primaryModel: string;
    fallbackChainJson?: any[];
    maxLatencyMs?: number;
    inputCostPer1kUsd?: number;
    outputCostPer1kUsd?: number;
    dailyBudgetUsd?: number;
    isActive?: boolean;
  }) {
    return this.prisma.aiModelRoutePolicy.upsert({
      where: { taskTier: input.taskTier },
      update: {
        label: input.label,
        primaryProvider: input.primaryProvider,
        primaryModel: input.primaryModel,
        ...(input.fallbackChainJson ? { fallbackChainJson: input.fallbackChainJson } : {}),
        ...(input.maxLatencyMs !== undefined ? { maxLatencyMs: input.maxLatencyMs } : {}),
        ...(input.inputCostPer1kUsd !== undefined
          ? { inputCostPer1kUsd: input.inputCostPer1kUsd }
          : {}),
        ...(input.outputCostPer1kUsd !== undefined
          ? { outputCostPer1kUsd: input.outputCostPer1kUsd }
          : {}),
        ...(input.dailyBudgetUsd !== undefined ? { dailyBudgetUsd: input.dailyBudgetUsd } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      create: {
        taskTier: input.taskTier,
        label: input.label,
        primaryProvider: input.primaryProvider,
        primaryModel: input.primaryModel,
        fallbackChainJson: input.fallbackChainJson || [],
        maxLatencyMs: input.maxLatencyMs ?? 20000,
        inputCostPer1kUsd: input.inputCostPer1kUsd ?? 0.00015,
        outputCostPer1kUsd: input.outputCostPer1kUsd ?? 0.0006,
        dailyBudgetUsd: input.dailyBudgetUsd ?? 25,
        isActive: input.isActive ?? true,
      },
    });
  }

  async getGatewayTelemetry() {
    const [byProvider, byTier, totals, fallbackCount, injectionBlockedCount] =
      await Promise.all([
        this.prisma.aiAgentExecution.groupBy({
          by: ['providerUsed', 'modelUsed'],
          _count: { _all: true },
          _sum: { totalTokens: true, estimatedCostUsd: true },
          _avg: { latencyMs: true },
        }),
        this.prisma.aiAgentExecution.groupBy({
          by: ['routingTier'],
          _count: { _all: true },
          _sum: { estimatedCostUsd: true },
          _avg: { latencyMs: true },
        }),
        this.prisma.aiAgentExecution.aggregate({
          _count: { _all: true },
          _sum: { totalTokens: true, estimatedCostUsd: true },
          _avg: { latencyMs: true },
        }),
        this.prisma.aiAgentExecution.count({ where: { fallbackUsed: true } }),
        this.prisma.aiAgentExecution.count({ where: { injectionFlagged: true } }),
      ]);

    return {
      providers: this.getProviderHealth(),
      summary: {
        totalExecutions: totals._count._all,
        totalTokens: totals._sum.totalTokens ?? 0,
        totalCostUsd: Number(totals._sum.estimatedCostUsd ?? 0),
        avgLatencyMs: Math.round(totals._avg.latencyMs ?? 0),
        fallbackCount,
        injectionBlockedCount,
      },
      byProvider: byProvider.map((p) => ({
        provider: p.providerUsed,
        model: p.modelUsed,
        runs: p._count._all,
        tokens: p._sum.totalTokens ?? 0,
        costUsd: Number(p._sum.estimatedCostUsd ?? 0),
        avgLatencyMs: Math.round(p._avg.latencyMs ?? 0),
      })),
      byTier: byTier.map((t) => ({
        tier: t.routingTier,
        runs: t._count._all,
        costUsd: Number(t._sum.estimatedCostUsd ?? 0),
        avgLatencyMs: Math.round(t._avg.latencyMs ?? 0),
      })),
    };
  }
}
