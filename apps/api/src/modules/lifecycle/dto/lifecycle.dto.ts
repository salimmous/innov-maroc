import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class RestezInformeDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  submissionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  societe?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  company?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  companyName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  poste?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  position?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categories?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  'categories[]'?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selections?: string[];

  @IsOptional()
  @IsBoolean()
  marketingConsent?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  consentTimestamp?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  privacyPolicyVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  utmSource?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  utmMedium?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  utmCampaign?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  campaign?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  captcha?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  captchaToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  captchaSignature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  captchaNonce?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  captchaExpiresAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  company_fax?: string;
}

export class PrendreRdvDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  submissionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  societe?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  company?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  telephone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  message?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  requestedType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  preferredDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  campaign?: string;

  @IsOptional()
  @IsBoolean()
  consentGranted?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  privacyPolicyVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  captcha?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  captchaToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  captchaSignature?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  captchaNonce?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  captchaExpiresAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  company_fax?: string;

  @IsOptional()
  @IsBoolean()
  simulateAiUnavailable?: boolean;
}

export class PublicOptOutDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  scope?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  optOutToken?: string;
}

export class StaffOptOutDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  identityId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  scope?: 'MARKETING_ONLY' | 'COMMERCIAL_AND_MARKETING';

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  reason!: string;
}

export class MergeIdentityDto {
  @IsString()
  secondaryIdentityId!: string;
}

export class AddContactPointDto {
  @IsIn(['EMAIL', 'PHONE', 'WHATSAPP', 'LINKEDIN'])
  pointType!: 'EMAIL' | 'PHONE' | 'WHATSAPP' | 'LINKEDIN';

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  value!: string;

  @IsOptional()
  @IsString()
  channel?: string;
}

export class ProposeAppointmentSlotsDto {
  @IsOptional()
  @IsString()
  organizerId?: string;

  @IsOptional()
  @IsArray()
  proposedSlots?: Array<{ startIso: string; endIso: string }>;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  locationOrLink?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;
}

export class ConfirmAppointmentDto {
  @IsString()
  scheduledStartAt!: string;

  @IsOptional()
  @IsString()
  scheduledEndAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  locationOrLink?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateAppointmentStatusDto {
  @IsIn(['RESCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'])
  status!: 'RESCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

  @IsOptional()
  @IsString()
  scheduledStartAt?: string;

  @IsOptional()
  @IsString()
  scheduledEndAt?: string;

  @IsOptional()
  @IsString()
  meetingNotes?: string;

  @IsOptional()
  @IsString()
  createFollowUpTitle?: string;
}

export class RecommendTrainingDto {
  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  leadId?: string;

  @IsString()
  @MinLength(2)
  query!: string;

  @IsOptional()
  @IsIn(['INTER_COMPANY', 'IN_COMPANY', 'CUSTOM'])
  requestedFormat?: 'INTER_COMPANY' | 'IN_COMPANY' | 'CUSTOM';

  @IsOptional()
  @IsInt()
  @Min(1)
  participantCount?: number;

  @IsOptional()
  @IsString()
  preferredCity?: string;

  @IsOptional()
  @IsBoolean()
  csfRequested?: boolean;

  @IsOptional()
  @IsBoolean()
  prepareDraftQuotation?: boolean;
}

export class ConvertOpportunityToRegDto {
  @IsString()
  sessionId!: string;

  @IsArray()
  participants!: Array<{
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    jobTitle?: string;
  }>;
}

