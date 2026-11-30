import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { LanguageCode } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AiPolicyGuardService } from './ai-policy-guard.service';

export interface MemoryAccessPolicy {
  readCompanyKnowledge?: boolean;
  readCustomerMemory?: boolean;
  writeCustomerMemory?: boolean;
}

@Injectable()
export class CustomerMemoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policyGuard: AiPolicyGuardService,
  ) {}

  async listEntries(filters?: {
    customerId?: string;
    identityId?: string;
    language?: LanguageCode;
    limit?: number;
  }) {
    return this.prisma.customerMemoryEntry.findMany({
      where: {
        ...(filters?.customerId ? { customerId: filters.customerId } : {}),
        ...(filters?.identityId ? { identityId: filters.identityId } : {}),
        ...(filters?.language ? { language: filters.language } : {}),
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true } },
        identity: { select: { id: true, reference: true, displayName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: filters?.limit ?? 40,
    });
  }

  async retrieveForAgent(
    policy: MemoryAccessPolicy,
    target: { customerId?: string; identityId?: string },
    limit = 8,
  ) {
    if (policy?.readCustomerMemory === false) {
      return { allowed: false, entries: [], reason: 'Agent memory policy forbids reading customer memory' };
    }
    if (!target.customerId && !target.identityId) {
      return { allowed: true, entries: [] };
    }
    const entries = await this.prisma.customerMemoryEntry.findMany({
      where: {
        OR: [
          ...(target.customerId ? [{ customerId: target.customerId }] : []),
          ...(target.identityId ? [{ identityId: target.identityId }] : []),
        ],
        AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }],
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return { allowed: true, entries };
  }

  async recordMemory(
    input: {
      customerId?: string;
      identityId?: string;
      channel?: string;
      memoryType?: string;
      language?: LanguageCode;
      summary: string;
      factsJson?: Record<string, any>;
      sourceReference?: string;
      confidence?: number;
      createdByAgent?: string;
      retentionDays?: number;
    },
    policy?: MemoryAccessPolicy,
  ) {
    if (policy && policy.writeCustomerMemory === false) {
      throw new ForbiddenException(
        'Agent memory access policy does not allow writing customer memory',
      );
    }
    if (!input.summary?.trim()) {
      throw new BadRequestException('Memory summary is required');
    }

    const injection = this.policyGuard.inspectPromptInjection(input.summary);
    const factsStr = input.factsJson ? JSON.stringify(input.factsJson) : '';
    const factsInjection = factsStr ? this.policyGuard.inspectPromptInjection(factsStr) : null;
    if (injection.blocked || factsInjection?.blocked) {
      const patterns = [...injection.matchedPatterns, ...(factsInjection?.matchedPatterns || [])];
      throw new BadRequestException(
        `Rejected memory write due to prompt injection patterns (${patterns.join(', ')})`,
      );
    }

    const piiRedacted = this.policyGuard.redactPiiForCndp(injection.sanitizedText);
    const detectedLang = input.language || this.policyGuard.detectLanguage(input.summary);
    const expiresAt =
      input.retentionDays && input.retentionDays > 0
        ? new Date(Date.now() + input.retentionDays * 86400 * 1000)
        : null;

    return this.prisma.customerMemoryEntry.create({
      data: {
        customerId: input.customerId || null,
        identityId: input.identityId || null,
        channel: (input.channel || 'CRM').toUpperCase(),
        memoryType: (input.memoryType || 'CONVERSATION_FACT').toUpperCase(),
        language: detectedLang,
        summary: piiRedacted.sanitized,
        factsJson: input.factsJson || {},
        sourceReference: input.sourceReference || null,
        confidence: input.confidence ?? 0.85,
        createdByAgent: input.createdByAgent || 'human',
        expiresAt,
      },
    });
  }
}
