import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CrmService } from './crm.service';
export { CrmService } from './crm.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import {
  AddCrmNoteDto,
  BulkLeadsDto,
  ConvertLeadDto,
  CreateCompanyDto,
  CreateContactDto,
  CreateLeadDto,
  CreateOpportunityDto,
  CreateTagDto,
  ImportCsvDto,
  LogCallDto,
  MergeLeadDto,
  UpdateLeadDto,
} from './dto/crm.dto';

@ApiTags('CRM')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('crm')
export class CrmController {
  constructor(private readonly crmService: CrmService) {}

  @Get('metadata')
  @RequirePermissions('crm:read')
  @ApiOperation({ summary: 'List lead sources, pipelines, tags, and custom field definitions' })
  metadata() {
    return this.crmService.listMetadata();
  }

  @Get('leads')
  @RequirePermissions('crm:read')
  @ApiOperation({ summary: 'Search and filter leads with pagination' })
  listLeads(@Query() query: Record<string, any>) {
    return this.crmService.listLeads(query);
  }

  @Get('leads/duplicates')
  @RequirePermissions('crm:read')
  @ApiOperation({ summary: 'Detect duplicate leads by email or phone' })
  checkDuplicates(@Query('email') email?: string, @Query('phone') phone?: string) {
    return this.crmService.detectDuplicates(email, phone);
  }

  @Get('leads/export-csv')
  @RequirePermissions('crm:read')
  @ApiOperation({ summary: 'Export active leads as CSV' })
  exportLeadsCsv() {
    return this.crmService.exportLeadsCsv();
  }

  @Get('leads/:id')
  @RequirePermissions('crm:read')
  @ApiOperation({ summary: 'Retrieve full lead profile, communication threads, and timeline' })
  getLead(@Param('id') id: string) {
    return this.crmService.getLeadById(id);
  }

  @Post('leads')
  @RequirePermissions('crm:write')
  @ApiOperation({ summary: 'Create a new lead with duplicate check, scoring, and contact matching' })
  createLead(@Body() body: CreateLeadDto, @CurrentUser() user: AuthenticatedUser) {
    return this.crmService.createLead(body, user.id);
  }

  @Patch('leads/:id')
  @RequirePermissions('crm:write')
  @ApiOperation({ summary: 'Update lead fields, stage, owner, or follow-up date' })
  updateLead(
    @Param('id') id: string,
    @Body() body: UpdateLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.crmService.updateLead(id, body, user.id);
  }

  @Post('leads/:id/merge')
  @RequirePermissions('crm:delete')
  @ApiOperation({ summary: 'Merge duplicate secondary lead into primary lead preserving history' })
  mergeLeads(
    @Param('id') primaryId: string,
    @Body() body: MergeLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.crmService.mergeLeads(primaryId, body.secondaryLeadId, user.id);
  }

  @Post('leads/bulk')
  @RequirePermissions('crm:write')
  @ApiOperation({ summary: 'Perform bulk assignment, stage move, priority change, or tagging' })
  bulkLeads(@Body() body: BulkLeadsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.crmService.bulkUpdateLeads(body, user.id);
  }

  @Post('leads/:id/convert')
  @RequirePermissions('crm:write')
  @ApiOperation({ summary: 'Convert lead into unified Customer, Opportunity, and optional Session Registration' })
  convertLead(
    @Param('id') id: string,
    @Body() body: ConvertLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.crmService.convertLeadToCustomerAndOpportunity(id, body, user.id);
  }

  @Post('leads/import-csv')
  @RequirePermissions('crm:write')
  @ApiOperation({ summary: 'Import leads from CSV payload with automatic deduplication' })
  importCsv(@Body() body: ImportCsvDto, @CurrentUser() user: AuthenticatedUser) {
    return this.crmService.importLeadsCsv(body.csv, user.id);
  }

  @Get('contacts')
  @RequirePermissions('crm:read')
  listContacts(@Query() query: Record<string, any>) {
    return this.crmService.listContacts(query);
  }

  @Post('contacts')
  @RequirePermissions('crm:write')
  createContact(@Body() body: CreateContactDto) {
    return this.crmService.createContact(body);
  }

  @Get('companies')
  @RequirePermissions('crm:read')
  listCompanies(@Query() query: Record<string, any>) {
    return this.crmService.listCompanies(query);
  }

  @Post('companies')
  @RequirePermissions('crm:write')
  createCompany(@Body() body: CreateCompanyDto) {
    return this.crmService.createCompany(body);
  }

  @Get('customers')
  @RequirePermissions('crm:read')
  listCustomers(@Query() query: Record<string, any>) {
    return this.crmService.listCustomers(query);
  }

  @Get('customers/:id')
  @RequirePermissions('crm:read')
  @ApiOperation({ summary: 'Get unified 360 customer record across CRM, comms, training, and finance' })
  getCustomer(@Param('id') id: string) {
    return this.crmService.getUnifiedCustomerProfile(id);
  }

  @Post('customers/:id/ai-summary')
  @RequirePermissions('crm:read')
  @ApiOperation({ summary: 'Generate factual Customer 360 executive summary' })
  generateCustomerSummary(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.crmService.generateCustomerAiSummary(id, user.id);
  }

  @Get('pipelines')
  @RequirePermissions('crm:read')
  listPipelines() {
    return this.crmService.listPipelines();
  }

  @Post('pipelines')
  @RequirePermissions('crm:write')
  upsertPipeline(@Body() body: Record<string, any>) {
    return this.crmService.createOrUpdatePipeline(body as any);
  }

  @Get('opportunities')
  @RequirePermissions('crm:read')
  listOpportunities(@Query() query: Record<string, any>) {
    return this.crmService.listOpportunities(query);
  }

  @Post('opportunities')
  @RequirePermissions('crm:write')
  createOpportunity(
    @Body() body: CreateOpportunityDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.crmService.createOpportunity(body, user.id);
  }

  @Get('calls')
  @RequirePermissions('crm:read')
  listCalls(@Query('customerId') customerId?: string) {
    return this.crmService.listCallsAndMeetings(customerId);
  }

  @Post('calls')
  @RequirePermissions('crm:write')
  logCall(
    @Body() body: LogCallDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.crmService.logCallOrMeeting(body, user.id);
  }

  @Post('notes')
  @RequirePermissions('crm:write')
  addNote(@Body() body: AddCrmNoteDto, @CurrentUser() user: AuthenticatedUser) {
    return this.crmService.addNote(body, user.id);
  }

  @Post('tags')
  @RequirePermissions('crm:write')
  createTag(@Body() body: CreateTagDto) {
    return this.crmService.createTag(body.name, body.colorToken);
  }

  @Post('custom-fields')
  @RequirePermissions('crm:write')
  createCustomField(@Body() body: Record<string, any>) {
    return this.crmService.createCustomField(body as any);
  }
}

@Module({
  controllers: [CrmController],
  providers: [CrmService],
  exports: [CrmService],
})
export class CrmModule {}
