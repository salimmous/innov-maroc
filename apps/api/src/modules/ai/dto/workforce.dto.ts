import { IsBoolean, IsObject, IsOptional, IsString, MinLength } from 'class-validator';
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
