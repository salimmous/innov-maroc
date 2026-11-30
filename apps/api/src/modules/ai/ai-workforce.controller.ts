import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { LanguageCode } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { AiPolicyGuardService } from './ai-policy-guard.service';
import { AiModelGatewayService } from './ai-model-gateway.service';
import { SkillsRegistryService } from './skills-registry.service';
import { CustomerMemoryService } from './customer-memory.service';
import { AiEvaluationService } from './ai-evaluation.service';
import { AiWorkforceService } from './ai-workforce.service';
import {
  BindSkillDto,
  CreateEvalCaseDto,
  CreateSkillDto,
  ExecuteWorkforceActionDto,
  PolicyInspectDto,
  PublishInstructionsDto,
  PublishSkillVersionDto,
  RecordCustomerMemoryDto,
  RunEvalSuiteDto,
  UpsertGatewayPolicyDto,
} from './dto/workforce.dto';

@ApiTags('AI Workforce, Skills Registry, Model Gateway & Evaluations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('ai')
export class AiWorkforceController {
  constructor(
    private readonly workforce: AiWorkforceService,
    private readonly skills: SkillsRegistryService,
    private readonly gateway: AiModelGatewayService,
    private readonly memory: CustomerMemoryService,
    private readonly evaluations: AiEvaluationService,
    private readonly policyGuard: AiPolicyGuardService,
  ) {}

  private hasPrivilegeOrPerm(user: AuthenticatedUser, perms: string[]): boolean {
    if (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('ai_agents:manage')
    ) {
      return true;
    }
    return perms.some((p) => user.permissions.includes(p));
  }

  @Get('workforce/agents')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'List autonomous AI workforce agents with mission, versioned prompts, skills, schemas, and limits' })
  listWorkforceAgents(@Query('coreOnly') coreOnly?: string) {
    return this.workforce.listWorkforceAgents(coreOnly === 'true');
  }

  @Post('workforce/execute')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'Execute an autonomous workforce action with schema validation, injection guard, policy gating, and audit logging' })
  executeWorkforceAction(
    @Body() body: ExecuteWorkforceActionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const requiredPerms = this.policyGuard.getRequiredPermissionsForAgent(
      body.agentSlug,
      body.actionKey,
    );
    if (requiredPerms && !this.hasPrivilegeOrPerm(user, requiredPerms)) {
      throw new ForbiddenException(
        `Agent '${body.agentSlug}' / action '${body.actionKey}' requires one of permissions: ${requiredPerms.join(', ')}`,
      );
    }
    if (
      body.actionKey === 'create_internal_task' &&
      !this.hasPrivilegeOrPerm(user, ['tasks:write'])
    ) {
      throw new ForbiddenException('create_internal_task requires tasks:write permission');
    }
    if (
      body.actionKey === 'write_customer_memory' &&
      !this.hasPrivilegeOrPerm(user, ['crm:write', 'communications:send'])
    ) {
      throw new ForbiddenException('write_customer_memory requires crm:write or communications:send');
    }

    return this.workforce.executeWorkforceAction({
      agentSlug: body.agentSlug,
      actionKey: body.actionKey,
      inputText: body.inputText,
      payload: body.payload,
      dryRun: body.dryRun,
      triggeredByUserId: user.id,
    });
  }

  @Post('workforce/agents/:id/instructions')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Publish a new immutable version of an AI agent system instructions' })
  publishInstructions(
    @Param('id') id: string,
    @Body() body: PublishInstructionsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.workforce.publishAgentInstructionVersion(id, body, user.id);
  }

  @Get('skills')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'List reusable versioned Skills Registry definitions and agent bindings' })
  listSkills() {
    return this.skills.listSkills();
  }

  @Post('skills')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Register a new reusable AI skill with version 1 schema and policy guards' })
  createSkill(@Body() body: CreateSkillDto) {
    return this.skills.createSkill(body);
  }

  @Post('skills/:id/versions')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Publish a new version of an existing skill in the Skills Registry' })
  publishSkillVersion(@Param('id') id: string, @Body() body: PublishSkillVersionDto) {
    return this.skills.publishSkillVersion(id, body);
  }

  @Post('agents/:agentId/skills/:skillId')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Bind a versioned skill from the Skills Registry to an AI agent' })
  bindSkill(
    @Param('agentId') agentId: string,
    @Param('skillId') skillId: string,
    @Body() body: BindSkillDto,
  ) {
    return this.skills.bindSkillToAgent(agentId, skillId, body?.pinnedVersion);
  }

  @Get('gateway/policies')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'List Model Gateway dynamic routing policies and live provider health' })
  listGatewayPolicies() {
    return this.gateway.listRoutePolicies();
  }

  @Post('gateway/policies')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Configure a task-based dynamic model routing policy and fallback chain' })
  upsertGatewayPolicy(@Body() body: UpsertGatewayPolicyDto) {
    return this.gateway.upsertRoutePolicy(body as any);
  }

  @Get('gateway/telemetry')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'Return Model Gateway cost, token usage, fallback count, and security telemetry' })
  getGatewayTelemetry() {
    return this.gateway.getGatewayTelemetry();
  }

  @Get('memory')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'List isolated Customer Conversation Memory entries (separate from Company Knowledge)' })
  listCustomerMemory(
    @CurrentUser() user: AuthenticatedUser,
    @Query('customerId') customerId?: string,
    @Query('identityId') identityId?: string,
    @Query('language') language?: LanguageCode,
  ) {
    if (!this.hasPrivilegeOrPerm(user, ['crm:read', 'communications:read'])) {
      throw new ForbiddenException('Customer memory access requires crm:read or communications:read');
    }
    return this.memory.listEntries({ customerId, identityId, language });
  }

  @Post('memory')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Record a sanitized Customer Conversation Memory entry with language tagging' })
  recordCustomerMemory(@Body() body: RecordCustomerMemoryDto) {
    return this.memory.recordMemory(body);
  }

  @Get('evaluations/cases')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'List multilingual (FR, Darija, AR, EN, ES) and security AI evaluation test cases' })
  listEvalCases(
    @Query('agentSlug') agentSlug?: string,
    @Query('language') language?: LanguageCode,
  ) {
    return this.evaluations.listCases({ agentSlug, language });
  }

  @Post('evaluations/cases')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Create or update an AI evaluation test case' })
  upsertEvalCase(@Body() body: CreateEvalCaseDto) {
    return this.evaluations.createCase({
      ...body,
      language: body.language || LanguageCode.FR,
      expectedJson: body.expectedJson || {},
    });
  }

  @Get('evaluations/runs')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'List persisted AI evaluation suite runs and quality metrics' })
  listEvalRuns(@Query('agentSlug') agentSlug?: string) {
    return this.evaluations.listRuns(agentSlug);
  }

  @Post('evaluations/run')
  @RequirePermissions('ai_agents:manage')
  @ApiOperation({ summary: 'Execute the automated 5-language and prompt-injection AI evaluation suite' })
  runEvaluations(
    @Body() body: RunEvalSuiteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.evaluations.runSuite(this.workforce, {
      agentSlug: body?.agentSlug,
      language: body?.language,
      triggeredByUserId: user.id,
      dryRun: body?.dryRun,
    });
  }

  @Post('policy/inspect')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'Inspect text for 5-language detection, prompt injection risk, and commercial commitments' })
  inspectPolicy(@Body() body: PolicyInspectDto) {
    const text = body?.text || '';
    return {
      detectedLanguage: this.policyGuard.detectLanguage(text),
      promptInjection: this.policyGuard.inspectPromptInjection(text),
      commercialCommitment: this.policyGuard.containsCommercialCommitment(text),
      piiRedactionPreview: this.policyGuard.redactPiiForCndp(text),
    };
  }
}
