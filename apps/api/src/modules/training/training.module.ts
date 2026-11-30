import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { TrainingService } from './training.service';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import {
  CreateProgrammeDto,
  CreateSessionDto,
  CreateTrainerDto,
  RecordAttendanceDto,
  RegisterParticipantDto,
  SubmitEvaluationDto,
  UpdateProgrammeDto,
} from './dto/training.dto';

@ApiTags('Training ERP')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('training')
export class TrainingController {
  constructor(private readonly trainingService: TrainingService) {}

  @Get('taxonomy')
  @RequirePermissions('training:read')
  @ApiOperation({ summary: 'Get the 3 poles, 46 categories, and subcategories of INNOV MAROC' })
  taxonomy() {
    return this.trainingService.getCatalogueTaxonomy();
  }

  @Get('programmes')
  @RequirePermissions('training:read')
  @ApiOperation({ summary: 'Search and filter training programmes' })
  listProgrammes(@Query() query: Record<string, any>) {
    return this.trainingService.listProgrammes(query);
  }

  @Get('programmes/:id')
  @RequirePermissions('training:read')
  getProgramme(@Param('id') id: string) {
    return this.trainingService.getProgramme(id);
  }

  @Post('programmes')
  @RequirePermissions('training:write')
  createProgramme(@Body() body: CreateProgrammeDto) {
    return this.trainingService.createProgramme(body);
  }

  @Patch('programmes/:id')
  @RequirePermissions('training:write')
  updateProgramme(@Param('id') id: string, @Body() body: UpdateProgrammeDto) {
    return this.trainingService.updateProgramme(id, body);
  }

  @Get('trainers')
  @RequirePermissions('training:read')
  listTrainers() {
    return this.trainingService.listTrainers();
  }

  @Post('trainers')
  @RequirePermissions('training:write')
  createTrainer(@Body() body: CreateTrainerDto) {
    return this.trainingService.createTrainer(body);
  }

  @Get('locations')
  @RequirePermissions('training:read')
  listLocations() {
    return this.trainingService.listLocations();
  }

  @Get('sessions')
  @RequirePermissions('training:read')
  listSessions(@Query() query: Record<string, any>) {
    return this.trainingService.listSessions(query);
  }

  @Get('sessions/:id')
  @RequirePermissions('training:read')
  getSession(@Param('id') id: string) {
    return this.trainingService.getSessionDetails(id);
  }

  @Post('sessions')
  @RequirePermissions('training:write')
  createSession(@Body() body: CreateSessionDto) {
    return this.trainingService.createSession(body);
  }

  @Get('registrations')
  @RequirePermissions('training:read')
  listRegistrations(@Query() query: Record<string, any>) {
    return this.trainingService.listRegistrations(query);
  }

  @Post('registrations')
  @RequirePermissions('training:write')
  @ApiOperation({ summary: 'Register participant onto session with automatic waiting list management' })
  register(@Body() body: RegisterParticipantDto) {
    return this.trainingService.registerParticipant(body);
  }

  @Get('attendance')
  @RequirePermissions('training:read')
  listAttendance() {
    return this.trainingService.listAttendanceRecords();
  }

  @Post('attendance')
  @RequirePermissions('training:write')
  recordAttendance(
    @Body() body: RecordAttendanceDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.trainingService.recordAttendance(body, user.id);
  }

  @Get('certificates')
  @RequirePermissions('training:read')
  listCertificates() {
    return this.trainingService.listCertificates();
  }

  @Get('certificates/:id/pdf')
  @RequirePermissions('training:read')
  @ApiOperation({ summary: 'Download official training certificate PDF' })
  async downloadCertificatePdf(@Param('id') id: string, @Res() res: Response) {
    const { certificateNumber, pdfBuffer } = await this.trainingService.renderCertificatePdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${certificateNumber}.pdf"`);
    res.send(pdfBuffer);
  }

  @Public()
  @Get('certificates/verify/:code')
  @ApiOperation({ summary: 'Public verification endpoint for INNOV MAROC training certificates' })
  verifyCertificate(@Param('code') code: string) {
    return this.trainingService.verifyCertificateByCode(code);
  }

  @Post('registrations/:id/certificate')
  @RequirePermissions('training:write')
  issueCertificate(@Param('id') registrationId: string) {
    return this.trainingService.issueCertificate(registrationId);
  }

  @Post('evaluations')
  @RequirePermissions('training:write')
  submitEvaluation(@Body() body: SubmitEvaluationDto) {
    return this.trainingService.submitEvaluation(body);
  }

  @Get('evaluations')
  @RequirePermissions('training:read')
  listEvaluations(@Query('sessionId') sessionId?: string) {
    return this.trainingService.listEvaluations(sessionId);
  }

  @Get('sessions/:id/materials')
  @RequirePermissions('training:read')
  listSessionMaterials(@Param('id') id: string) {
    return this.trainingService.listSessionMaterials(id);
  }

  @Get('profitability')
  @RequirePermissions('training:read')
  @ApiOperation({ summary: 'Session-level revenue, trainer/logistics cost, gross margin MAD, and satisfaction analytics' })
  profitability() {
    return this.trainingService.getTrainingProfitabilityAndFeedback();
  }
}

@Module({
  controllers: [TrainingController],
  providers: [TrainingService],
  exports: [TrainingService],
})
export class TrainingModule {}
