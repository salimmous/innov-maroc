import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class EnqueueOutboxDto {
  @ApiProperty({ example: 'Lead' })
  @IsString()
  @MinLength(2)
  aggregateType!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  aggregateId!: string;

  @ApiProperty({ example: 'LEAD_CREATED' })
  @IsString()
  @MinLength(2)
  eventType!: string;

  @ApiProperty()
  @IsString()
  @MinLength(4)
  idempotencyKey!: string;

  @ApiPropertyOptional({ example: 'NATIVE_AUTOMATION' })
  @IsOptional()
  @IsString()
  destination?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}

export class SignedInboundWebhookDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  eventId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  workflowName?: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  actionType!: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  data?: Record<string, any>;
}

export class ConfigureAdapterDto {
  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  publicConfig?: Record<string, unknown>;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  credentials?: Record<string, string>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  webhookSecret?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  disconnect?: boolean;
}

export class WebsiteWebhookDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  submissionId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  formType?: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  fullName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  companyName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  categorySlug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  programmeCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  participantCount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  csfInterest?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  message?: string;
}

export class FacebookLeadWebhookDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  leadgenId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  companyName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional({ type: Array })
  @IsOptional()
  @IsArray()
  entry?: any[];
}
