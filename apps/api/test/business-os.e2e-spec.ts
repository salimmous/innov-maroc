process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://salim@localhost:5432/innov_maroc_os_test?schema=public';
process.env.REDIS_ENABLED = 'false';
process.env.JWT_ACCESS_SECRET = 'e2e-test-jwt-access-secret-innov-maroc-2026';
process.env.ENCRYPTION_MASTER_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.WEBSITE_WEBHOOK_SECRET = 'e2e-website-webhook-secret';
process.env.OPENAI_API_KEY = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.SMTP_HOST = '';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { CryptoService } from '../src/common/crypto/crypto.service';
import { runSeed } from '../prisma/seed';

describe('INNOV MAROC Business OS - Full Enterprise E2E Suite', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let crypto: CryptoService;
  let ownerToken = '';
  let employeeToken = '';
  let commercialToken = '';

  beforeAll(async () => {
    await runSeed();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    crypto = app.get(CryptoService);

    await prisma.operationalAlertResolution.deleteMany();
    await prisma.dataPrivacyRequest.deleteMany();
    await prisma.supportTicketMessage.deleteMany();
    await prisma.supportTicket.deleteMany();
    await prisma.portalAccessToken.deleteMany();
    await prisma.contract.deleteMany();
    await prisma.employeeAttendance.deleteMany();
    await prisma.internalApprovalRequest.deleteMany();
    await prisma.notification.deleteMany();
    await prisma.customerTimelineEvent.deleteMany();
    await prisma.customerActivity.deleteMany();
    await prisma.followUpTask.deleteMany();
    await prisma.appointment.deleteMany();
    await prisma.appointmentRequest.deleteMany();
    await prisma.messageAttachment.deleteMany();
    await prisma.communicationMessage.deleteMany();
    await prisma.communicationThread.deleteMany();
    await prisma.acquisitionEvent.deleteMany();
    await prisma.consentRecord.deleteMany();
    await prisma.leadInterest.deleteMany();
    await prisma.suppressionRecord.deleteMany();
    await prisma.duplicateCandidate.deleteMany();
    await prisma.customerIdentityPoint.deleteMany();
    await prisma.customerPreference.deleteMany();
    await prisma.employeeAssignment.deleteMany();
    await prisma.customerIdentity.deleteMany();
    await prisma.aiApproval.deleteMany();
    await prisma.automationEvent.deleteMany();
    await prisma.activity.deleteMany();
    await prisma.task.deleteMany();
    await prisma.project.deleteMany();
    await prisma.expense.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.invoiceItem.deleteMany();
    await prisma.invoice.deleteMany();
    await prisma.quotationItem.deleteMany();
    await prisma.quotation.deleteMany();
    await prisma.certificate.deleteMany();
    await prisma.attendanceRecord.deleteMany();
    await prisma.trainingEvaluation.deleteMany();
    await prisma.registration.deleteMany();
    await prisma.trainingSession.deleteMany();
    await prisma.trainer.deleteMany();
    await prisma.emailMessage.deleteMany();
    await prisma.emailThread.deleteMany();
    await prisma.whatsappMessage.deleteMany();
    await prisma.whatsappConversation.deleteMany();
    await prisma.automationExecution.deleteMany();
    await prisma.integrationEvent.deleteMany();
    await prisma.campaignRecipient.deleteMany();
    await prisma.campaign.deleteMany();
    await prisma.suppressionEntry.deleteMany();
    await prisma.documentAccessLog.deleteMany();
    await prisma.document.deleteMany();
    await prisma.deal.deleteMany();
    await prisma.opportunity.deleteMany();
    await prisma.lead.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.contact.deleteMany();
    await prisma.company.deleteMany();
    await prisma.employee.deleteMany({
      where: { user: { email: { not: 'admin@innov-maroc.com' } } },
    });
    await prisma.user.deleteMany({
      where: { email: { not: 'admin@innov-maroc.com' } },
    });
    await prisma.user.updateMany({
      where: { email: 'admin@innov-maroc.com' },
      data: { mfaEnabled: false, mfaSecretEncrypted: null },
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('1. Health & Verified INNOV MAROC Catalogue (3 Poles, 46 Categories, 1150 Programmes)', async () => {
    const healthRes = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);
    expect(healthRes.body.success).toBe(true);
    expect(healthRes.body.data.database).toBe('connected');

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@innov-maroc.com', password: process.env.INITIAL_ADMIN_PASSWORD || 'InnovMaroc2026!' })
      .expect(201);

    expect(loginRes.body.data.accessToken).toBeDefined();
    ownerToken = loginRes.body.data.accessToken;

    const taxRes = await request(app.getHttpServer())
      .get('/api/v1/training/taxonomy')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(taxRes.body.data).toHaveLength(3);
    const totalCats = taxRes.body.data.reduce(
      (sum: number, p: any) => sum + p.categories.length,
      0,
    );
    expect(totalCats).toBe(46);

    const progRes = await request(app.getHttpServer())
      .get('/api/v1/training/programmes?page=1&pageSize=10')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(progRes.body.meta.total).toBeGreaterThanOrEqual(1100);
  });

  it('2. MFA TOTP Setup, Enforcement & Refresh Rotation', async () => {
    const mfaSetup = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    const secret = mfaSetup.body.data.secret;
    const validCode = crypto.generateTotpCode(secret);

    await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ code: validCode })
      .expect(201);

    const challengeLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@innov-maroc.com', password: process.env.INITIAL_ADMIN_PASSWORD || 'InnovMaroc2026!' })
      .expect(201);

    expect(challengeLogin.body.data.mfaRequired).toBe(true);
    expect(challengeLogin.body.data.accessToken).toBeNull();

    const fullLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@innov-maroc.com',
        password: process.env.INITIAL_ADMIN_PASSWORD || 'InnovMaroc2026!',
        totpCode: crypto.generateTotpCode(secret),
      })
      .expect(201);

    expect(fullLogin.body.data.accessToken).toBeTruthy();
    ownerToken = fullLogin.body.data.accessToken;

    const rotated = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: fullLogin.body.data.refreshToken })
      .expect(201);
    expect(rotated.body.data.accessToken).toBeTruthy();

    await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/disable')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ code: crypto.generateTotpCode(secret) })
      .expect(201);
  });

  it('3. Fine-Grained RBAC Permission Enforcement (Employee & Commercial Isolation)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/team/employees')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        firstName: 'Salma',
        lastName: 'Staff',
        email: 'employee.e2e@innov-maroc.com',
        password: 'StaffPassword2026!',
        jobPosition: 'Assistante Administrative',
        roleCode: 'EMPLOYEE',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/team/employees')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        firstName: 'Youssef',
        lastName: 'Advisor',
        email: 'commercial.e2e@innov-maroc.com',
        password: 'CommPassword2026!',
        jobPosition: 'Conseiller Formation',
        roleCode: 'COMMERCIAL',
      })
      .expect(201);

    const empLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'employee.e2e@innov-maroc.com', password: 'StaffPassword2026!' })
      .expect(201);
    employeeToken = empLogin.body.data.accessToken;

    const commLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'commercial.e2e@innov-maroc.com', password: 'CommPassword2026!' })
      .expect(201);
    commercialToken = commLogin.body.data.accessToken;

    await request(app.getHttpServer())
      .get('/api/v1/finance/overview')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/settings')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/tasks')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(200);
  });

  it('4. CRM Lifecycle: Duplicate Detection, Lead Merge, Conversion & Unified 360 Customer', async () => {
    const lead1 = await request(app.getHttpServer())
      .post('/api/v1/crm/leads')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        fullName: 'Nadia Bennani',
        email: 'n.bennani@atlas-industrie.ma',
        phone: '0661778899',
        companyName: 'Atlas Industrie Maroc',
        city: 'Casablanca',
        requestedFormat: 'IN_COMPANY',
        participantCount: 10,
        csfInterest: true,
        estimatedValueMad: 28000,
      })
      .expect(201);

    expect(lead1.body.data.duplicatesDetected).toBe(0);
    const primaryId = lead1.body.data.lead.id;

    const lead2 = await request(app.getHttpServer())
      .post('/api/v1/crm/leads')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        fullName: 'Nadia Bennani DRH',
        email: 'n.bennani@atlas-industrie.ma',
        summaryNotes: 'Relance complementaire pour module QHSE',
      })
      .expect(201);

    expect(lead2.body.data.duplicatesDetected).toBe(1);
    const secondaryId = lead2.body.data.lead.id;

    const merged = await request(app.getHttpServer())
      .post(`/api/v1/crm/leads/${primaryId}/merge`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ secondaryLeadId: secondaryId })
      .expect(201);

    expect(merged.body.data.summaryNotes).toContain('QHSE');

    const converted = await request(app.getHttpServer())
      .post(`/api/v1/crm/leads/${primaryId}/convert`)
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({ amountMad: 28000 })
      .expect(201);

    const customerId = converted.body.data.customer.id;
    const profile360 = await request(app.getHttpServer())
      .get(`/api/v1/crm/customers/${customerId}`)
      .set('Authorization', `Bearer ${commercialToken}`)
      .expect(200);

    expect(profile360.body.data.leads.length).toBeGreaterThanOrEqual(1);
    expect(profile360.body.data.opportunities).toHaveLength(1);
  });

  it('5. Training ERP: Trainer Conflict Guard, Automatic Waitlist & Certificate Issuance', async () => {
    const progs = await request(app.getHttpServer())
      .get('/api/v1/training/programmes?pageSize=2')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const programmeId = progs.body.data[0].id;

    const trainerRes = await request(app.getHttpServer())
      .post('/api/v1/training/trainers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        firstName: 'Driss',
        lastName: 'El Fassi',
        email: 'd.elfassi@expert-innov.ma',
        dailyRateMad: 4500,
      })
      .expect(201);
    const trainerId = trainerRes.body.data.id;

    const sessionRes = await request(app.getHttpServer())
      .post('/api/v1/training/sessions')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        programmeId,
        trainerId,
        startDate: '2026-12-15',
        endDate: '2026-12-17',
        capacity: 1,
      })
      .expect(201);
    const sessionId = sessionRes.body.data.id;

    await request(app.getHttpServer())
      .post('/api/v1/training/sessions')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        programmeId,
        trainerId,
        startDate: '2026-12-16',
        endDate: '2026-12-18',
        capacity: 10,
      })
      .expect(400);

    const reg1 = await request(app.getHttpServer())
      .post('/api/v1/training/registrations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sessionId,
        firstName: 'Amine',
        lastName: 'Tazi',
        email: 'a.tazi@atlas-industrie.ma',
      })
      .expect(201);
    expect(reg1.body.data.status).toBe('CONFIRMED');

    const reg2 = await request(app.getHttpServer())
      .post('/api/v1/training/registrations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sessionId,
        firstName: 'Kenza',
        lastName: 'Alami',
        email: 'k.alami@atlas-industrie.ma',
      })
      .expect(201);
    expect(reg2.body.data.status).toBe('WAITLISTED');

    await request(app.getHttpServer())
      .post('/api/v1/training/attendance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        registrationId: reg1.body.data.id,
        attendanceDate: '2026-12-15',
        morningState: 'PRESENT',
        afternoonState: 'PRESENT',
        hoursAttended: 7,
      })
      .expect(201);

    const cert = await request(app.getHttpServer())
      .post(`/api/v1/training/registrations/${reg1.body.data.id}/certificate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(cert.body.data.certificateNumber).toMatch(/^CERT-/);
    expect(cert.body.data.verificationCode).toMatch(/^IM-/);
  });

  it('6. Finance Governance: Quotation Lifecycle, Direct Invoices, PDFs, Verification Queue, Reconciliation & Analytics', async () => {
    const customers = await request(app.getHttpServer())
      .get('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const customerId = customers.body.data[0].id;

    const progs = await request(app.getHttpServer())
      .get('/api/v1/training/programmes?pageSize=2')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const programmeId = progs.body.data[0].id;

    // 6.1 Draft -> Pending Approval -> Approve -> Sent -> Accepted -> PDF -> Convert to Invoice
    const quoteRes = await request(app.getHttpServer())
      .post('/api/v1/finance/quotations')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        customerId,
        relatedProgrammeId: programmeId,
        saveAsDraft: true,
        csfMention: true,
        items: [
          {
            programmeId,
            description: 'Formation Intra Management Achats',
            quantity: 1,
            unitPriceMad: 20000,
          },
        ],
      })
      .expect(201);

    const quoteId = quoteRes.body.data.id;
    expect(quoteRes.body.data.status).toBe('DRAFT');
    expect(Number(quoteRes.body.data.totalTtc)).toBe(24000);

    await request(app.getHttpServer())
      .patch(`/api/v1/finance/quotations/${quoteId}/status`)
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({ status: 'PENDING_APPROVAL' })
      .expect(200);

    // Commercial user cannot approve quotation without finance:approve
    await request(app.getHttpServer())
      .post(`/api/v1/finance/quotations/${quoteId}/approve`)
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({ markSent: false })
      .expect(403);

    // Unapproved quotation cannot convert to invoice
    await request(app.getHttpServer())
      .post(`/api/v1/finance/quotations/${quoteId}/convert-to-invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/finance/quotations/${quoteId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ markSent: false })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/finance/quotations/${quoteId}/status`)
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({ status: 'SENT' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/finance/quotations/${quoteId}/status`)
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({ status: 'ACCEPTED' })
      .expect(200);

    const quotePdf = await request(app.getHttpServer())
      .get(`/api/v1/finance/quotations/${quoteId}/pdf`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(quotePdf.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(quotePdf.body).toString('utf8')).toContain('%PDF-1.4');

    const invRes = await request(app.getHttpServer())
      .post(`/api/v1/finance/quotations/${quoteId}/convert-to-invoice`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ dueInDays: 30, paymentTerms: '30 jours date de facture' })
      .expect(201);

    const invoiceId = invRes.body.data.id;
    expect(invRes.body.data.status).toBe('ISSUED');
    expect(invRes.body.data.paymentTerms).toBe('30 jours date de facture');

    const convertedQuoteList = await request(app.getHttpServer())
      .get(`/api/v1/finance/quotations?status=CONVERTED&search=${quoteRes.body.data.reference}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(convertedQuoteList.body.data).toHaveLength(1);

    // Block manual status mutation to PAID without verified payments
    await request(app.getHttpServer())
      .patch(`/api/v1/finance/invoices/${invoiceId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'PAID' })
      .expect(400);

    const invPdf = await request(app.getHttpServer())
      .get(`/api/v1/finance/invoices/${invoiceId}/pdf`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(invPdf.headers['content-type']).toContain('application/pdf');

    // 6.2 Strict Payment Verification Queue (unverified payments NEVER settle invoice)
    const pay1 = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        invoiceId,
        amountMad: 10000,
        paymentMethod: 'BANK_TRANSFER',
        transactionRef: 'VIR-ATTIJARI-001',
      })
      .expect(201);

    expect(pay1.body.data.verificationStatus).toBe('PENDING_VERIFICATION');
    expect(pay1.body.data.receiptNumber).toBeNull();

    // Receipt PDF and Bank Reconciliation blocked while unverified
    await request(app.getHttpServer())
      .get(`/api/v1/finance/payments/${pay1.body.data.id}/receipt-pdf`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/finance/payments/${pay1.body.data.id}/reconcile`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ bankStatementRef: 'REL- premature' })
      .expect(400);

    const afterUnverified = await request(app.getHttpServer())
      .get('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(afterUnverified.body.data[0].status).toBe('ISSUED');
    expect(Number(afterUnverified.body.data[0].paidAmountMad)).toBe(0);

    // Verify partial payment 1 -> PARTIALLY_PAID + official receipt
    const verified1 = await request(app.getHttpServer())
      .post(`/api/v1/finance/payments/${pay1.body.data.id}/verify`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ approve: true })
      .expect(201);
    expect(verified1.body.data.receiptNumber).toMatch(/^REC-/);
    expect(verified1.body.data.invoice.status).toBe('PARTIALLY_PAID');
    expect(Number(verified1.body.data.invoice.balanceDueMad)).toBe(14000);

    // Reject an unsubstantiated payment -> balanceDueMad stays 14000
    const rejectedPay = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({ invoiceId, amountMad: 5000, paymentMethod: 'CHECK', transactionRef: 'CHQ-INVALID' })
      .expect(201);

    const rejectedRes = await request(app.getHttpServer())
      .post(`/api/v1/finance/payments/${rejectedPay.body.data.id}/verify`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ approve: false, rejectionReason: 'Cheque non conforme' })
      .expect(201);
    expect(rejectedRes.body.data.verificationStatus).toBe('REJECTED');
    expect(Number(rejectedRes.body.data.invoice.balanceDueMad)).toBe(14000);

    // Verify remaining 14000 MAD -> PAID + Receipt PDF + Bank Reconciliation
    const pay2 = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        invoiceId,
        amountMad: 14000,
        paymentMethod: 'BANK_TRANSFER',
        transactionRef: 'VIR-ATTIJARI-002',
      })
      .expect(201);

    const verified2 = await request(app.getHttpServer())
      .post(`/api/v1/finance/payments/${pay2.body.data.id}/verify`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ approve: true })
      .expect(201);
    expect(verified2.body.data.invoice.status).toBe('PAID');
    expect(Number(verified2.body.data.invoice.balanceDueMad)).toBe(0);

    const receiptPdf = await request(app.getHttpServer())
      .get(`/api/v1/finance/payments/${pay2.body.data.id}/receipt-pdf`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(receiptPdf.headers['content-type']).toContain('application/pdf');

    const reconciled = await request(app.getHttpServer())
      .post(`/api/v1/finance/payments/${pay2.body.data.id}/reconcile`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ bankStatementRef: 'REL-ATTIJARI-2026-11-L09' })
      .expect(201);
    expect(reconciled.body.data.reconciled).toBe(true);
    expect(reconciled.body.data.bankStatementRef).toBe('REL-ATTIJARI-2026-11-L09');

    // 6.3 Direct Invoice Creation, Expenses & Executive Overview Analytics
    const directInv = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId,
        relatedProgrammeId: programmeId,
        paymentTermsDays: 15,
        paymentTerms: '15 jours date de facture',
        discountAmount: 1000,
        items: [{ programmeId, description: 'Conseil Ingenierie Formation', quantity: 1, unitPriceMad: 11000 }],
      })
      .expect(201);
    expect(Number(directInv.body.data.totalTtc)).toBe(12000);

    const expRes = await request(app.getHttpServer())
      .post('/api/v1/finance/expenses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'TRAINER_FEES',
        vendorName: 'Cabinet Expert Casablanca',
        description: 'Honoraires animation session intra 3j',
        amountHt: 5000,
        taxRatePercent: 20,
        status: 'PAID',
        relatedProgrammeId: programmeId,
      })
      .expect(201);
    expect(expRes.body.data.reference).toMatch(/^EXP-/);
    expect(Number(expRes.body.data.totalTtc)).toBe(6000);

    const overviewRes = await request(app.getHttpServer())
      .get('/api/v1/finance/overview')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const ov = overviewRes.body.data;
    expect(ov.verifiedRevenueMad).toBe(24000);
    expect(ov.outstandingBalanceMad).toBe(12000);
    expect(ov.totalExpensesMad).toBe(6000);
    expect(ov.cashFlow.netCashFlowMad).toBe(18000);
    expect(ov.revenueEvolution).toHaveLength(6);
    expect(ov.revenueByCategory.length).toBeGreaterThanOrEqual(1);
    expect(ov.revenueByCustomer[0].invoicedMad).toBe(36000);
    expect(ov.revenueByProgramme.length).toBeGreaterThanOrEqual(1);
    expect(ov.financialTimeline.length).toBeGreaterThanOrEqual(4);
  });

  it('7. Communications, Multilingual AI Agents & Unconfigured Provider Guardrails', async () => {
    const emailIngest = await request(app.getHttpServer())
      .post('/api/v1/communications/outlook/ingest')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        graphMessageId: 'graph-msg-e2e-001',
        fromEmail: 'achats@groupe-maroc.ma',
        fromName: 'Karim Mansouri',
        subject: 'Demande de devis Audit Achat ACL05',
        bodyText: 'Bonjour, merci de nous transmettre un devis pour 6 personnes sur Audit Achat.',
      })
      .expect(201);

    expect(emailIngest.body.data.aiAnalysis.intent).toBe('QUOTE_REQUEST');
    const draftId = emailIngest.body.data.aiDraftMessageId;

    await request(app.getHttpServer())
      .post(`/api/v1/communications/outlook/drafts/${draftId}/approve`)
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({ bodyText: 'Proposition ferme a 18 000 MAD HT.' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/communications/outlook/drafts/${draftId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ bodyText: 'Bonjour, merci de confirmer le format souhaite.' })
      .expect(201);

    const waIngest = await request(app.getHttpServer())
      .post('/api/v1/communications/whatsapp/ingest')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        waMessageId: 'wamid-e2e-darija-001',
        waPhone: '+212662112233',
        profileName: 'Mehdi',
        content: 'Salam afak bghit formation Froid Industriel ch7al?',
      })
      .expect(201);

    expect(waIngest.body.data.aiAnalysis.detectedLanguage).toBe('DARIJA');

    await request(app.getHttpServer())
      .post(`/api/v1/communications/whatsapp/conversations/${waIngest.body.data.conversationId}/send`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ content: 'Salam Mehdi, mrhba bik.' })
      .expect(400);
  });

  it('8. Webhooks, Automation Idempotency, Approval Gates & Dead-Letter Failure Handling', async () => {
    const webPayload = {
      submissionId: 'web-sub-e2e-9001',
      fullName: 'Hajar Chraibi',
      email: 'h.chraibi@logistique-casa.ma',
      phone: '+212663445566',
      companyName: 'Logistique Casa SA',
      programmeCode: 'ACL02',
      participantCount: 8,
      csfInterest: true,
      message: 'Demande de session intra',
    };

    await request(app.getHttpServer())
      .post('/api/v1/integrations/webhooks/website')
      .set('x-innov-signature', 'invalid-hmac')
      .send(webPayload)
      .expect(401);

    const validSig = createHmac('sha256', 'e2e-website-webhook-secret')
      .update(JSON.stringify(webPayload))
      .digest('hex');

    const firstHook = await request(app.getHttpServer())
      .post('/api/v1/integrations/webhooks/website')
      .set('x-innov-signature', validSig)
      .send(webPayload)
      .expect(200);
    expect(firstHook.body.data.deduplicated).toBe(false);

    const duplicateHook = await request(app.getHttpServer())
      .post('/api/v1/integrations/webhooks/website')
      .set('x-innov-signature', validSig)
      .send(webPayload)
      .expect(200);
    expect(duplicateHook.body.data.deduplicated).toBe(true);

    const overdueTrigger = await request(app.getHttpServer())
      .post('/api/v1/automations/trigger')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        triggerType: 'INVOICE_OVERDUE',
        eventKey: 'inv-overdue-e2e-1',
        payload: { balanceDueMad: 12000 },
      })
      .expect(201);

    const gatedExec = overdueTrigger.body.data[0].execution;
    expect(gatedExec.status).toBe('WAITING_APPROVAL');

    const resumed = await request(app.getHttpServer())
      .post(`/api/v1/automations/executions/${gatedExec.id}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(resumed.body.data.status).toBe('COMPLETED');

    const dlqTrigger = await request(app.getHttpServer())
      .post('/api/v1/automations/trigger')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        triggerType: 'NEW_WEBSITE_LEAD',
        eventKey: 'dlq-failure-e2e-1',
        payload: { email: 'fail@test.ma', isDuplicate: false, simulateFailure: true },
      })
      .expect(201);
    expect(dlqTrigger.body.data[0].execution.status).toBe('DEAD_LETTER');
  });

  it('9. Marketing Consent Unsubscribe, Document Vault RBAC, Exports & Backup', async () => {
    const contactRes = await request(app.getHttpServer())
      .post('/api/v1/crm/contacts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        firstName: 'Sanaa',
        lastName: 'Idrissi',
        email: 'sanaa.optin@client.ma',
        city: 'Casablanca',
        marketingConsent: true,
      })
      .expect(201);
    expect(contactRes.body.data.marketingConsent).toBe(true);

    const campRes = await request(app.getHttpServer())
      .post('/api/v1/marketing/campaigns')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Campagne E2E Casablanca',
        subject: 'Sessions CSF INNOV MAROC',
      })
      .expect(201);
    expect(campRes.body.data.totalRecipients).toBeGreaterThanOrEqual(1);

    const recipient = await prisma.campaignRecipient.findFirstOrThrow({
      where: { campaignId: campRes.body.data.id },
    });

    await request(app.getHttpServer())
      .post(`/api/v1/marketing/unsubscribe/${recipient.unsubscribeToken}`)
      .expect(201);

    const updatedContact = await prisma.contact.findUniqueOrThrow({
      where: { id: contactRes.body.data.id },
    });
    expect(updatedContact.marketingConsent).toBe(false);

    const uploadRes = await request(app.getHttpServer())
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('title', 'Facture Confidentielle Test')
      .field('category', 'INVOICE_PDF')
      .attach('file', Buffer.from('%PDF-1.4 confidential invoice'), {
        filename: 'facture.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const docId = uploadRes.body.data.id;

    await request(app.getHttpServer())
      .get(`/api/v1/documents/${docId}/download`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);

    const pdfExport = await request(app.getHttpServer())
      .get('/api/v1/reports/export?domain=finance&format=pdf')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(pdfExport.headers['content-type']).toContain('application/pdf');

    const backupRes = await request(app.getHttpServer())
      .post('/api/v1/settings/backups')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(backupRes.body.data.filename).toContain('innov-maroc-backup-');
  });

  it('10. CEO Command Center, Intelligent Operations Escalation, Customer 360 AI Summary, Calls & Training Registries', async () => {
    const customers = await request(app.getHttpServer())
      .get('/api/v1/crm/customers')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const customerId = customers.body.data[0].id;

    // 10.1 Create Opportunity & Log Client Call with Follow-up Task
    const oppRes = await request(app.getHttpServer())
      .post('/api/v1/crm/opportunities')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        customerId,
        title: 'Plan de formation Intra-Entreprise 2026',
        amountMad: 45000,
        probability: 75,
        csfDossier: true,
      })
      .expect(201);
    expect(oppRes.body.data.reference).toMatch(/^OPP-/);

    const callRes = await request(app.getHttpServer())
      .post('/api/v1/crm/calls')
      .set('Authorization', `Bearer ${commercialToken}`)
      .send({
        activityType: 'CALL',
        customerId,
        summary: 'Appel de cadrage DRH Casablanca',
        details: 'Confirmation des dates intra et dossier CSF.',
        nextFollowUpDate: '2026-12-20',
      })
      .expect(201);
    expect(callRes.body.data.type).toBe('CALL');

    const callsList = await request(app.getHttpServer())
      .get('/api/v1/crm/calls')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(callsList.body.data.length).toBeGreaterThanOrEqual(1);

    // 10.2 Customer 360 Factual AI Summary
    const c360 = await request(app.getHttpServer())
      .get(`/api/v1/crm/customers/${customerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(c360.body.data.aiExecutiveSummary).toContain(c360.body.data.customerCode);
    expect(c360.body.data.summaryMetrics.totalInvoicedMad).toBe(36000);
    expect(c360.body.data.summaryMetrics.verifiedPaidMad).toBe(24000);

    const refreshedSummary = await request(app.getHttpServer())
      .post(`/api/v1/crm/customers/${customerId}/ai-summary`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(refreshedSummary.body.data.summary).toContain('MAD');

    // 10.3 CEO Command Center Dashboard & Intelligent Operations Escalation
    const dashRes = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const dash = dashRes.body.data;
    expect(dash.rolePersona).toBe('CEO');
    expect(dash.overview.totalRevenueMad).toBe(24000);
    expect(dash.overview.outstandingPaymentsMad).toBe(12000);
    expect(dash.performance.departmentPerformance).toHaveLength(7);
    expect(dash.performance.salesPipeline.likelyOpportunities.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(dash.actionCenter)).toBe(true);
    expect(Array.isArray(dash.upcomingEvents)).toBe(true);

    const escalated = await request(app.getHttpServer())
      .post('/api/v1/reports/intelligent-ops/escalate')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Relancer facture ouverte Atlas Industrie',
        description: 'Escalade proactive depuis CEO Command Center',
        priority: 'HIGH',
        customerId,
        linkUrl: `/crm/customers/${customerId}`,
      })
      .expect(201);
    expect(escalated.body.data.title).toContain('Atlas Industrie');

    const ownerNotifs = await request(app.getHttpServer())
      .get('/api/v1/team/notifications')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(ownerNotifs.body.data.some((n: any) => n.type === 'EXECUTIVE_ESCALATION')).toBe(true);

    // 10.4 Training Operations Registries (Participants, Attendance, Certificates)
    const [regsRes, attRes, certsRes] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/v1/training/registrations')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/training/attendance')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get('/api/v1/training/certificates')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200),
    ]);
    expect(regsRes.body.data.length).toBeGreaterThanOrEqual(2);
    expect(attRes.body.data.length).toBeGreaterThanOrEqual(1);
    expect(certsRes.body.data.length).toBeGreaterThanOrEqual(1);
  });
});
