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

describe('INNOV MAROC OS - Autonomous Customer Lifecycle & 8 Acceptance Scenarios', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ownerToken = '';
  let sharedCustomerId = '';
  let sharedIdentityId = '';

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

  it('SCENARIO 1: Visitor submits Restez informe multi-interest form (keeps newsletter subscriber separate from sales leads)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/lifecycle/forms/restez-informe')
      .send({
        submissionId: 'nl-e2e-001',
        societe: 'Maghreb Steel Industries',
        poste: 'Directrice Ressources Humaines',
        email: 'drh@maghreb-steel.ma',
        'categories[]': ['formation_1360', 'formation_1', 'conseil_1058'],
        marketingConsent: true,
        privacyPolicyVersion: 'v2026.1-CNDP-09-08',
        sourceUrl: 'https://innov-maroc.com/#form-newsletter',
        utmCampaign: 'q4-catalogue-2026',
        captcha: 'IM2026',
      })
      .expect(200);

    const data = res.body.data;
    expect(data.deduplicated).toBe(false);
    expect(data.qualifiedSalesLeadCreated).toBe(false);
    expect(data.identity.isMarketingOnly).toBe(true);
    expect(data.identity.lifecycleStage).toBe('NEW_CONTACT');
    expect(data.storedInterests).toHaveLength(3);
    expect(data.consentRecord.granted).toBe(true);
    expect(data.marketingSegment).toBeTruthy();
    expect(data.confirmationEmailStatus).toBeDefined();

    // Verify no sales Lead was fabricated for a pure newsletter subscriber
    const leadsCount = await prisma.lead.count({
      where: { email: 'drh@maghreb-steel.ma' },
    });
    expect(leadsCount).toBe(0);

    // Verify CRM timeline updated
    const timelineEvents = await prisma.customerTimelineEvent.findMany({
      where: { identityId: data.identity.id },
    });
    expect(timelineEvents.some((e) => e.eventType === 'RESTEZ_INFORME_SUBMITTED')).toBe(true);
  });

  it('SCENARIO 2: Company submits Prendre Rendez-vous request -> AI classifies, assigns owner, proposes slots, confirms agreed date', async () => {
    const rdvRes = await request(app.getHttpServer())
      .post('/api/v1/lifecycle/forms/prendre-rdv')
      .send({
        submissionId: 'rdv-e2e-001',
        societe: 'Atlas Agro Alimentaire SA',
        telephone: '0661778899',
        email: 'achats@atlas-agro.ma',
        message: 'Bonjour, nous souhaitons un rendez-vous pour une formation Intra Achats et Audit Achat avec dossier CSF.',
        preferredDate: '2026-12-10',
        captcha: 'RDV2026',
      })
      .expect(200);

    const rdvData = rdvRes.body.data;
    expect(rdvData.appointmentConfirmedAutomatically).toBe(false);
    expect(rdvData.appointmentRequest.status).toBe('PENDING_REVIEW');
    expect(rdvData.appointmentRequest.requestedType).toBe('TRAINING');
    expect(rdvData.appointmentRequest.assignedEmployeeId).toBeTruthy();
    expect(rdvData.identity.primaryPhone).toBe('+212661778899');

    sharedIdentityId = rdvData.identity.id;

    // Propose slots (status becomes PROPOSED, still not confirmed)
    const propRes = await request(app.getHttpServer())
      .post(`/api/v1/lifecycle/appointments/requests/${rdvData.appointmentRequest.id}/propose`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(201);
    expect(propRes.body.data.appointment.status).toBe('PROPOSED');
    expect(propRes.body.data.proposedSlots.length).toBeGreaterThanOrEqual(1);

    // Confirm appointment with explicit agreed date/time
    const confirmRes = await request(app.getHttpServer())
      .post(`/api/v1/lifecycle/appointments/${propRes.body.data.appointment.id}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        scheduledStartAt: '2026-12-10T10:00:00.000Z',
        locationOrLink: 'Microsoft Teams - Casablanca',
      })
      .expect(201);
    expect(confirmRes.body.data.status).toBe('CONFIRMED');
    expect(confirmRes.body.data.confirmedAt).toBeTruthy();

    // Convert lead to canonical Customer for downstream scenarios 3-6
    const convRes = await request(app.getHttpServer())
      .post(`/api/v1/crm/leads/${rdvData.leadId}/convert`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        opportunityTitle: 'Atlas Agro - Programme Intra Achats',
        amountMad: 32000,
      })
      .expect(201);
    sharedCustomerId = convRes.body.data.customer.id;
  });

  it('SCENARIO 3: Customer sends Outlook email -> matched to existing customer, AI draft prepared, approval respected, follow-up scheduled', async () => {
    const emailRes = await request(app.getHttpServer())
      .post('/api/v1/communications/outlook/ingest')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        graphMessageId: 'graph-lifecycle-003',
        graphConversationId: 'conv-atlas-agro-001',
        fromEmail: 'achats@atlas-agro.ma',
        fromName: 'Youssef Berrada',
        subject: 'Demande de devis Intra Audit Achat',
        bodyText: 'Bonjour, merci de nous preparer le devis pour 8 acheteurs a Casablanca.',
      })
      .expect(201);

    expect(emailRes.body.data.customerId).toBe(sharedCustomerId);
    expect(emailRes.body.data.identityId).toBe(sharedIdentityId);
    expect(emailRes.body.data.lifecycleStatus).toBe('PENDING_APPROVAL');
    expect(emailRes.body.data.aiDraftMessageId).toBeTruthy();
    expect(emailRes.body.data.scheduledFollowUpsCount).toBeGreaterThanOrEqual(1);

    // Approve email draft (respects provider state - APPROVED when Graph OAuth not live)
    const approveRes = await request(app.getHttpServer())
      .post(`/api/v1/communications/outlook/drafts/${emailRes.body.data.aiDraftMessageId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        bodyText: 'Bonjour Youssef, voici les elements pedagogiques avant envoi officiel du devis.',
      })
      .expect(201);
    expect(approveRes.body.data.message.approvalStatus).toBe('APPROVED');
    expect(approveRes.body.data.threadLifecycleStatus).toBe('APPROVED');
  });

  it('SCENARIO 4: Customer replies via WhatsApp -> unified identity matched by phone, prior context retrieved, timeline & follow-ups recalculated', async () => {
    const waRes = await request(app.getHttpServer())
      .post('/api/v1/communications/whatsapp/ingest')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        waMessageId: 'wamid-lifecycle-004',
        waPhone: '0661778899',
        profileName: 'Youssef Atlas Agro',
        content: 'Salam, wach momkin tssifto lia le devis Achats f l email lyoum?',
      })
      .expect(201);

    expect(waRes.body.data.identityId).toBe(sharedIdentityId);
    expect(waRes.body.data.customerId).toBe(sharedCustomerId);
    expect(waRes.body.data.customerContext.previousEmailsCount).toBeGreaterThanOrEqual(1);
    expect(waRes.body.data.aiAnalysis.detectedLanguage).toBe('DARIJA');
    expect(waRes.body.data.stoppedFollowUpsCount).toBeGreaterThanOrEqual(1);
  });

  it('SCENARIO 5: Customer receives a SENT quotation and does not respond -> follow-ups scheduled, owner notified, CEO Loss Prevention flags stalled proposal', async () => {
    const progs = await request(app.getHttpServer())
      .get('/api/v1/training/programmes?pageSize=1')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const programmeId = progs.body.data[0].id;

    const quoteRes = await request(app.getHttpServer())
      .post('/api/v1/finance/quotations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: sharedCustomerId,
        relatedProgrammeId: programmeId,
        saveAsDraft: true,
        csfMention: true,
        items: [
          {
            programmeId,
            description: 'Formation Intra Audit Achat (8 participants)',
            quantity: 1,
            unitPriceMad: 25000,
          },
        ],
      })
      .expect(201);
    const quoteId = quoteRes.body.data.id;

    // Approve & mark SENT -> automatically links open Opportunity & schedules QUOTATION_SENT_SEQUENCE
    const sentRes = await request(app.getHttpServer())
      .post(`/api/v1/finance/quotations/${quoteId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ markSent: true })
      .expect(201);

    expect(sentRes.body.data.status).toBe('SENT');
    expect(sentRes.body.data.opportunityId).toBeTruthy();

    const scheduledFups = await request(app.getHttpServer())
      .get(`/api/v1/lifecycle/follow-ups/tasks?customerId=${sharedCustomerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const activeQuoteFups = scheduledFups.body.data.filter(
      (f: any) =>
        f.quotationId === quoteId &&
        (f.status === 'SCHEDULED' || f.status === 'SUGGESTED'),
    );
    expect(activeQuoteFups).toHaveLength(5); // J0, J+2, J+5, J+10, J+15

    // Verify CEO Customer Loss Prevention Center identifies the open proposal awaiting response
    const ceoOps = await request(app.getHttpServer())
      .get('/api/v1/reports/customer-operations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(ceoOps.body.data.kpis.proposalsAwaitingResponse).toBeGreaterThanOrEqual(1);
    expect(
      ceoOps.body.data.lossPreventionCenter.countsByBucket.stalledOpportunities,
    ).toBeGreaterThanOrEqual(1);
  });

  it('SCENARIO 6: Customer replies after follow-up was scheduled -> follow-up sequence STOPS immediately without duplicate messages', async () => {
    const replyRes = await request(app.getHttpServer())
      .post('/api/v1/communications/outlook/ingest')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        graphMessageId: 'graph-lifecycle-006-reply',
        graphConversationId: 'conv-atlas-agro-001',
        fromEmail: 'achats@atlas-agro.ma',
        fromName: 'Youssef Berrada',
        subject: 'Re: Demande de devis Intra Audit Achat',
        bodyText: 'Bonjour, nous validons le principe du devis, merci de nous appeler pour fixer les dates.',
      })
      .expect(201);

    expect(replyRes.body.data.lifecycleStatus).toBe('CUSTOMER_REPLIED');
    expect(replyRes.body.data.stoppedFollowUpsCount).toBe(5);

    const remainingActive = await prisma.followUpTask.count({
      where: {
        customerId: sharedCustomerId,
        status: { in: ['SCHEDULED', 'SUGGESTED', 'PENDING_APPROVAL'] },
      },
    });
    expect(remainingActive).toBe(0);

    const stoppedRows = await prisma.followUpTask.findMany({
      where: { customerId: sharedCustomerId, stopReason: 'CUSTOMER_REPLIED' },
    });
    expect(stoppedRows.length).toBeGreaterThanOrEqual(5);
  });

  it('SCENARIO 7: AI provider becomes unavailable -> event stored safely, manual review task created, replay succeeds with zero duplicates', async () => {
    const degradedRes = await request(app.getHttpServer())
      .post('/api/v1/lifecycle/forms/prendre-rdv')
      .send({
        submissionId: 'rdv-ai-outage-007',
        societe: 'Tanger Med Logistics SARL',
        telephone: '0668990011',
        email: 'ops@tangermed-log.ma',
        message: 'Besoin urgent de formation CACES et Securite Industrielle pour 12 caristes.',
        captcha: 'RDV2026',
        simulateAiUnavailable: true,
      })
      .expect(200);

    expect(degradedRes.body.data.degradedMode).toBe(true);
    expect(degradedRes.body.data.acquisitionEvent.processingStatus).toBe(
      'NEEDS_MANUAL_REVIEW',
    );
    expect(degradedRes.body.data.manualReviewTaskId).toBeTruthy();

    const acqEventId = degradedRes.body.data.acquisitionEvent.id;
    const contactsBefore = await prisma.contact.count({
      where: { email: 'ops@tangermed-log.ma' },
    });
    expect(contactsBefore).toBe(1);

    // Replay stored event once AI is available -> transitions to PROCESSED with zero duplicate contacts/leads
    const replayRes = await request(app.getHttpServer())
      .post(`/api/v1/lifecycle/acquisition/events/${acqEventId}/replay`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    expect(replayRes.body.data.acquisitionEvent.processingStatus).toBe('PROCESSED');

    const contactsAfter = await prisma.contact.count({
      where: { email: 'ops@tangermed-log.ma' },
    });
    const leadsAfter = await prisma.lead.count({
      where: { email: 'ops@tangermed-log.ma' },
    });
    expect(contactsAfter).toBe(1);
    expect(leadsAfter).toBe(1);
  });

  it('SCENARIO 8: Customer requests no further marketing communication -> suppression recorded, excluded from campaigns, transactional kept separate', async () => {
    const optOutRes = await request(app.getHttpServer())
      .post('/api/v1/lifecycle/suppression/opt-out')
      .send({
        email: 'drh@maghreb-steel.ma',
        scope: 'MARKETING_ONLY',
        reason: 'Demande client d arret des newsletters promotionnelles',
      })
      .expect(200);

    expect(optOutRes.body.data.marketingStopped).toBe(true);
    expect(optOutRes.body.data.transactionalCommunicationsAllowed).toBe(true);

    // Launch a new marketing campaign -> drh@maghreb-steel.ma MUST be excluded!
    const campRes = await request(app.getHttpServer())
      .post('/api/v1/marketing/campaigns')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Campagne Verification Suppression Loi 09-08',
        subject: 'Calendrier Formations Inter 2026',
      })
      .expect(201);

    const leakedRecipient = await prisma.campaignRecipient.findFirst({
      where: {
        campaignId: campRes.body.data.id,
        email: 'drh@maghreb-steel.ma',
      },
    });
    expect(leakedRecipient).toBeNull();

    // Verify transactionalAllowed remains true on CustomerPreference
    const pref = await prisma.customerPreference.findFirst({
      where: { identity: { primaryEmail: 'drh@maghreb-steel.ma' } },
    });
    expect(pref?.doNotContactMarketing).toBe(true);
    expect(pref?.transactionalAllowed).toBe(true);
  });

  it('BONUS: Ambiguous Corporate Identity Duplicate Detection (never auto-merged) + Manual Merge + 7-Section Customer 360', async () => {
    // Another person from Atlas Agro Alimentaire SA submits with a DIFFERENT email/phone
    const secondContactRes = await request(app.getHttpServer())
      .post('/api/v1/lifecycle/acquisition/ingest')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        externalReference: 'linkedin-atlas-agro-drh',
        sourceCode: 'LINKEDIN',
        channel: 'LINKEDIN',
        fullName: 'Salma Bennani',
        companyName: 'Atlas Agro Alimentaire SA',
        email: 'drh@atlas-agro.ma',
        phone: '+212661998877',
        message: 'Demande information Management & Leadership',
      })
      .expect(201);

    const secondIdentityId = secondContactRes.body.data.identity.id;
    expect(secondIdentityId).not.toBe(sharedIdentityId); // Never auto-merged!

    const dupesRes = await request(app.getHttpServer())
      .get('/api/v1/lifecycle/duplicates?status=PENDING_REVIEW')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(dupesRes.body.data.length).toBeGreaterThanOrEqual(1);

    // Perform authorized manual merge
    const mergedRes = await request(app.getHttpServer())
      .post(`/api/v1/lifecycle/identities/${sharedIdentityId}/merge`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ secondaryIdentityId: secondIdentityId })
      .expect(201);

    expect(mergedRes.body.data.emailsJson).toEqual(
      expect.arrayContaining(['achats@atlas-agro.ma', 'drh@atlas-agro.ma']),
    );

    // Verify full 7-section Customer 360 payload
    const c360 = await request(app.getHttpServer())
      .get(`/api/v1/crm/customers/${sharedCustomerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    expect(c360.body.data.identity.id).toBe(sharedIdentityId);
    expect(c360.body.data.aiIntelligence.recommendedNextAction).toBeDefined();
    expect(c360.body.data.unifiedTimeline.length).toBeGreaterThanOrEqual(5);
  });
});
