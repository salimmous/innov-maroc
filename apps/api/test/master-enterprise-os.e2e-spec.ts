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
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { runSeed } from '../prisma/seed';

describe('INNOV MAROC OS - Master Enterprise Operating System (Domains A-U & Security Isolation)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ownerToken = '';
  let employeeToken = '';
  let customerAId = '';
  let customerBId = '';
  let portalTokenA = '';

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
      data: { mfaEnabled: false, mfaSecretEncrypted: null },
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: 'admin@innov-maroc.com',
        password: process.env.INITIAL_ADMIN_PASSWORD || 'InnovMaroc2026!',
      })
      .expect(201);
    ownerToken = loginRes.body.data.accessToken;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('1. HR, Projects, Employee Attendance, Internal Approvals & RBAC Permission Isolation', async () => {
    const depts = await request(app.getHttpServer())
      .get('/api/v1/team/departments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const deptId = depts.body.data[0].id;

    // Provision standard EMPLOYEE user and verify RBAC isolation
    const empRes = await request(app.getHttpServer())
      .post('/api/v1/team/employees')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        firstName: 'Karim',
        lastName: 'Idrissi',
        email: 'karim.idrissi@innov-maroc.com',
        password: 'StaffPassword2026!',
        jobPosition: 'Coordinateur Logistique',
        roleCode: 'EMPLOYEE',
        departmentId: deptId,
      })
      .expect(201);
    const employeeId = empRes.body.data.id;

    const empLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'karim.idrissi@innov-maroc.com', password: 'StaffPassword2026!' })
      .expect(201);
    employeeToken = empLogin.body.data.accessToken;

    // Verify EMPLOYEE cannot access confidential Finance, Portal Admin, or Law 09-08 Privacy endpoints
    await request(app.getHttpServer())
      .get('/api/v1/finance/invoices')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/portal/admin/tokens')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/settings/privacy/requests')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);

    // Create HR Project, record EmployeeAttendance, and decide InternalApprovalRequest
    const prjRes = await request(app.getHttpServer())
      .post('/api/v1/team/projects')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Programme Digitalisation Ingenierie 2026',
        departmentId: deptId,
        priority: 'HIGH',
        budgetMad: 45000,
      })
      .expect(201);
    expect(prjRes.body.data.code).toMatch(/^PRJ-/);

    const attRes = await request(app.getHttpServer())
      .post('/api/v1/team/attendance')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        employeeId,
        workDate: '2026-11-29',
        status: 'PRESENT',
        hoursWorked: 8,
      })
      .expect(201);
    expect(attRes.body.data.status).toBe('PRESENT');

    const aprRes = await request(app.getHttpServer())
      .post('/api/v1/team/approvals')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        category: 'EXPENSE',
        title: 'Frais deplacement mission Intra Rabat',
        amountMad: 1200,
      })
      .expect(201);
    expect(aprRes.body.data.status).toBe('PENDING');

    const decRes = await request(app.getHttpServer())
      .post(`/api/v1/team/approvals/${aprRes.body.data.id}/decide`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'APPROVED', decisionNotes: 'Justificatifs valides' })
      .expect(201);
    expect(decRes.body.data.status).toBe('APPROVED');
  });

  it('2. Multi-Mailbox Outlook & Multi-Number WhatsApp Cloud API (Templates, Takeover & Receipts)', async () => {
    const mbRes = await request(app.getHttpServer())
      .post('/api/v1/communications/outlook/mailboxes')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        emailAddress: 'formations@innov-maroc.com',
        displayName: 'Boite Formations INNOV MAROC',
        mailboxType: 'SHARED',
      })
      .expect(201);
    expect(mbRes.body.data.mailboxType).toBe('SHARED');

    const composeRes = await request(app.getHttpServer())
      .post('/api/v1/communications/outlook/compose')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        mailboxId: mbRes.body.data.id,
        toEmail: 'drh@ocp-partner.ma',
        subject: 'Calendrier Inter-Entreprises Q1',
        bodyText: 'Bonjour, veuillez trouver notre calendrier de sessions.',
        saveAsDraft: true,
      })
      .expect(201);
    expect(composeRes.body.data.thread.folder).toBe('DRAFTS');
    expect(composeRes.body.data.dispatchedViaGraph).toBe(false);

    // Register secondary WhatsApp Business number & HSM template
    const waAcc = await request(app.getHttpServer())
      .post('/api/v1/communications/whatsapp/accounts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        phoneNumberId: 'waba-secondary-casa-002',
        displayPhoneNumber: '+212 661 112 233',
        businessName: 'INNOV MAROC Grands Comptes',
      })
      .expect(201);

    const tplRes = await request(app.getHttpServer())
      .post('/api/v1/communications/whatsapp/templates')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        whatsappAccountId: waAcc.body.data.id,
        name: 'rappel_convocation_session',
        language: 'fr',
        category: 'UTILITY',
        bodyTemplate: 'Bonjour {{1}}, votre session {{2}} demarre demain a 09h00.',
      })
      .expect(201);
    expect(tplRes.body.data.name).toBe('rappel_convocation_session');

    // Ingest inbound WhatsApp, toggle human takeover, and process official receipt webhook
    const waIn = await request(app.getHttpServer())
      .post('/api/v1/communications/whatsapp/ingest')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        waMessageId: 'wamid-enterprise-receipt-01',
        waPhone: '0662334455',
        profileName: 'Nadia Tazi',
        content: 'Bonjour, je souhaite confirmer l inscription de notre equipe.',
      })
      .expect(201);

    const takeover = await request(app.getHttpServer())
      .post(`/api/v1/communications/whatsapp/conversations/${waIn.body.data.conversationId}/takeover`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ active: true })
      .expect(201);
    expect(takeover.body.data.humanTakeover).toBe(true);

    const receipt = await request(app.getHttpServer())
      .post('/api/v1/communications/whatsapp/receipts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ waMessageId: 'wamid-enterprise-receipt-01', status: 'READ' })
      .expect(201);
    expect(receipt.body.data.updated).toBe(true);
    expect(receipt.body.data.message.deliveryStatus).toBe('READ');
  });

  it('3. Autonomous AI Agent Platform (Pause/Resume, Handover, Analytics) & Universal Automation (Branches, Delays, Cancel)', async () => {
    const agentsRes = await request(app.getHttpServer())
      .get('/api/v1/ai/agents')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(agentsRes.body.data.length).toBeGreaterThanOrEqual(17);

    const supportAgent = agentsRes.body.data.find((a: any) => a.slug === 'support-agent');
    expect(supportAgent).toBeDefined();

    // Pause agent -> execution must be blocked while paused
    await request(app.getHttpServer())
      .post(`/api/v1/ai/agents/${supportAgent.id}/pause`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Maintenance prompt' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/ai/agents/support-agent/execute')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ text: 'Test pendant pause' })
      .expect(400);

    // Resume agent -> execution succeeds
    await request(app.getHttpServer())
      .post(`/api/v1/ai/agents/${supportAgent.id}/resume`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    const execRes = await request(app.getHttpServer())
      .post('/api/v1/ai/agents/support-agent/execute')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ text: 'Reclamation urgente sur attestation CSF' })
      .expect(201);
    expect(execRes.body.data.outputStructuredJson.detectedCategory).toBeDefined();

    // Handover to human creates critical task
    const hoRes = await request(app.getHttpServer())
      .post(`/api/v1/ai/executions/${execRes.body.data.id}/handover`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Client VIP grand compte' })
      .expect(201);
    expect(hoRes.body.data.handoverTask.id).toBeTruthy();

    const analyticsRes = await request(app.getHttpServer())
      .get('/api/v1/ai/analytics')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(analyticsRes.body.data.totalAgents).toBeGreaterThanOrEqual(17);

    // Create AutomationWorkflow with conditional Branches + durable DELAY + Approval Gate, then Cancel
    const wfRes = await request(app.getHttpServer())
      .post('/api/v1/automations/workflows')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Workflow Enterprise Branches + Delay',
        triggerType: 'QUOTATION_SENT',
        conditions: [{ field: 'amountMad', operator: 'gt', value: 10000 }],
        branches: [
          {
            name: 'Branche Grand Compte > 50k MAD',
            conditions: [{ field: 'amountMad', operator: 'gt', value: 50000 }],
            actions: [{ type: 'NOTIFY_MANAGER', title: 'Devis Grand Compte envoye' }],
          },
        ],
        actions: [{ type: 'DELAY', delayMinutes: 30, title: 'Attente durable 30 min' }],
        requiresApproval: true,
      })
      .expect(201);

    const dryRun = await request(app.getHttpServer())
      .post(`/api/v1/automations/workflows/${wfRes.body.data.id}/test`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amountMad: 75000 })
      .expect(201);
    expect(dryRun.body.data.matchedBranches).toContain('Branche Grand Compte > 50k MAD');

    const trig = await request(app.getHttpServer())
      .post('/api/v1/automations/trigger')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        triggerType: 'QUOTATION_SENT',
        eventKey: 'quote-cancel-test-01',
        payload: { amountMad: 75000 },
      })
      .expect(201);
    const waitingExec = trig.body.data.find((r: any) => r.workflowId === wfRes.body.data.id)?.execution;
    expect(waitingExec.status).toBe('WAITING_APPROVAL');

    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/automations/executions/${waitingExec.id}/cancel`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(cancelled.body.data.status).toBe('CANCELLED');
  });

  it('4. Complete Training Profitability, Corporate Contracts & Isolated External Customer Portal', async () => {
    // Create two distinct B2B corporate customers (Tenant A & Tenant B)
    const compA = await request(app.getHttpServer())
      .post('/api/v1/crm/companies')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Cosumar Industrie SA',
        ice: '001122334455667',
        city: 'Casablanca',
        email: 'formation@cosumar-test.ma',
      })
      .expect(201);
    customerAId = compA.body.data.customer.id;

    const compB = await request(app.getHttpServer())
      .post('/api/v1/crm/companies')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Managem Mining Group',
        ice: '009988776655443',
        city: 'Marrakech',
        email: 'rh@managem-test.ma',
      })
      .expect(201);
    customerBId = compB.body.data.customer.id;

    // Create & sign a CSF Contract for Customer A
    const ctrRes = await request(app.getHttpServer())
      .post('/api/v1/documents/contracts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: customerAId,
        contractType: 'CSF_TRIPARTITE',
        title: 'Convention Tripartite CSF Maintenance Industrielle',
        valueHtMad: 60000,
        taxRatePercent: 20,
      })
      .expect(201);
    expect(Number(ctrRes.body.data.totalTtcMad)).toBe(72000);

    await request(app.getHttpServer())
      .patch(`/api/v1/documents/contracts/${ctrRes.body.data.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'ACTIVE', signedByName: 'DRH Cosumar' })
      .expect(200);

    // Create a support ticket on Customer A AND attach a CONFIDENTIAL INTERNAL staff note
    const staffTicket = await request(app.getHttpServer())
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: customerAId,
        subject: 'Demande duplicata feuille d emargement',
        description: 'Merci de partager la copie signee.',
        category: 'CERTIFICATE',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/support/tickets/${staffTicket.body.data.id}/messages`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        content: 'NOTE CONFIDENTIELLE INTERNE : Verifier d abord le solde facture avant envoi.',
        isInternal: true,
      })
      .expect(201);

    // Create a ticket on Customer B (must NEVER appear in Customer A's portal!)
    await request(app.getHttpServer())
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: customerBId,
        subject: 'Ticket confidentiel Managem',
        description: 'Donnee appartenant exclusivement au client B.',
      })
      .expect(201);

    // Upload one INTERNAL document and one CUSTOMER_DOC on Customer A
    await request(app.getHttpServer())
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('title', 'Marge interne confidentielle')
      .field('category', 'INTERNAL')
      .field('customerId', customerAId)
      .attach('file', Buffer.from('Secret internal margin sheet'), 'internal-margin.txt')
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('title', 'Programme Formation Partage Client')
      .field('category', 'CUSTOMER_DOC')
      .field('customerId', customerAId)
      .attach('file', Buffer.from('%PDF-1.4\nShared syllabus PDF'), 'syllabus.pdf')
      .expect(201);

    // Issue Customer Portal token for Customer A
    const tokRes = await request(app.getHttpServer())
      .post('/api/v1/portal/admin/tokens')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ customerId: customerAId, email: 'formation@cosumar-test.ma' })
      .expect(201);
    portalTokenA = tokRes.body.data.portalAccessToken;
    expect(portalTokenA).toMatch(/^im_portal_/);

    // Query External Customer Portal as Customer A (no staff JWT!)
    const portalMe = await request(app.getHttpServer())
      .get('/api/v1/portal/me')
      .set('x-portal-token', portalTokenA)
      .expect(200);

    expect(portalMe.body.data.customer.id).toBe(customerAId);
    // Verify ZERO leakage of Customer B tickets
    expect(portalMe.body.data.supportTickets).toHaveLength(1);
    expect(portalMe.body.data.supportTickets[0].subject).toBe(
      'Demande duplicata feuille d emargement',
    );
    // Verify ZERO leakage of isInternal staff notes!
    const leakedInternalMsg = portalMe.body.data.supportTickets[0].messages.find((m: any) =>
      m.content.includes('CONFIDENTIELLE INTERNE'),
    );
    expect(leakedInternalMsg).toBeUndefined();

    // Verify ZERO leakage of INTERNAL documents!
    expect(portalMe.body.data.documents).toHaveLength(1);
    expect(portalMe.body.data.documents[0].category).toBe('CUSTOMER_DOC');

    // Submit appointment request from portal -> must be PENDING_REVIEW (never auto-confirmed)
    const portalRdv = await request(app.getHttpServer())
      .post('/api/v1/portal/appointments')
      .set('x-portal-token', portalTokenA)
      .send({
        requestedType: 'TRAINING',
        preferredDate: '2026-12-20',
        message: 'Point bilan plan de formation 2027',
      })
      .expect(201);
    expect(portalRdv.body.data.status).toBe('PENDING_REVIEW');

    // Verify Training Profitability endpoint
    const profRes = await request(app.getHttpServer())
      .get('/api/v1/training/profitability')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(profRes.body.data.summary).toBeDefined();

    // Revoke portal token -> immediate 401 Unauthorized
    await request(app.getHttpServer())
      .post(`/api/v1/portal/admin/tokens/${tokRes.body.data.id}/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .get('/api/v1/portal/me')
      .set('x-portal-token', portalTokenA)
      .expect(401);
  });

  it('5. CEO Structured Loss Prevention Resolution + Law 09-08 Data Export, Erasure & Backup Verification', async () => {
    const opsRes = await request(app.getHttpServer())
      .get('/api/v1/reports/customer-operations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const alerts = opsRes.body.data.lossPreventionCenter.alerts;
    expect(alerts.length).toBeGreaterThanOrEqual(1);
    const sampleAlert = alerts[0];
    expect(sampleAlert.description).toBeTruthy();
    expect(sampleAlert.severity).toBeTruthy();
    expect(sampleAlert.responsibleEmployee).toBeTruthy();
    expect(sampleAlert.relatedCustomer).toBeTruthy();
    expect(sampleAlert.recommendedAction).toBeTruthy();
    expect(sampleAlert.deadline).toBeTruthy();
    expect(sampleAlert.resolutionStatus).toBe('OPEN');

    await request(app.getHttpServer())
      .post(`/api/v1/reports/alerts/${sampleAlert.id}/resolve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'RESOLVED', bucket: sampleAlert.bucket, notes: 'Traite en comite direction' })
      .expect(201);

    // Law 09-08 Portability Export + Pseudonymization Erasure
    await request(app.getHttpServer())
      .post('/api/v1/crm/leads')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Amine Chraibi',
        email: 'amine.privacy@test-maroc.ma',
        phone: '0661445566',
        companyName: 'Chraibi Tech',
      })
      .expect(201);

    const expRes = await request(app.getHttpServer())
      .post('/api/v1/settings/privacy/export')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: 'amine.privacy@test-maroc.ma', regulation: 'MOROCCO_LAW_09_08' })
      .expect(201);
    expect(expRes.body.data.request.status).toBe('COMPLETED');
    expect(expRes.body.data.dossier.contacts.length).toBeGreaterThanOrEqual(1);

    const eraReq = await request(app.getHttpServer())
      .post('/api/v1/settings/privacy/erasure-requests')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        email: 'amine.privacy@test-maroc.ma',
        reason: 'Exercice droit d opposition et effacement Loi 09-08',
      })
      .expect(201);
    expect(eraReq.body.data.status).toBe('PENDING_REVIEW');

    const eraExec = await request(app.getHttpServer())
      .post(`/api/v1/settings/privacy/erasure-requests/${eraReq.body.data.id}/execute`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(eraExec.body.data.status).toBe('COMPLETED');

    const scrubbedContacts = await prisma.contact.count({
      where: { email: 'amine.privacy@test-maroc.ma', deletedAt: null },
    });
    expect(scrubbedContacts).toBe(0);

    // Snapshot Backup + Cryptographic JSON Verification
    const bkRes = await request(app.getHttpServer())
      .post('/api/v1/settings/backups')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    const verRes = await request(app.getHttpServer())
      .post(`/api/v1/settings/backups/${encodeURIComponent(bkRes.body.data.filename)}/verify`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);
    expect(verRes.body.data.verified).toBe(true);
  });
});
