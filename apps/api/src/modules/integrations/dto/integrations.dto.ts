import { IsObject, IsOptional, IsString, MinLength } from 'class-validator';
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
