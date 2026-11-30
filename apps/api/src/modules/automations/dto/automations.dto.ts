import { AutomationTriggerType } from '@prisma/client';
import { IsBoolean, IsEnum, IsObject, IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ToggleWorkflowDto {
  @ApiProperty()
  @IsBoolean()
  isActive!: boolean;
}

export class TriggerAutomationDto {
  @ApiProperty({ enum: AutomationTriggerType })
  @IsEnum(AutomationTriggerType)
  triggerType!: AutomationTriggerType;

  @ApiProperty({ example: 'manual-trigger-001' })
  @IsString()
  @MinLength(2)
  eventKey!: string;

  @ApiProperty({ type: Object })
  @IsObject()
  payload!: Record<string, any>;
}
