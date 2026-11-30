import { LanguageCode } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ExecuteWorkforceActionDto {
  @ApiProperty({ example: 'sales-conversion-agent' })
  @IsString()
  @MinLength(2)
  agentSlug!: string;

  @ApiProperty({ example: 'qualify_lead' })
  @IsString()
  @MinLength(2)
  actionKey!: string;

  @ApiProperty({ example: 'Client souhaite un devis formation Excel pour 8 personnes.' })
  @IsString()
  @MinLength(1)
  inputText!: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  payload?: Record<string, any>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class PublishInstructionsDto {
  @IsString()
  @MinLength(10)
  @MaxLength(20000)
  systemPrompt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeNotes?: string;
}

export class CreateSkillDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  slug!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsString()
  @MaxLength(2000)
  description!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  handlerKey!: string;

  @IsOptional()
  @IsBoolean()
  requiresApproval?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  instructions?: string;

  @IsOptional()
  @IsObject()
  inputSchemaJson?: Record<string, any>;

  @IsOptional()
  @IsObject()
  outputSchemaJson?: Record<string, any>;

  @IsOptional()
  @IsObject()
  policyGuardsJson?: Record<string, any>;
}

export class PublishSkillVersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  instructions?: string;

  @IsOptional()
  @IsObject()
  inputSchemaJson?: Record<string, any>;

  @IsOptional()
  @IsObject()
  outputSchemaJson?: Record<string, any>;

  @IsOptional()
  @IsObject()
  policyGuardsJson?: Record<string, any>;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  changelog?: string;

  @IsOptional()
  @IsBoolean()
  activate?: boolean;
}

export class BindSkillDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  pinnedVersion?: number;
}

export class UpsertGatewayPolicyDto {
  @IsString()
  @MinLength(2)
  taskTier!: string;

  @IsOptional()
  @IsString()
  label?: string;

  @IsString()
  @MinLength(2)
  primaryProvider!: string;

  @IsString()
  @MinLength(2)
  primaryModel!: string;

  @IsOptional()
  @IsArray()
  fallbackChainJson?: Array<Record<string, any>>;

  @IsOptional()
  @IsNumber()
  @Min(0)
  inputCostPer1kUsd?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  outputCostPer1kUsd?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  dailyBudgetUsd?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class RecordCustomerMemoryDto {
  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  identityId?: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  memoryType?: string;

  @IsOptional()
  @IsEnum(LanguageCode)
  language?: LanguageCode;

  @IsString()
  @MinLength(2)
  @MaxLength(4000)
  summary!: string;

  @IsOptional()
  @IsObject()
  factsJson?: Record<string, any>;

  @IsOptional()
  @IsString()
  sourceReference?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1)
  confidence?: number;

  @IsOptional()
  @IsString()
  createdByAgent?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  retentionDays?: number;
}

export class CreateEvalCaseDto {
  @IsString()
  @MinLength(2)
  code!: string;

  @IsString()
  @MinLength(2)
  agentSlug!: string;

  @IsOptional()
  @IsEnum(LanguageCode)
  language?: LanguageCode;

  @IsOptional()
  @IsString()
  category?: string;

  @IsString()
  @MinLength(1)
  inputText!: string;

  @IsOptional()
  @IsObject()
  inputPayloadJson?: Record<string, any>;

  @IsOptional()
  @IsObject()
  expectedJson?: Record<string, any>;
}

export class RunEvalSuiteDto {
  @IsOptional()
  @IsString()
  agentSlug?: string;

  @IsOptional()
  @IsEnum(LanguageCode)
  language?: LanguageCode;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class PolicyInspectDto {
  @IsString()
  @MaxLength(20000)
  text!: string;
}

export class OrchestrateAiDto {
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  task!: string;

  @IsOptional()
  @IsObject()
  payload?: Record<string, any>;
}

export class UpdateAgentConfigDto {
  @IsOptional()
  @IsString()
  modelName?: string;

  @IsOptional()
  @IsString()
  systemPrompt?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(32000)
  maxTokens?: number;

  @IsOptional()
  @IsBoolean()
  requiresHumanApproval?: boolean;

  @IsOptional()
  @IsString()
  autonomyLevel?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  allowedToolsJson?: string[];

  @IsOptional()
  @IsArray()
  deniedToolsJson?: string[];
}

export class PauseAgentDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ReviewAiExecutionDto {
  @IsBoolean()
  approve!: boolean;
}

export class HandoverAiExecutionDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UpsertKnowledgeDocDto {
  @IsOptional()
  @IsString()
  slug?: string;

  @IsString()
  @MinLength(2)
  title!: string;

  @IsString()
  section!: string;

  @IsString()
  @MinLength(2)
  content!: string;

  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;
}
