import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Injectable,
  Ip,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AppointmentLifecycleStatus,
  DocumentCategory,
  InvoiceStatus,
  QuotationStatus,
  SupportTicketStatus,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { SupportModule, SupportService } from '../support/support.module';
import { LifecycleModule, IdentityService } from '../lifecycle/lifecycle.module';
import { FinanceModule } from '../finance/finance.module';
import { FinanceService } from '../finance/finance.service';
import { TrainingModule } from '../training/training.module';
import { TrainingService } from '../training/training.service';
import {
  IssuePortalTokenDto,
  PortalAppointmentRequestDto,
  PortalSupportTicketDto,
  PortalTicketReplyDto,
  UpdatePortalProfileDto,
} from './dto/portal.dto';

@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly supportService: SupportService,
    private readonly identityService: IdentityService,
    private readonly financeService: FinanceService,
    private readonly trainingService: TrainingService,
  ) {}

  async issuePortalAccessToken(
    input: {
      customerId: string;
      contactId?: string;
      email?: string;
      label?: string;
      expiresInDays?: number;
      scopes?: string[];
    },
    issuer: AuthenticatedUser,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: input.customerId, deletedAt: null },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const rawToken = `im_portal_${randomBytes(28).toString('hex')}`;
    const tokenHash = this.crypto.sha256(rawToken);
    const days = Math.max(1, Math.min(365, Number(input.expiresInDays || 90)));
    const expiresAt = new Date(Date.now() + days * 24 * 3600 * 1000);

    const record = await this.prisma.portalAccessToken.create({
      data: {
        customerId: customer.id,
        contactId: input.contactId || customer.contactId || null,
        email: (input.email || customer.billingEmail || 'portal@client.ma').trim().toLowerCase(),
        tokenHash,
        label: input.label?.trim() || `Portail Client - ${customer.displayName}`,
        ...(input.scopes ? { scopesJson: input.scopes } : {}),
        issuedByUserId: issuer.id,
        expiresAt,
      },
    });

    return {
      id: record.id,
      customerId: record.customerId,
      email: record.email,
      label: record.label,
      expiresAt: record.expiresAt,
      portalAccessToken: rawToken,
      portalPath: `/portal#token=${rawToken}`,
    };
  }

  async listPortalTokens(customerId?: string) {
    return this.prisma.portalAccessToken.findMany({
      where: { ...(customerId ? { customerId } : {}) },
      select: {
        id: true,
        customerId: true,
        email: true,
        label: true,
        scopesJson: true,
        expiresAt: true,
        revokedAt: true,
        lastAccessedAt: true,
        createdAt: true,
        customer: { select: { id: true, customerCode: true, displayName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async revokePortalToken(tokenId: string) {
    return this.prisma.portalAccessToken.update({
      where: { id: tokenId },
      data: { revokedAt: new Date() },
    });
  }

  async authenticatePortalSession(rawToken: string | undefined, ipAddress?: string) {
    const cleaned = (rawToken || '').replace(/^Bearer\s+/i, '').trim();
    if (!cleaned || !cleaned.startsWith('im_portal_')) {
      throw new UnauthorizedException('Valid Customer Portal access token required');
    }

    const tokenHash = this.crypto.sha256(cleaned);
    const session = await this.prisma.portalAccessToken.findUnique({
      where: { tokenHash },
      include: {
        customer: {
          include: {
            company: true,
            contact: true,
            identity: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() < Date.now() ||
      session.customer.deletedAt
    ) {
      throw new UnauthorizedException('Customer Portal session expired or revoked');
    }

    await this.prisma.portalAccessToken.update({
      where: { id: session.id },
      data: { lastAccessedAt: new Date(), lastIpAddress: ipAddress || null },
    });

    return session;
  }

  private hasPortalScope(session: { scopesJson: unknown }, scope: string): boolean {
    const scopes = Array.isArray(session.scopesJson) ? session.scopesJson.map(String) : [];
    return scopes.includes(scope);
  }

  private requirePortalScope(session: { scopesJson: unknown }, scope: string): void {
    if (!this.hasPortalScope(session, scope)) {
      throw new ForbiddenException(`Portal token is not permitted for scope ${scope}`);
    }
  }

  async getPortalDashboard(rawToken: string | undefined, ipAddress?: string) {
    const session = await this.authenticatePortalSession(rawToken, ipAddress);
    const customerId = session.customerId;

    const [quotations, invoices, payments, registrations, certificates, documents, tickets, appointments] =
      await Promise.all([
        this.prisma.quotation.findMany({
          where: {
            customerId,
            deletedAt: null,
            status: { notIn: [QuotationStatus.DRAFT, QuotationStatus.PENDING_APPROVAL] },
          },
          select: {
            id: true,
            reference: true,
            issueDate: true,
            validUntil: true,
            subtotalHt: true,
            taxAmount: true,
            totalTtc: true,
            currency: true,
            status: true,
            csfMention: true,
            items: {
              select: {
                id: true,
                description: true,
                quantity: true,
                unitPriceMad: true,
                lineTotalHt: true,
                lineTotalTtc: true,
              },
            },
          },
          orderBy: { issueDate: 'desc' },
        }),
        this.prisma.invoice.findMany({
          where: {
            customerId,
            deletedAt: null,
            status: { not: InvoiceStatus.DRAFT },
          },
          select: {
            id: true,
            reference: true,
            invoiceType: true,
            issueDate: true,
            dueDate: true,
            subtotalHt: true,
            taxAmount: true,
            totalTtc: true,
            paidAmountMad: true,
            balanceDueMad: true,
            currency: true,
            status: true,
            paymentTerms: true,
          },
          orderBy: { issueDate: 'desc' },
        }),
        this.prisma.payment.findMany({
          where: { customerId },
          select: {
            id: true,
            reference: true,
            receiptNumber: true,
            amountMad: true,
            currency: true,
            paymentMethod: true,
            paidAt: true,
            verificationStatus: true,
            invoice: { select: { reference: true } },
          },
          orderBy: { paidAt: 'desc' },
        }),
        this.prisma.registration.findMany({
          where: { customerId },
          select: {
            id: true,
            reference: true,
            status: true,
            paymentStatus: true,
            registeredAt: true,
            participant: {
              select: { firstName: true, lastName: true, email: true, jobTitle: true },
            },
            session: {
              select: {
                id: true,
                reference: true,
                startDate: true,
                endDate: true,
                scheduleText: true,
                status: true,
                programme: { select: { reference: true, title: true, durationDays: true } },
                location: { select: { name: true, city: true } },
              },
            },
            certificate: {
              select: {
                id: true,
                certificateNumber: true,
                status: true,
                issuedAt: true,
              },
            },
          },
          orderBy: { registeredAt: 'desc' },
        }),
        this.prisma.certificate.findMany({
          where: { registration: { customerId } },
          select: {
            id: true,
            certificateNumber: true,
            verificationCode: true,
            status: true,
            issuedAt: true,
            participant: { select: { firstName: true, lastName: true, email: true } },
            session: {
              select: {
                reference: true,
                programme: { select: { reference: true, title: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        // STRICT ISOLATION: Only documents explicitly linked to THIS customer and NEVER internal documents!
        this.prisma.document.findMany({
          where: {
            customerId,
            deletedAt: null,
            category: { not: DocumentCategory.INTERNAL },
          },
          select: {
            id: true,
            title: true,
            category: true,
            filename: true,
            mimeType: true,
            sizeBytes: true,
            version: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        }),
        // STRICT ISOLATION: Strip all internal staff notes (isInternal: false ONLY)!
        this.prisma.supportTicket.findMany({
          where: { customerId },
          select: {
            id: true,
            reference: true,
            subject: true,
            category: true,
            priority: true,
            status: true,
            slaDueAt: true,
            resolvedAt: true,
            satisfactionRating: true,
            createdAt: true,
            messages: {
              where: { isInternal: false },
              select: {
                id: true,
                senderType: true,
                content: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'asc' },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.appointmentRequest.findMany({
          where: { customerId },
          select: {
            id: true,
            reference: true,
            requestedType: true,
            preferredDate: true,
            status: true,
            submittedAt: true,
            appointments: {
              select: {
                id: true,
                reference: true,
                status: true,
                scheduledStartAt: true,
                scheduledEndAt: true,
                locationOrLink: true,
              },
            },
          },
          orderBy: { submittedAt: 'desc' },
        }),
      ]);

    // Explicitly whitelist returned customer/company fields (ZERO internal notes, ZERO internal scores)
    return {
      customer: {
        id: session.customer.id,
        customerCode: session.customer.customerCode,
        displayName: session.customer.displayName,
        customerType: session.customer.customerType,
        billingEmail: session.customer.billingEmail,
        billingPhone: session.customer.billingPhone,
        billingAddress: session.customer.billingAddress,
        ice: session.customer.ice,
        taxIdIf: session.customer.taxIdIf,
        paymentTermsDays: session.customer.paymentTermsDays,
      },
      company: session.customer.company
        ? {
            name: session.customer.company.name,
            legalName: session.customer.company.legalName,
            ice: session.customer.company.ice,
            rc: session.customer.company.rc,
            city: session.customer.company.city,
            address: session.customer.company.address,
            phone: session.customer.company.phone,
            website: session.customer.company.website,
            csfEligible: session.customer.company.csfEligible,
          }
        : null,
      quotations: this.hasPortalScope(session, 'QUOTATIONS_READ') ? quotations : [],
      invoices: this.hasPortalScope(session, 'INVOICES_READ') ? invoices : [],
      payments: this.hasPortalScope(session, 'PAYMENTS_READ') ? payments : [],
      registrations: this.hasPortalScope(session, 'REGISTRATIONS_READ') ? registrations : [],
      certificates: this.hasPortalScope(session, 'CERTIFICATES_READ') ? certificates : [],
      documents: this.hasPortalScope(session, 'DOCUMENTS_READ') ? documents : [],
      supportTickets: this.hasPortalScope(session, 'SUPPORT_TICKETS') ? tickets : [],
      appointments: this.hasPortalScope(session, 'APPOINTMENTS_REQUEST') ? appointments : [],
    };
  }

  async resolvePortalDocumentDownload(rawToken: string | undefined, documentId: string) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'DOCUMENTS_READ');

    const doc = await this.prisma.document.findFirst({
      where: {
        id: documentId,
        customerId: session.customerId,
        deletedAt: null,
        category: { not: DocumentCategory.INTERNAL },
      },
    });
    if (!doc) {
      throw new NotFoundException('Document not found or not accessible on this portal');
    }

    const storageDir = path.resolve(process.env.STORAGE_LOCAL_DIR || './uploads');
    const fullPath = path.join(storageDir, path.basename(doc.storagePath));
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('Stored document file missing on disk');
    }

    return { doc, fullPath };
  }

  async resolvePortalQuotationPdf(rawToken: string | undefined, quotationId: string) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'QUOTATIONS_READ');
    const q = await this.prisma.quotation.findFirst({
      where: {
        id: quotationId,
        customerId: session.customerId,
        deletedAt: null,
        status: { notIn: [QuotationStatus.DRAFT, QuotationStatus.PENDING_APPROVAL] },
      },
      select: { id: true },
    });
    if (!q) throw new NotFoundException('Quotation not accessible on this portal');
    return this.financeService.generateQuotationPdf(q.id);
  }

  async resolvePortalInvoicePdf(rawToken: string | undefined, invoiceId: string) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'INVOICES_READ');
    const inv = await this.prisma.invoice.findFirst({
      where: {
        id: invoiceId,
        customerId: session.customerId,
        deletedAt: null,
        status: { not: InvoiceStatus.DRAFT },
      },
      select: { id: true },
    });
    if (!inv) throw new NotFoundException('Invoice not accessible on this portal');
    return this.financeService.generateInvoicePdf(inv.id);
  }

  async resolvePortalPaymentReceiptPdf(rawToken: string | undefined, paymentId: string) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'PAYMENTS_READ');
    const pay = await this.prisma.payment.findFirst({
      where: { id: paymentId, customerId: session.customerId },
      select: { id: true },
    });
    if (!pay) throw new NotFoundException('Payment receipt not accessible on this portal');
    return this.financeService.generatePaymentReceiptPdf(pay.id);
  }

  async resolvePortalCertificatePdf(rawToken: string | undefined, certificateId: string) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'CERTIFICATES_READ');
    const cert = await this.prisma.certificate.findFirst({
      where: {
        id: certificateId,
        status: 'ISSUED',
        registration: { customerId: session.customerId },
      },
      select: { id: true },
    });
    if (!cert) throw new NotFoundException('Certificate not accessible on this portal');
    return this.trainingService.renderCertificatePdf(cert.id);
  }

  async updatePermittedCustomerInfo(
    rawToken: string | undefined,
    body: {
      billingPhone?: string;
      billingAddress?: string;
      billingEmail?: string;
      companyPhone?: string;
      companyAddress?: string;
    },
  ) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'PROFILE_UPDATE');

    const normalizedEmail = body.billingEmail !== undefined ? body.billingEmail.trim().toLowerCase() : undefined;
    const normalizedPhone = body.billingPhone !== undefined ? body.billingPhone.trim() : undefined;

    return this.prisma.$transaction(async (tx) => {
      const updatedCustomer = await tx.customer.update({
        where: { id: session.customerId },
        data: {
          ...(normalizedPhone !== undefined ? { billingPhone: normalizedPhone } : {}),
          ...(body.billingAddress !== undefined ? { billingAddress: body.billingAddress.trim() } : {}),
          ...(normalizedEmail !== undefined ? { billingEmail: normalizedEmail } : {}),
        },
        select: {
          id: true,
          customerCode: true,
          displayName: true,
          billingEmail: true,
          billingPhone: true,
          billingAddress: true,
        },
      });

      if (session.customer.companyId && (body.companyPhone || body.companyAddress)) {
        await tx.company.update({
          where: { id: session.customer.companyId },
          data: {
            ...(body.companyPhone !== undefined ? { phone: body.companyPhone.trim() } : {}),
            ...(body.companyAddress !== undefined ? { address: body.companyAddress.trim() } : {}),
          },
        });
      }

      const targetContactId = session.contactId || session.customer.contactId;
      if (targetContactId && (normalizedEmail !== undefined || normalizedPhone !== undefined)) {
        await tx.contact.update({
          where: { id: targetContactId },
          data: {
            ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
            ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
          },
        });
      }

      if (session.customer.identity?.id && (normalizedEmail !== undefined || normalizedPhone !== undefined)) {
        await tx.customerIdentity.update({
          where: { id: session.customer.identity.id },
          data: {
            ...(normalizedEmail !== undefined ? { primaryEmail: normalizedEmail } : {}),
            ...(normalizedPhone !== undefined ? { primaryPhone: normalizedPhone } : {}),
          },
        });
        if (normalizedEmail) {
          await tx.customerIdentityPoint.upsert({
            where: { pointType_normalizedValue: { pointType: 'EMAIL', normalizedValue: normalizedEmail } },
            update: { identityId: session.customer.identity.id },
            create: {
              identityId: session.customer.identity.id,
              pointType: 'EMAIL',
              rawValue: normalizedEmail,
              normalizedValue: normalizedEmail,
            },
          });
        }
      }

      return updatedCustomer;
    });
  }

  async submitPortalAppointmentRequest(
    rawToken: string | undefined,
    body: {
      requestedType?: string;
      preferredDate?: string;
      message: string;
      phone?: string;
    },
  ) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'APPOINTMENTS_REQUEST');
    if (!body.message?.trim()) {
      throw new BadRequestException('Appointment message is required');
    }
    let preferredDate: Date | null = null;
    if (body.preferredDate) {
      const parsed = new Date(body.preferredDate);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('Invalid preferredDate format');
      }
      preferredDate = parsed;
    }

    const reference = await this.prisma.nextDocumentReference(
      'RDV',
      () => this.prisma.appointmentRequest.count(),
    );

    const req = await this.prisma.appointmentRequest.create({
      data: {
        reference,
        identityId: session.customer.identity?.id || null,
        customerId: session.customerId,
        contactId: session.contactId || session.customer.contactId || null,
        companyName: session.customer.company?.name || session.customer.displayName,
        email: session.email,
        phone: body.phone || session.customer.billingPhone || '+212522247210',
        customerMessage: body.message.trim(),
        requestedType: body.requestedType || 'TRAINING',
        preferredDate,
        assignedEmployeeId: session.customer.accountManagerId || null,
        status: AppointmentLifecycleStatus.PENDING_REVIEW,
      },
      select: {
        id: true,
        reference: true,
        requestedType: true,
        preferredDate: true,
        status: true,
        submittedAt: true,
      },
    });

    await this.identityService.appendTimelineEvent({
      identityId: session.customer.identity?.id || null,
      customerId: session.customerId,
      eventCategory: 'APPOINTMENT',
      eventType: 'PORTAL_APPOINTMENT_REQUESTED',
      title: `Demande RDV Portail Client (${req.reference})`,
      description: body.message.trim().slice(0, 180),
    });

    return req;
  }

  async submitPortalSupportTicket(
    rawToken: string | undefined,
    body: { subject: string; description: string; category?: string },
  ) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'SUPPORT_TICKETS');
    const created = await this.supportService.createTicket({
      customerId: session.customerId,
      email: session.email,
      subject: body.subject,
      description: body.description,
      category: body.category || 'GENERAL',
      sourceChannel: 'PORTAL',
    });

    // Return sanitized view (never expose internal fields)
    return {
      id: created.id,
      reference: created.reference,
      subject: created.subject,
      category: created.category,
      priority: created.priority,
      status: created.status,
      slaDueAt: created.slaDueAt,
      createdAt: created.createdAt,
    };
  }

  async replyPortalSupportTicket(
    rawToken: string | undefined,
    ticketId: string,
    content: string,
  ) {
    const session = await this.authenticatePortalSession(rawToken);
    this.requirePortalScope(session, 'SUPPORT_TICKETS');
    if (!content?.trim()) {
      throw new BadRequestException('Reply content is required');
    }

    // STRICT TENANT CHECK: Verify ticket belongs to THIS customer!
    const ticket = await this.prisma.supportTicket.findFirst({
      where: { id: ticketId, customerId: session.customerId },
    });
    if (!ticket) {
      throw new NotFoundException('Support ticket not found for this customer account');
    }

    const msg = await this.prisma.supportTicketMessage.create({
      data: {
        ticketId: ticket.id,
        portalContactEmail: session.email,
        senderType: 'CUSTOMER',
        content: content.trim(),
        isInternal: false,
      },
      select: {
        id: true,
        senderType: true,
        content: true,
        createdAt: true,
      },
    });

    await this.prisma.supportTicket.update({
      where: { id: ticket.id },
      data: {
        status:
          ticket.status === SupportTicketStatus.RESOLVED ||
          ticket.status === SupportTicketStatus.WAITING_CUSTOMER
            ? SupportTicketStatus.OPEN
            : ticket.status,
      },
    });

    return msg;
  }
}

@ApiTags('Customer Portal (External Isolated B2B Portal & Admin Token Management)')
@Controller('portal')
export class PortalController {
  constructor(private readonly portalService: PortalService) {}

  // --- Staff Admin Endpoints (Protected by RBAC JWT) ---

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('portal:manage')
  @Get('admin/tokens')
  listTokens(@Query('customerId') customerId?: string) {
    return this.portalService.listPortalTokens(customerId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('portal:manage')
  @Post('admin/tokens')
  @ApiOperation({ summary: 'Issue scoped SHA-256 hashed Customer Portal access token' })
  issueToken(@Body() body: IssuePortalTokenDto, @CurrentUser() user: AuthenticatedUser) {
    return this.portalService.issuePortalAccessToken(body, user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('portal:manage')
  @Post('admin/tokens/:id/revoke')
  revokeToken(@Param('id') id: string) {
    return this.portalService.revokePortalToken(id);
  }

  // --- External Customer Portal Endpoints (Guarded by x-portal-token) ---

  @Public()
  @Get('me')
  @ApiOperation({ summary: 'Isolated Customer Portal overview (zero internal notes or cross-tenant leakage)' })
  getOverview(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Ip() ip: string,
  ) {
    return this.portalService.getPortalDashboard(portalToken, ip);
  }

  @Public()
  @Get('documents/:id/download')
  @ApiOperation({ summary: 'Download a customer-shared portal document scoped by x-portal-token' })
  async downloadPortalDocument(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { doc, fullPath } = await this.portalService.resolvePortalDocumentDownload(portalToken, id);
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${path.basename(doc.filename).replace(/["\r\n]/g, '')}"`,
    );
    const stream = fs.createReadStream(fullPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ success: false, data: null, error: { code: 'HTTP_500', message: 'Failed to stream portal document' } });
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  }

  @Public()
  @Get('quotations/:id/pdf')
  async downloadPortalQuotationPdf(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.portalService.resolvePortalQuotationPdf(portalToken, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filename)}"`);
    res.send(buffer);
  }

  @Public()
  @Get('invoices/:id/pdf')
  async downloadPortalInvoicePdf(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.portalService.resolvePortalInvoicePdf(portalToken, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filename)}"`);
    res.send(buffer);
  }

  @Public()
  @Get('payments/:id/receipt-pdf')
  async downloadPortalReceiptPdf(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.portalService.resolvePortalPaymentReceiptPdf(portalToken, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filename)}"`);
    res.send(buffer);
  }

  @Public()
  @Get('certificates/:id/pdf')
  async downloadPortalCertificatePdf(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const { certificateNumber, pdfBuffer } = await this.portalService.resolvePortalCertificatePdf(portalToken, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(certificateNumber)}.pdf"`);
    res.send(pdfBuffer);
  }

  @Public()
  @Patch('me')
  updateProfile(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: UpdatePortalProfileDto,
  ) {
    return this.portalService.updatePermittedCustomerInfo(portalToken, body);
  }

  @Public()
  @Post('appointments')
  requestAppointment(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: PortalAppointmentRequestDto,
  ) {
    return this.portalService.submitPortalAppointmentRequest(portalToken, body);
  }

  @Public()
  @Post('tickets')
  submitTicket(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Body() body: PortalSupportTicketDto,
  ) {
    return this.portalService.submitPortalSupportTicket(portalToken, body);
  }

  @Public()
  @Post('tickets/:id/messages')
  replyTicket(
    @Headers('x-portal-token') portalToken: string | undefined,
    @Param('id') id: string,
    @Body() body: PortalTicketReplyDto,
  ) {
    return this.portalService.replyPortalSupportTicket(portalToken, id, body.content);
  }
}

@Module({
  imports: [SupportModule, LifecycleModule, FinanceModule, TrainingModule],
  controllers: [PortalController],
  providers: [PortalService],
  exports: [PortalService],
})
export class PortalModule {}
