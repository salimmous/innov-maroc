import { CampaignTriggerType } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateMarketingSegmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsObject()
  filterCriteria?: Record<string, any>;

  @IsOptional()
  @IsBoolean()
  consentRequired?: boolean;
}

export class CreateMarketingTemplateDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(300)
  subject!: string;

  @IsString()
  @MinLength(2)
  bodyHtml!: string;

  @IsOptional()
  @IsString()
  bodyText?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  variables?: string[];
}

export class CreateCampaignDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(300)
  subject!: string;

  @IsOptional()
  @IsString()
  segmentId?: string;

  @IsOptional()
  @IsString()
  templateId?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsEnum(CampaignTriggerType)
  triggerType?: CampaignTriggerType;

  @IsOptional()
  @IsString()
  scheduledAt?: string;
}

export class RecordBounceDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  campaignId?: string;
}
