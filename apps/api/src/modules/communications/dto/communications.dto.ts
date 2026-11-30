import { WhatsappConversationState } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterMailboxDto {
  @IsEmail()
  emailAddress!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(160)
  displayName!: string;

  @IsOptional()
  @IsIn(['COMPANY', 'SHARED', 'EMPLOYEE'])
  mailboxType?: 'COMPANY' | 'SHARED' | 'EMPLOYEE';

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  tenantId?: string;
}

export class ComposeOutlookDto {
  @IsOptional()
  @IsString()
  mailboxId?: string;

  @IsOptional()
  @IsString()
  threadId?: string;

  @IsOptional()
  @IsString()
  forwardFromMessageId?: string;

  @IsEmail()
  toEmail!: string;

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  ccEmails?: string[];

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  subject!: string;

  @IsString()
  @MaxLength(20000)
  bodyText!: string;

  @IsOptional()
  @IsBoolean()
  saveAsDraft?: boolean;
}

export class UpdateOutlookThreadDto {
  @IsOptional()
  @IsIn(['INBOX', 'SENT', 'DRAFTS', 'ARCHIVE'])
  folder?: 'INBOX' | 'SENT' | 'DRAFTS' | 'ARCHIVE';

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categories?: string[];

  @IsOptional()
  @IsString()
  assignedEmployeeId?: string | null;
}

export class IngestOutlookDto {
  @IsOptional()
  @IsEmail()
  mailboxEmail?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(255)
  graphMessageId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  graphConversationId?: string;

  @IsEmail()
  fromEmail!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  fromName?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  subject!: string;

  @IsString()
  @MaxLength(20000)
  bodyText!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50000)
  bodyHtml?: string;

  @IsOptional()
  @IsBoolean()
  simulateAiUnavailable?: boolean;
}

export class ApproveEmailDraftDto {
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  bodyText?: string;
}

export class RegisterWhatsappAccountDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  phoneNumberId!: string;

  @IsString()
  @MinLength(4)
  @MaxLength(60)
  displayPhoneNumber!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  businessName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  wabaId?: string;
}

export class CreateWhatsappTemplateDto {
  @IsOptional()
  @IsString()
  whatsappAccountId?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  category?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(4000)
  bodyTemplate!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  variables?: string[];
}

export class IngestWhatsappDto {
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  waMessageId!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(60)
  waPhone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  profileName?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  messageType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  mediaUrl?: string;
}

export class SendWhatsappDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  templateName?: string;
}

export class TakeoverWhatsappDto {
  @IsBoolean()
  active!: boolean;
}

export class AddWhatsappNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content!: string;
}

export class WhatsappReceiptDto {
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  waMessageId!: string;

  @IsIn(['SENT', 'DELIVERED', 'READ', 'FAILED'])
  status!: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
}

export class UpdateWhatsappConversationDto {
  @IsOptional()
  @IsEnum(WhatsappConversationState)
  state?: WhatsappConversationState;

  @IsOptional()
  @IsString()
  assignedToId?: string;
}
