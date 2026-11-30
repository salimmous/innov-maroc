process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://salim@localhost:5432/innov_maroc_os_test?schema=public';
process.env.REDIS_ENABLED = 'false';
process.env.JWT_ACCESS_SECRET = 'e2e-test-jwt-access-secret-innov-maroc-2026';
process.env.ENCRYPTION_MASTER_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.WEBSITE_WEBHOOK_SECRET = 'e2e-website-webhook-secret';
process.env.META_APP_SECRET = 'e2e-meta-app-secret-2026';
process.env.OPENAI_API_KEY = '';
process.env.GEMINI_API_KEY = '';
process.env.WHATSAPP_ACCESS_TOKEN = '';
process.env.SMTP_HOST = '';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { runSeed } from '../prisma/seed';

describe('INNOV MAROC OS - Enterprise Hardening & Regression E2E Suite', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ownerToken = '';
  let marketingToken = '';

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
      data: { mfaEnabled: false, mfaSecretEncrypted: null, mfaLastUsedStep: null },
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@innov-maroc.com',
        password: process.env.INITIAL_ADMIN_PASSWORD || 'InnovMaroc2026!',
      })
      .expect(201);
    ownerToken = loginRes.body.data.accessToken;

    await request(app.getHttpServer())
      .post('/api/v1/team/employees')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'marketing.guard@innov-maroc.com',
        password: 'MarketingPassword!2026',
        firstName: 'Salma',
        lastName: 'Marketing',
        jobPosition: 'Responsable Marketing',
        roleCode: 'MARKETING',
      })
      .expect(201);

    const mktLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'marketing.guard@innov-maroc.com',
        password: 'MarketingPassword!2026',
      })
      .expect(201);
    marketingToken = mktLogin.body.data.accessToken;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('1. Revokes existing Bearer JWTs immediately when password is changed (tokenVersion bump)', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/team/employees')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'revoke.check@innov-maroc.com',
        password: 'InitialPass!2026',
        firstName: 'Youssef',
        lastName: 'Security',
        jobPosition: 'Conseiller Commercial',
        roleCode: 'COMMERCIAL',
      })
      .expect(201);

    const loginBefore = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'revoke.check@innov-maroc.com',
        password: 'InitialPass!2026',
      })
      .expect(201);
    const oldToken = loginBefore.body.data.accessToken;

    await request(app.getHttpServer())
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${oldToken}`)
      .send({
        currentPassword: 'InitialPass!2026',
        newPassword: 'UpdatedPass!2026Strong',
      })
      .expect(201);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldToken}`)
      .expect(401);
  });

  it('2. Enforces AI Domain RBAC and blocks unauthorized agent execution & orchestration', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/ai/workforce/execute')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        agentSlug: 'customer-experience-agent',
        actionKey: 'classify_message',
        inputText: 'Inspect private customer inbox messages',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/ai/orchestrate')
      .set('Authorization', `Bearer ${marketingToken}`)
      .send({
        task: 'Verifier le paiement et le solde de la facture client',
        payload: { invoiceRef: 'FAC-2026-0001' },
      })
      .expect(403);
  });

  it('3. Excludes legacy n8n integrations and enforces fail-closed Meta WhatsApp HMAC verification', async () => {
    const integrations = await request(app.getHttpServer())
      .get('/api/v1/integrations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const adapterKeys = (integrations.body.data || []).map((a: any) => a.adapterKey);
    expect(adapterKeys).not.toContain('N8N_AUTOMATION');

    const waPayload = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: 'wamid.hmac.e2e.1',
                    from: '212661998877',
                    text: { body: 'Salam, je souhaite des informations CSF' },
                  },
                ],
                contacts: [{ profile: { name: 'Karim Test' } }],
              },
            },
          ],
        },
      ],
    };
    const rawJson = JSON.stringify(waPayload);
    const validSig =
      'sha256=' +
      createHmac('sha256', 'e2e-meta-app-secret-2026').update(rawJson).digest('hex');

    await request(app.getHttpServer())
      .post('/api/v1/integrations/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .send(rawJson)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/integrations/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', validSig)
      .send(rawJson)
      .expect(200);
  });

  it('4. Neutralizes CSV formula injection in CRM lead export & applies Law 09-08 staff opt-out', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/crm/leads')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: '=HYPERLINK("https://evil.example","Click")',
        companyName: '+cmd|calc!A0',
        email: 'csv.guard@client-test.ma',
      })
      .expect(201);

    const exported = await request(app.getHttpServer())
      .get('/api/v1/crm/leads/export-csv')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const csv: string = exported.body.data.csv;
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+cmd");

    const optOut = await request(app.getHttpServer())
      .post('/api/v1/lifecycle/suppression/staff-opt-out')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'csv.guard@client-test.ma',
        scope: 'COMMERCIAL_AND_MARKETING',
        reason: 'CNDP Law 09-08 formal opposition test',
      })
      .expect(201);
    expect(optOut.body.data.marketingStopped).toBe(true);
    expect(optOut.body.data.suppressionRecord.scope).toBe('COMMERCIAL_AND_MARKETING');
  });

  it('5. Processes Payment Verification & Partial Refund while updating Invoice Balance Atomically', async () => {
    const leadRes = await request(app.getHttpServer())
      .post('/api/v1/crm/leads')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Audit Finance SARL',
        companyName: 'Audit Finance SARL',
        email: 'compta@audit-finance.ma',
      })
      .expect(201);

    const convRes = await request(app.getHttpServer())
      .post(`/api/v1/crm/leads/${leadRes.body.data.lead.id}/convert`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(201);

    const inv = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: convRes.body.data.customer.id,
        items: [{ description: 'Formation Audit Interne', quantity: 1, unitPriceMad: 10000 }],
      })
      .expect(201);
    const invoiceId = inv.body.data.id;
    expect(Number(inv.body.data.totalTtc)).toBe(12000);

    const pay = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        invoiceId,
        amountMad: 12000,
        paymentMethod: 'BANK_TRANSFER',
        transactionRef: 'VIR-REFUND-E2E-1',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/finance/payments/${pay.body.data.id}/verify`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ approve: true })
      .expect(201);

    const refund = await request(app.getHttpServer())
      .post(`/api/v1/finance/payments/${pay.body.data.id}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        amountMad: 4000,
        reason: 'Avoir partiel annulation 2 participants',
      })
      .expect(201);

    expect(Number(refund.body.data.refundedAmountMad)).toBe(4000);
    expect(Number(refund.body.data.invoice.balanceDueMad)).toBe(4000);
    expect(refund.body.data.invoice.status).toBe('PARTIALLY_PAID');
  });

  it('6. Persists automation workflow version snapshots, rejects WAITING_APPROVAL executions, and blocks replay', async () => {
    const wfRes = await request(app.getHttpServer())
      .post('/api/v1/automations/workflows')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Hardening Approval Gate Workflow',
        triggerType: 'INVOICE_OVERDUE',
        requiresApproval: true,
        approvalRoleCode: 'COMPANY_OWNER',
        conditions: [{ field: 'balanceDueMad', operator: 'gt', value: 1000 }],
        actions: [{ type: 'NOTIFY_MANAGER', title: 'Validation direction requise' }],
      })
      .expect(201);
    const workflowId = wfRes.body.data.id;

    const versionsRes = await request(app.getHttpServer())
      .get(`/api/v1/automations/workflows/${workflowId}/versions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(versionsRes.body.data.length).toBeGreaterThanOrEqual(1);

    const trig = await request(app.getHttpServer())
      .post('/api/v1/automations/trigger')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        triggerType: 'INVOICE_OVERDUE',
        eventKey: `reject-gate-${Date.now()}`,
        payload: { balanceDueMad: 9500 },
      })
      .expect(201);
    const matched = (trig.body.data || []).find(
      (item: any) => item.execution?.workflowId === workflowId,
    );
    expect(matched).toBeDefined();
    const execId = matched.execution.id;
    expect(matched.execution.status).toBe('WAITING_APPROVAL');

    await request(app.getHttpServer())
      .post(`/api/v1/automations/executions/${execId}/pause`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);

    const rejected = await request(app.getHttpServer())
      .post(`/api/v1/automations/executions/${execId}/reject`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Echeance reportee avec accord direction' })
      .expect(201);
    expect(rejected.body.data.status).toBe('REJECTED');

    await request(app.getHttpServer())
      .post(`/api/v1/automations/executions/${execId}/replay`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);
  });
});
