import {
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Module,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AcquisitionProcessingStatus,
  AppointmentLifecycleStatus,
  FollowUpTaskStatus,
} from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { CrmModule } from '../crm/crm.module';
import { AiModule } from '../ai/ai.module';
import { AutomationsModule } from '../automations/automations.module';
import { IdentityService } from './identity.service';
import { FollowUpService } from './followup.service';
import { AppointmentsService } from './appointments.service';
import { AcquisitionService } from './acquisition.service';
import { TrainingSalesService } from './training-sales.service';
import {
  AddContactPointDto,
  ConfirmAppointmentDto,
  ConvertOpportunityToRegDto,
  MergeIdentityDto,
  PrendreRdvDto,
  ProposeAppointmentSlotsDto,
  PublicOptOutDto,
  RecommendTrainingDto,
  RestezInformeDto,
  StaffOptOutDto,
  UpdateAppointmentStatusDto,
} from './dto/lifecycle.dto';

@ApiTags('Customer Lifecycle, Identity, Forms, Appointments & Follow-Ups')
@Controller('lifecycle')
export class LifecycleController {
  constructor(
    private readonly identityService: IdentityService,
    private readonly followUpService: FollowUpService,
    private readonly appointmentsService: AppointmentsService,
    private readonly acquisitionService: AcquisitionService,
    private readonly trainingSalesService: TrainingSalesService,
  ) {}

  // --- Public Website Forms (innov-maroc.com) & Unsubscribe/Suppression ---

  @Public()
  @Get('forms/options')
  @ApiOperation({ summary: 'List all 82 verbatim Restez informe checkbox options from innov-maroc.com' })
  listWebsiteOptions() {
    return this.acquisitionService.listWebsiteFormOptions();
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Get('forms/captcha')
  @ApiOperation({ summary: 'Issue expiring single-use first-party HMAC CAPTCHA challenge' })
  issueCaptchaChallenge() {
    return this.acquisitionService.issueCaptchaChallenge();
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('forms/restez-informe')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'FORM A - Restez informe (#form-newsletter): multi-interest capture, server CAPTCHA, consent record, marketing segment separation',
  })
  submitRestezInforme(@Body() body: RestezInformeDto, @Ip() ip: string) {
    return this.acquisitionService.submitRestezInformeForm(body as any, ip);
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('forms/prendre-rdv')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'FORM B - Prendre Rendez-vous (#form-rdv): store-first capture, AI service analysis, AppointmentRequest creation (never auto-confirmed)',
  })
  submitPrendreRdv(@Body() body: PrendreRdvDto, @Ip() ip: string) {
    return this.acquisitionService.submitPrendreRdvForm(body as any, ip);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('suppression/opt-out')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Record marketing opt-out suppression while keeping transactional communications governed separately',
  })
  async publicOptOut(@Body() body: PublicOptOutDto) {
    const result = await this.identityService.recordSuppression({
      email: body?.email,
      phone: body?.phone,
      scope: 'MARKETING_ONLY',
      reason: body?.reason,
    });
    return {
      marketingStopped: result.marketingStopped,
      transactionalCommunicationsAllowed: result.transactionalCommunicationsAllowed,
      scope: 'MARKETING_ONLY',
    };
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('suppression/staff-opt-out')
  @ApiOperation({
    summary:
      'Staff-authorized Law 09-08 suppression supporting MARKETING_ONLY or COMMERCIAL_AND_MARKETING',
  })
  async staffOptOut(@Body() body: StaffOptOutDto) {
    const scope =
      body.scope === 'COMMERCIAL_AND_MARKETING'
        ? 'COMMERCIAL_AND_MARKETING'
        : 'MARKETING_ONLY';
    return this.identityService.recordSuppression({
      email: body.email,
      phone: body.phone,
      identityId: body.identityId,
      scope,
      reason: body.reason,
      sourceChannel: 'STAFF_OVERRIDE',
    });
  }

  // --- Authenticated Identity & Duplicate Resolution ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('identities')
  listIdentities(@Query() query: Record<string, string>) {
    return this.identityService.listIdentities(query);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('identities/:id/points')
  addContactPoint(@Param('id') id: string, @Body() body: AddContactPointDto) {
    return this.identityService.addIdentityContactPoint(id, body);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Patch('identities/:id/preferences')
  updatePreferences(@Param('id') id: string, @Body() body: Record<string, any>) {
    return this.identityService.updatePreferences(id, body as any);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('duplicates')
  listDuplicates(@Query('status') status?: string) {
    return this.identityService.listDuplicateCandidates(status);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:delete')
  @Post('identities/:primaryId/merge')
  mergeIdentities(
    @Param('primaryId') primaryId: string,
    @Body() body: MergeIdentityDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.identityService.mergeIdentities(primaryId, body.secondaryIdentityId, user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('duplicates/:id/dismiss')
  dismissDuplicate(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.identityService.dismissDuplicateCandidate(id, user.id);
  }

  // --- Universal Lead Acquisition Engine ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('acquisition/events')
  listAcquisitionEvents(@Query('status') status?: AcquisitionProcessingStatus) {
    return this.acquisitionService.listAcquisitionEvents(status);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('acquisition/ingest')
  ingestUniversal(@Body() body: Record<string, any>) {
    return this.acquisitionService.ingestUniversalEvent(body as any);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('acquisition/events/:id/replay')
  replayAcquisition(@Param('id') id: string) {
    return this.acquisitionService.replayAcquisitionEvent(id);
  }

  // --- Appointment Automation ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('appointments/requests')
  listAppointmentRequests(@Query('status') status?: AppointmentLifecycleStatus) {
    return this.appointmentsService.listAppointmentRequests(status);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('appointments')
  listAppointments(
    @Query('status') status?: AppointmentLifecycleStatus,
    @Query('customerId') customerId?: string,
  ) {
    return this.appointmentsService.listAppointments(status, customerId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('appointments/availability')
  checkAvailability(
    @Query('employeeUserId') employeeUserId: string,
    @Query('fromDate') fromDate?: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.appointmentsService.checkEmployeeAvailability(
      employeeUserId || user!.id,
      fromDate,
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('appointments/requests/:id/propose')
  proposeSlots(
    @Param('id') id: string,
    @Body() body: ProposeAppointmentSlotsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.appointmentsService.proposeSlotsForRequest(id, body, user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('appointments/:id/confirm')
  confirmAppointment(
    @Param('id') id: string,
    @Body() body: ConfirmAppointmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.appointmentsService.confirmAppointment(id, body, user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Patch('appointments/:id/status')
  updateAppointmentStatus(
    @Param('id') id: string,
    @Body() body: UpdateAppointmentStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.appointmentsService.updateAppointmentLifecycle(id, body, user.id);
  }

  // --- Persistent Follow-Up Automation Engine ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('follow-ups/rules')
  listFollowUpRules() {
    return this.followUpService.listRules();
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('automations:manage')
  @Post('follow-ups/rules')
  upsertFollowUpRule(@Body() body: Record<string, any>) {
    return this.followUpService.upsertRule(body as any);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:read')
  @Get('follow-ups/tasks')
  listFollowUpTasks(@Query() query: { status?: FollowUpTaskStatus; opportunityId?: string; customerId?: string; identityId?: string }) {
    return this.followUpService.listFollowUpTasks(query);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('follow-ups/schedule')
  scheduleFollowUpSequence(@Body() body: Record<string, any>) {
    return this.followUpService.scheduleSequence(body as any);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('follow-ups/stop')
  stopFollowUpSequence(
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.followUpService.stopActiveFollowUps({ ...(body as any), actorUserId: user.id });
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('follow-ups/evaluate')
  evaluateDueFollowUps(@Body() body?: { asOf?: string }) {
    return this.followUpService.evaluateDueFollowUps(
      body?.asOf ? new Date(body.asOf) : new Date(),
    );
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('follow-ups/tasks/:id/execute')
  executeFollowUp(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.followUpService.executeFollowUpTask(id, user.id);
  }

  // --- Training Sales Automation ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('crm:write')
  @Post('training-sales/recommend')
  recommendTraining(
    @Body() body: RecommendTrainingDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.trainingSalesService.recommendAndPrepareProposal(body, user.id);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('training:write')
  @Post('opportunities/:id/convert-to-registrations')
  convertOpportunityToRegistrations(
    @Param('id') id: string,
    @Body() body: ConvertOpportunityToRegDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.trainingSalesService.convertOpportunityToRegistrations(id, body, user.id);
  }
}

@Module({
  imports: [CrmModule, AiModule, AutomationsModule],
  controllers: [LifecycleController],
  providers: [
    IdentityService,
    FollowUpService,
    AppointmentsService,
    AcquisitionService,
    TrainingSalesService,
  ],
  exports: [
    IdentityService,
    FollowUpService,
    AppointmentsService,
    AcquisitionService,
    TrainingSalesService,
  ],
})
export class LifecycleModule {}

export {
  IdentityService,
  FollowUpService,
  AppointmentsService,
  AcquisitionService,
  TrainingSalesService,
};
