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
import {
  ExpenseStatus,
  InvoiceStatus,
  QuotationStatus,
} from '@prisma/client';
import { Response } from 'express';
import { FinanceService } from './finance.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { LifecycleModule } from '../lifecycle/lifecycle.module';
import { AutomationsModule } from '../automations/automations.module';

@ApiTags('Finance & Invoicing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get('overview')
  @RequirePermissions('finance:read')
  @ApiOperation({
    summary:
      'Executive financial overview, cash flow, 6-month evolution, revenue breakdowns, and timeline',
  })
  overview(@Query('from') from?: string, @Query('to') to?: string) {
    return this.financeService.getFinanceOverview(from, to);
  }

  @Get('tax-configurations')
  @RequirePermissions('finance:read')
  listTaxConfigs() {
    return this.financeService.listTaxConfigs();
  }

  @Post('tax-configurations')
  @RequirePermissions('settings:manage')
  createTaxConfig(@Body() body: Record<string, any>) {
    return this.financeService.createTaxConfig(body as any);
  }

  @Get('quotations')
  @RequirePermissions('finance:read')
  listQuotations(@Query() query: Record<string, any>) {
    return this.financeService.listQuotations(query);
  }

  @Post('quotations')
  @RequirePermissions('finance:write')
  @ApiOperation({ summary: 'Create quotation (Draft or Pending Approval) with line items' })
  createQuotation(
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.createQuotation(body as any, user.id);
  }

  @Post('quotations/:id/approve')
  @RequirePermissions('finance:approve')
  @ApiOperation({ summary: 'Approve quotation for client dispatch' })
  approveQuotation(
    @Param('id') id: string,
    @Body() body: { markSent?: boolean },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.approveQuotation(id, user.id, Boolean(body?.markSent));
  }

  @Patch('quotations/:id/status')
  @RequirePermissions('finance:write')
  @ApiOperation({
    summary: 'Update quotation lifecycle status (Draft, Pending Approval, Sent, Accepted, Rejected, Expired)',
  })
  updateQuotationStatus(
    @Param('id') id: string,
    @Body() body: { status: QuotationStatus; notes?: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.updateQuotationStatus(
      id,
      body.status,
      user.id,
      body.notes,
    );
  }

  @Get('quotations/:id/pdf')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'Generate and download official Quotation PDF' })
  async downloadQuotationPdf(@Param('id') id: string, @Res() res: Response) {
    const { filename, buffer } = await this.financeService.generateQuotationPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Post('quotations/:id/convert-to-invoice')
  @RequirePermissions('finance:write')
  convertToInvoice(
    @Param('id') id: string,
    @Body() body: { dueInDays?: number; paymentTerms?: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.convertQuotationToInvoice(
      id,
      body?.dueInDays ?? 30,
      user.id,
      body?.paymentTerms,
    );
  }

  @Get('invoices')
  @RequirePermissions('finance:read')
  listInvoices(@Query() query: Record<string, any>) {
    return this.financeService.listInvoices(query);
  }

  @Post('invoices')
  @RequirePermissions('finance:write')
  createInvoice(
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.createInvoice(body as any, user.id);
  }

  @Patch('invoices/:id/status')
  @RequirePermissions('finance:write')
  updateInvoiceStatus(
    @Param('id') id: string,
    @Body() body: { status: InvoiceStatus },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.updateInvoiceStatus(id, body.status, user.id);
  }

  @Get('invoices/:id/pdf')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'Generate and download official legal Invoice or Credit Note PDF' })
  async downloadInvoicePdf(@Param('id') id: string, @Res() res: Response) {
    const { filename, buffer } = await this.financeService.generateInvoicePdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Post('invoices/:id/credit-note')
  @RequirePermissions('finance:approve')
  issueCreditNote(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.issueCreditNote(id, body.reason, user.id);
  }

  @Get('payments')
  @RequirePermissions('finance:read')
  listPayments(@Query() query: Record<string, any>) {
    return this.financeService.listPayments(query);
  }

  @Post('payments')
  @RequirePermissions('finance:write')
  @ApiOperation({
    summary: 'Log incoming payment strictly in PENDING_VERIFICATION state',
  })
  recordPayment(@Body() body: Record<string, any>) {
    return this.financeService.recordPayment(body as any);
  }

  @Post('payments/:id/verify')
  @RequirePermissions('finance:approve')
  @ApiOperation({
    summary:
      'Verify or reject payment; issues receipt number and updates invoice strictly upon verification',
  })
  verifyPayment(
    @Param('id') id: string,
    @Body() body: { approve?: boolean; rejectionReason?: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.verifyPayment(
      id,
      user.id,
      body?.approve !== false,
      body?.rejectionReason,
    );
  }

  @Post('payments/:id/reconcile')
  @RequirePermissions('finance:approve')
  @ApiOperation({ summary: 'Reconcile verified payment against bank statement reference' })
  reconcilePayment(
    @Param('id') id: string,
    @Body() body: { bankStatementRef: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.reconcilePayment(
      id,
      user.id,
      body.bankStatementRef,
    );
  }

  @Get('payments/:id/receipt-pdf')
  @RequirePermissions('finance:read')
  @ApiOperation({ summary: 'Download official verified Payment Receipt PDF' })
  async downloadReceiptPdf(@Param('id') id: string, @Res() res: Response) {
    const { filename, buffer } =
      await this.financeService.generatePaymentReceiptPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('expenses')
  @RequirePermissions('finance:read')
  listExpenses(@Query() query: Record<string, any>) {
    return this.financeService.listExpenses(query);
  }

  @Post('expenses')
  @RequirePermissions('finance:write')
  createExpense(
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const canApprove =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('finance:approve');
    return this.financeService.createExpense(body as any, user.id, canApprove);
  }

  @Patch('expenses/:id/status')
  @RequirePermissions('finance:approve')
  updateExpenseStatus(
    @Param('id') id: string,
    @Body() body: { status: ExpenseStatus },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.financeService.updateExpenseStatus(id, body.status, user.id);
  }
}

@Module({
  imports: [LifecycleModule, AutomationsModule],
  controllers: [FinanceController],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class FinanceModule {}
