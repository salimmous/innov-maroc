import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class SkillsRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  async listSkills() {
    return this.prisma.aiSkillDefinition.findMany({
      include: {
        versions: { orderBy: { version: 'desc' } },
        agentBindings: {
          include: {
            agent: { select: { id: true, slug: true, name: true } },
          },
        },
      },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  async createSkill(input: {
    slug: string;
    name: string;
    category?: string;
    description: string;
    handlerKey: string;
    requiresApproval?: boolean;
    instructions?: string;
    inputSchemaJson?: Record<string, any>;
    outputSchemaJson?: Record<string, any>;
    policyGuardsJson?: Record<string, any>;
  }) {
    const slug = input.slug?.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    if (!slug || !input.name?.trim() || !input.handlerKey?.trim()) {
      throw new BadRequestException('slug, name, and handlerKey are required');
    }

    return this.prisma.$transaction(async (tx) => {
      const skill = await tx.aiSkillDefinition.create({
        data: {
          slug,
          name: input.name.trim(),
          category: (input.category || 'OPERATIONS').toUpperCase(),
          description: input.description || '',
          handlerKey: input.handlerKey.trim(),
          requiresApproval: Boolean(input.requiresApproval),
          activeVersion: 1,
        },
      });

      const version = await tx.aiSkillVersion.create({
        data: {
          skillId: skill.id,
          version: 1,
          status: 'ACTIVE',
          instructions: input.instructions || '',
          inputSchemaJson: input.inputSchemaJson || { type: 'object', required: [] },
          outputSchemaJson: input.outputSchemaJson || { type: 'object', required: [] },
          policyGuardsJson: input.policyGuardsJson || {},
          changelog: 'Initial production skill version',
        },
      });

      return { ...skill, versions: [version] };
    });
  }

  async publishSkillVersion(
    skillId: string,
    input: {
      instructions?: string;
      inputSchemaJson?: Record<string, any>;
      outputSchemaJson?: Record<string, any>;
      policyGuardsJson?: Record<string, any>;
      changelog?: string;
      activate?: boolean;
    },
  ) {
    const skill = await this.prisma.aiSkillDefinition.findUnique({
      where: { id: skillId },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    });
    if (!skill) throw new NotFoundException('Skill definition not found');

    const latest = skill.versions[0];
    const nextVersion = (latest?.version ?? 0) + 1;
    const activate = input.activate !== false;

    return this.prisma.$transaction(async (tx) => {
      if (activate) {
        await tx.aiSkillVersion.updateMany({
          where: { skillId, status: 'ACTIVE' },
          data: { status: 'DEPRECATED' },
        });
      }

      const created = await tx.aiSkillVersion.create({
        data: {
          skillId,
          version: nextVersion,
          status: activate ? 'ACTIVE' : 'DRAFT',
          instructions: input.instructions ?? latest?.instructions ?? '',
          inputSchemaJson:
            (input.inputSchemaJson as any) ?? latest?.inputSchemaJson ?? {},
          outputSchemaJson:
            (input.outputSchemaJson as any) ?? latest?.outputSchemaJson ?? {},
          policyGuardsJson:
            (input.policyGuardsJson as any) ?? latest?.policyGuardsJson ?? {},
          changelog: input.changelog || `Version ${nextVersion} published`,
        },
      });

      if (activate) {
        await tx.aiSkillDefinition.update({
          where: { id: skillId },
          data: { activeVersion: nextVersion },
        });
      }

      return created;
    });
  }

  async bindSkillToAgent(agentId: string, skillId: string, pinnedVersion?: number) {
    const [agent, skill] = await Promise.all([
      this.prisma.aiAgent.findUnique({ where: { id: agentId } }),
      this.prisma.aiSkillDefinition.findUnique({ where: { id: skillId } }),
    ]);
    if (!agent) throw new NotFoundException('AI Agent not found');
    if (!skill) throw new NotFoundException('Skill definition not found');

    return this.prisma.aiAgentSkillBinding.upsert({
      where: { agentId_skillId: { agentId, skillId } },
      update: {
        pinnedVersion: pinnedVersion ?? skill.activeVersion,
        isEnabled: true,
      },
      create: {
        agentId,
        skillId,
        pinnedVersion: pinnedVersion ?? skill.activeVersion,
        isEnabled: true,
      },
      include: {
        skill: true,
        agent: { select: { id: true, slug: true, name: true } },
      },
    });
  }

  validateAgainstJsonSchema(
    payload: Record<string, any>,
    schema: Record<string, any> | null | undefined,
  ): { valid: boolean; errors: string[] } {
    if (!schema || typeof schema !== 'object') {
      return { valid: true, errors: [] };
    }
    const errors: string[] = [];
    const required: string[] = Array.isArray(schema.required) ? schema.required : [];
    for (const field of required) {
      if (
        payload[field] === undefined ||
        payload[field] === null ||
        payload[field] === ''
      ) {
        errors.push(`Missing required field '${field}'`);
      }
    }
    const props = (schema.properties || {}) as Record<string, { type?: string }>;
    for (const [key, spec] of Object.entries(props)) {
      if (payload[key] === undefined || payload[key] === null) continue;
      if (spec.type === 'string' && typeof payload[key] !== 'string') {
        errors.push(`Field '${key}' must be a string`);
      } else if (spec.type === 'number' && typeof payload[key] !== 'number') {
        errors.push(`Field '${key}' must be a number`);
      } else if (spec.type === 'boolean' && typeof payload[key] !== 'boolean') {
        errors.push(`Field '${key}' must be a boolean`);
      } else if (spec.type === 'array' && !Array.isArray(payload[key])) {
        errors.push(`Field '${key}' must be an array`);
      }
    }
    return { valid: errors.length === 0, errors };
  }
}
