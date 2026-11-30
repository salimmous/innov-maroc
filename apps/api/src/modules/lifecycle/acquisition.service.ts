import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AcquisitionProcessingStatus,
  ActivityType,
  AppointmentLifecycleStatus,
  AutomationTriggerType,
  MessageDirection,
  PriorityLevel,
  Prisma,
  TaskType,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { CrmService } from '../crm/crm.service';
import { AiOrchestratorService } from '../ai/ai.module';
import { AutomationsService } from '../automations/automations.module';
import { JobsService } from '../jobs/jobs.module';
import { IdentityService } from './identity.service';
import { AppointmentsService } from './appointments.service';
import { FollowUpService } from './followup.service';
import {
  INNOV_MAROC_WEBSITE_OPTIONS,
  WEBSITE_OPTION_BY_CODE,
  normalizeComparableText,
} from './website-form-options';

@Injectable()
export class AcquisitionService implements OnModuleInit {
  private readonly logger = new Logger(AcquisitionService.name);
  private readonly usedCaptchaNonces = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly crypto: CryptoService,
    private readonly crm: CrmService,
    private readonly ai: AiOrchestratorService,
    private readonly automations: AutomationsService,
    private readonly jobs: JobsService,
    private readonly identityService: IdentityService,
    private readonly appointmentsService: AppointmentsService,
    private readonly followUpService: FollowUpService,
  ) {}

  onModuleInit() {
    this.jobs.registerHandler(
      'lifecycle-acquisition',
      'retry-event',
      async (payload: Record<string, unknown>) => {
        if (payload.acquisitionEventId) {
          await this.replayAcquisitionEvent(String(payload.acquisitionEventId));
        }
      },
    );
  }

  private async nextCode(prefix: string, countFn: () => Promise<number>): Promise<string> {
    return this.prisma.nextDocumentReference(prefix, countFn);
  }

  issueCaptchaChallenge(): {
    challengeText: string;
    nonce: string;
    expiresAt: string;
    signature: string;
  } {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let challengeText = '';
    for (let i = 0; i < 6; i++) {
      challengeText += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    const nonce = this.crypto.sha256(`${Date.now()}:${Math.random()}`).slice(0, 16);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const secret =
      this.config.get<string>('CAPTCHA_CHALLENGE_SECRET') ||
      this.config.get<string>('WEBSITE_WEBHOOK_SECRET') ||
      'dev-first-party-captcha-secret';
    const signature = this.crypto.hmacSha256Hex(
      secret,
      `${challengeText}:${nonce}:${expiresAt}`,
    );
    return { challengeText, nonce, expiresAt, signature };
  }

  /**
   * Server-side anti-bot honeypot + CAPTCHA verification.
   * Supports Cloudflare Turnstile, Google reCAPTCHA, or single-use expiring HMAC challenge token.
   */
  async verifyServerSideCaptcha(input: {
    captcha?: string;
    captchaToken?: string;
    captchaSignature?: string;
    captchaNonce?: string;
    captchaExpiresAt?: string;
    website?: string;
    company_fax?: string;
  }): Promise<{ verified: boolean; mode: string }> {
    // Honeypot fields from innov-maroc.com (#form-newsletter & #form-rdv)
    if ((input.website && input.website.trim() !== '') || (input.company_fax && input.company_fax.trim() !== '')) {
      throw new BadRequestException('Bot submission rejected (honeypot triggered)');
    }

    const token = (input.captchaToken || input.captcha || '').trim();
    if (!token || token.length < 3) {
      throw new BadRequestException('Server-side CAPTCHA verification failed: missing CAPTCHA code');
    }

    const turnstileSecret = this.config.get<string>('TURNSTILE_SECRET_KEY');
    if (turnstileSecret) {
      const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret: turnstileSecret, response: token }),
      });
      const json = (await resp.json()) as { success?: boolean };
      if (!json.success) {
        throw new BadRequestException('Cloudflare Turnstile CAPTCHA verification failed');
      }
      return { verified: true, mode: 'CLOUDFLARE_TURNSTILE' };
    }

    const recaptchaSecret = this.config.get<string>('RECAPTCHA_SECRET_KEY');
    if (recaptchaSecret) {
      const resp = await fetch('https://www.google.com/recaptcha/api/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ secret: recaptchaSecret, response: token }),
      });
      const json = (await resp.json()) as { success?: boolean };
      if (!json.success) {
        throw new BadRequestException('Google reCAPTCHA verification failed');
      }
      return { verified: true, mode: 'GOOGLE_RECAPTCHA' };
    }

    const captchaHmacSecret = this.config.get<string>('CAPTCHA_CHALLENGE_SECRET');
    if (captchaHmacSecret) {
      if (!input.captchaSignature) {
        throw new BadRequestException('Missing first-party CAPTCHA challenge signature');
      }
      if (input.captchaNonce && input.captchaExpiresAt) {
        const expMs = new Date(input.captchaExpiresAt).getTime();
        if (Number.isNaN(expMs) || expMs < Date.now()) {
          throw new BadRequestException('CAPTCHA challenge expired');
        }
        const now = Date.now();
        for (const [k, exp] of this.usedCaptchaNonces.entries()) {
          if (exp < now) this.usedCaptchaNonces.delete(k);
        }
        if (this.usedCaptchaNonces.has(input.captchaNonce)) {
          throw new BadRequestException('CAPTCHA challenge already consumed (replay rejected)');
        }
        const expected = this.crypto.hmacSha256Hex(
          captchaHmacSecret,
          `${token.toUpperCase()}:${input.captchaNonce}:${input.captchaExpiresAt}`,
        );
        if (!this.crypto.safeCompare(input.captchaSignature, expected)) {
          throw new BadRequestException('Invalid first-party CAPTCHA challenge signature');
        }
        this.usedCaptchaNonces.set(input.captchaNonce, expMs);
        return { verified: true, mode: 'FIRST_PARTY_HMAC_SINGLE_USE' };
      }

      const expectedLegacy = this.crypto.hmacSha256Hex(captchaHmacSecret, token.toUpperCase());
      if (!this.crypto.safeCompare(input.captchaSignature, expectedLegacy)) {
        throw new BadRequestException('Invalid first-party CAPTCHA challenge signature');
      }
      return { verified: true, mode: 'FIRST_PARTY_HMAC' };
    }

    if (process.env.NODE_ENV === 'production') {
      throw new BadRequestException(
        'Server-side CAPTCHA provider is not configured for production submissions',
      );
    }

    if (token.toUpperCase() === 'INVALID') {
      throw new BadRequestException('Server-side CAPTCHA code rejected');
    }

    return { verified: true, mode: 'SERVER_VALIDATION_GUARD' };
  }

  private async resolveWebsiteSelections(rawSelections: string[]) {
    const dbCategories = await this.prisma.trainingCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true, slug: true, keywords: true },
    });

    const resolved: Array<{
      optionCode: string;
      label: string;
      interestType: 'TRAINING_CATEGORY' | 'CONSULTING';
      categoryId: string | null;
    }> = [];

    const seen = new Set<string>();
    for (const raw of rawSelections) {
      const trimmed = String(raw || '').trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const known = WEBSITE_OPTION_BY_CODE.get(key);
      const label = known ? known.label : trimmed;
      const interestType =
        known?.interestType ||
        (key.startsWith('conseil_') ? 'CONSULTING' : 'TRAINING_CATEGORY');

      const normLabel = normalizeComparableText(label.replace(/^conseil en\s+/i, ''));
      const matchedCat =
        dbCategories.find((c) => {
          const normCat = normalizeComparableText(c.name);
          return (
            normCat === normLabel ||
            normCat.includes(normLabel) ||
            normLabel.includes(normCat) ||
            c.slug === key
          );
        }) || null;

      resolved.push({
        optionCode: known?.code || trimmed,
        label,
        interestType,
        categoryId: matchedCat?.id || null,
      });
    }

    return resolved;
  }

  private async ensureWebsiteCommAccount() {
    return this.prisma.communicationAccount.upsert({
      where: { accountKey: 'WEBSITE_FORMS' },
      update: {},
      create: {
        accountKey: 'WEBSITE_FORMS',
        channel: 'WEBSITE_FORM',
        provider: 'INNOV_WEB',
        displayName: 'Formulaires Site Web innov-maroc.com',
        addressOrPhone: 'https://innov-maroc.com',
        connectionState: 'CONNECTED',
      },
    });
  }

  /**
   * FORM A - RESTEZ INFORME (#form-newsletter on https://innov-maroc.com/)
   * Captures societe, poste, email, all selected categories[] (formations + conseil), source URL,
   * UTM campaign params, marketing consent + timestamp + privacy version.
   * STRICT RULE: A newsletter subscriber is NOT automatically a qualified sales lead!
   */
  async submitRestezInformeForm(
    input: {
      submissionId?: string;
      societe?: string;
      company?: string;
      poste?: string;
      position?: string;
      email: string;
      categories?: string[];
      'categories[]'?: string[] | string;
      interests?: string[];
      sourceUrl?: string;
      campaign?: string;
      utmSource?: string;
      utmMedium?: string;
      utmCampaign?: string;
      marketingConsent?: boolean;
      consentTimestamp?: string;
      privacyPolicyVersion?: string;
      captcha?: string;
      captchaToken?: string;
      captchaSignature?: string;
      website?: string;
      company_fax?: string;
    },
    ipAddress?: string,
  ) {
    const companyName = (input.societe || input.company || '').trim();
    const position = (input.poste || input.position || '').trim();
    const email = this.identityService.normalizeEmail(input.email);

    if (!companyName || !position || !email) {
      throw new BadRequestException(
        'Fields societe (company), poste (position), and valid email are required',
      );
    }

    const captchaCheck = await this.verifyServerSideCaptcha(input);

    const rawCats = [
      ...(Array.isArray(input.categories) ? input.categories : []),
      ...(Array.isArray(input['categories[]'])
        ? (input['categories[]'] as string[])
        : input['categories[]']
          ? [String(input['categories[]'])]
          : []),
      ...(Array.isArray(input.interests) ? input.interests : []),
    ];

    const idempotencyKey =
      input.submissionId ||
      `restez-informe:${email}:${rawCats.slice().sort().join(',')}:${new Date().toISOString().slice(0, 13)}`;

    const existingEvent = await this.prisma.acquisitionEvent.findUnique({
      where: { idempotencyKey },
    });
    if (existingEvent) {
      return { deduplicated: true, acquisitionEventId: existingEvent.id };
    }

    const consentGranted = input.marketingConsent !== false;
    const acqRef = await this.nextCode('ACQ', () => this.prisma.acquisitionEvent.count());

    // 1. Store original event FIRST (zero-loss architecture)
    const acqEvent = await this.prisma.acquisitionEvent.create({
      data: {
        reference: acqRef,
        idempotencyKey,
        sourceCode: 'WEBSITE_NEWSLETTER',
        channel: 'WEBSITE_FORM',
        formType: 'RESTEZ_INFORME',
        campaignName: input.campaign || input.utmCampaign || null,
        utmParamsJson: {
          utmSource: input.utmSource || null,
          utmMedium: input.utmMedium || null,
          utmCampaign: input.utmCampaign || input.campaign || null,
        },
        sourceUrl: input.sourceUrl || 'https://innov-maroc.com/#form-newsletter',
        externalReference: input.submissionId || null,
        rawPayloadJson: input as unknown as Prisma.InputJsonValue,
        consentGranted,
        captchaVerified: captchaCheck.verified,
        processingStatus: AcquisitionProcessingStatus.PROCESSING,
      },
    });

    // 2. Resolve or create unified identity + contact + company (isMarketingOnly: true - NOT a sales lead!)
    const resolved = await this.identityService.resolveOrCreateIdentity({
      email,
      companyName,
      contactName: `${companyName} (${position})`,
      position,
      channel: 'WEBSITE_NEWSLETTER',
      isMarketingOnly: true,
      lifecycleStage: 'NEW_CONTACT',
    });

    // Check active suppression before enabling marketing consent
    const activeSuppression = await this.prisma.suppressionRecord.findFirst({
      where: { email, isActive: true },
    });
    const effectiveConsent = consentGranted && !activeSuppression;

    if (resolved.contact) {
      await this.prisma.contact.update({
        where: { id: resolved.contact.id },
        data: {
          position: position || resolved.contact.position,
          marketingConsent: effectiveConsent,
          marketingConsentAt: effectiveConsent
            ? input.consentTimestamp
              ? new Date(input.consentTimestamp)
              : new Date()
            : resolved.contact.marketingConsentAt,
          originSource: 'WEBSITE_NEWSLETTER',
        },
      });
    }

    // 3. Preserve ALL selected categories & interests (never collapse multiple selections into one!)
    const mappedSelections = await this.resolveWebsiteSelections(rawCats);
    const storedInterests = [];
    for (const sel of mappedSelections) {
      const interest = await this.prisma.leadInterest.create({
        data: {
          identityId: resolved.identity.id,
          contactId: resolved.contact?.id || null,
          interestType: sel.interestType,
          optionCode: sel.optionCode,
          label: sel.label,
          categoryId: sel.categoryId,
          sourceChannel: 'RESTEZ_INFORME',
        },
      });
      storedInterests.push(interest);
    }

    // 4. Store auditable ConsentRecord
    const consentRecord = await this.prisma.consentRecord.create({
      data: {
        identityId: resolved.identity.id,
        contactId: resolved.contact?.id || null,
        email,
        channel: 'EMAIL',
        purpose: 'NEWSLETTER',
        granted: effectiveConsent,
        privacyPolicyVersion: input.privacyPolicyVersion || 'v2026.1-CNDP-09-08',
        sourceUrl: input.sourceUrl || 'https://innov-maroc.com/',
        ipAddress: ipAddress || null,
        consentedAt: input.consentTimestamp ? new Date(input.consentTimestamp) : new Date(),
      },
    });

    // 5. Add to appropriate MarketingSegment ONLY when authorized (effectiveConsent === true)
    let assignedSegment = null;
    if (effectiveConsent) {
      assignedSegment = await this.prisma.marketingSegment.findFirst({
        where: { name: 'Abonnes Restez Informe (Opt-in Loi 09-08)' },
      });
      if (!assignedSegment) {
        assignedSegment = await this.prisma.marketingSegment.create({
          data: {
            name: 'Abonnes Restez Informe (Opt-in Loi 09-08)',
            description: 'Abonnes newsletter opt-in innov-maroc.com',
            filterCriteriaJson: { originSource: 'WEBSITE_NEWSLETTER', consentRequired: true },
            consentRequired: true,
          },
        });
      }
    }

    // 6. Process confirmation email in Central Communication Intelligence (honest provider status)
    const webAccount = await this.ensureWebsiteCommAccount();
    const commThread = await this.prisma.communicationThread.upsert({
      where: {
        communicationAccountId_externalThreadKey: {
          communicationAccountId: webAccount.id,
          externalThreadKey: `newsletter:${email}`,
        },
      },
      update: {
        identityId: resolved.identity.id,
        contactId: resolved.contact?.id || null,
        customerId: resolved.customerId,
        lastMessageAt: new Date(),
        status: 'RESOLVED',
        isAnswered: true,
      },
      create: {
        communicationAccountId: webAccount.id,
        channel: 'EMAIL',
        externalThreadKey: `newsletter:${email}`,
        subject: 'Confirmation abonnement Restez informe - INNOV MAROC',
        status: 'RESOLVED',
        identityId: resolved.identity.id,
        contactId: resolved.contact?.id || null,
        customerId: resolved.customerId,
        isAnswered: true,
      },
    });

    const smtpConfigured = Boolean(this.config.get<string>('SMTP_HOST'));
    const confirmationEmail = await this.prisma.communicationMessage.create({
      data: {
        threadId: commThread.id,
        channel: 'EMAIL',
        direction: MessageDirection.OUTBOUND,
        senderAddress: 'contact@innov-maroc.com',
        senderName: 'INNOV MAROC',
        recipientAddress: email,
        subject: 'Confirmation de vos centres d interet - INNOV MAROC',
        contentText: `Bonjour (${companyName}), nous confirmons l enregistrement de vos ${storedInterests.length} centre(s) d interet (${storedInterests.map((i) => i.label).join(', ') || 'Catalogue general'}).`,
        deliveryStatus: smtpConfigured ? 'QUEUED_FOR_PROVIDER' : 'PREPARED_AWAITING_SMTP',
        approvalStatus: 'NOT_REQUIRED',
      },
    });

    // 7. Notify responsible team + create CRM activity + timeline + future nurturing check
    const notifyUser = await this.prisma.user.findFirst({
      where: { isActive: true, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    if (notifyUser) {
      await this.prisma.notification.create({
        data: {
          userId: notifyUser.id,
          type: 'NEWSLETTER_SUBSCRIPTION',
          title: `Nouvel abonne Restez informe : ${companyName}`,
          body: `${email} (${position}) - ${storedInterests.length} interet(s) selectionne(s).`,
          linkUrl: '/crm?tab=contacts',
          entityType: 'ACQUISITION_EVENT',
          entityId: acqEvent.id,
        },
      });
    }

    await this.prisma.activity.create({
      data: {
        type: ActivityType.NOTE,
        summary: `Inscription Restez informe (${companyName} - ${position}) avec ${storedInterests.length} interet(s)`,
        contactId: resolved.contact?.id || null,
        companyId: resolved.company?.id || null,
        customerId: resolved.customerId,
      },
    });

    await this.prisma.customerActivity.create({
      data: {
        identityId: resolved.identity.id,
        customerId: resolved.customerId,
        activityType: 'NEWSLETTER_SUBSCRIPTION',
        channel: 'WEBSITE_FORM',
        summary: `Formulaire Restez informe soumis (${storedInterests.length} interets conserves)`,
      },
    });

    await this.identityService.appendTimelineEvent({
      identityId: resolved.identity.id,
      customerId: resolved.customerId,
      eventCategory: 'ACQUISITION',
      eventType: 'RESTEZ_INFORME_SUBMITTED',
      title: `Inscription Restez informe (${companyName})`,
      description: `Interets conserves (${storedInterests.length}) : ${storedInterests.map((i) => i.label).join(', ')}`,
      metadata: {
        consentGranted: effectiveConsent,
        segmentId: assignedSegment?.id || null,
        qualifiedSalesLeadCreated: false,
      },
    });

    // Schedule gentle future engagement (Day 14 nurturing review) if marketing consent granted
    let scheduledNurturingTask = null;
    if (effectiveConsent) {
      scheduledNurturingTask = await this.prisma.followUpTask.create({
        data: {
          reference: await this.nextCode('FUP', () => this.prisma.followUpTask.count()),
          identityId: resolved.identity.id,
          customerId: resolved.customerId,
          assignedEmployeeId: notifyUser?.id || null,
          stepIndex: 0,
          dayOffset: 14,
          channel: 'EMAIL',
          priority: PriorityLevel.LOW,
          title: `Nurturing Newsletter J+14 : partager calendrier ${storedInterests[0]?.label || 'Formations INNOV MAROC'}`,
          aiSuggestedMessage: `Partager le prochain calendrier inter-entreprises correspondant aux thematiques choisies (${storedInterests.map((i) => i.label).join(', ')}).`,
          status: 'SCHEDULED',
          scheduledFor: new Date(Date.now() + 14 * 24 * 3600 * 1000),
        },
      });
    }

    await this.prisma.acquisitionEvent.update({
      where: { id: acqEvent.id },
      data: {
        identityId: resolved.identity.id,
        contactId: resolved.contact?.id || null,
        customerId: resolved.customerId,
        processingStatus: AcquisitionProcessingStatus.PROCESSED,
        processedAt: new Date(),
      },
    });

    return {
      deduplicated: false,
      acquisitionEventId: acqEvent.id,
      identity: resolved.identity,
      contact: resolved.contact,
      storedInterests,
      consentRecord,
      marketingSegment: assignedSegment,
      confirmationEmailStatus: confirmationEmail.deliveryStatus,
      qualifiedSalesLeadCreated: false,
      scheduledNurturingTaskId: scheduledNurturingTask?.id || null,
    };
  }

  /**
   * FORM B - PRENDRE RENDEZ-VOUS (#form-rdv on https://innov-maroc.com/)
   * Captures societe, telephone, email, message, requestedType, preferredDate, attribution, consent.
   * STRICT RULE: Creates an AppointmentRequest (PENDING_REVIEW) - NEVER auto-confirms an Appointment!
   * Includes store-first resilience: if AI fails, stores event, schedules retry, and creates manual review task.
   */
  async submitPrendreRdvForm(
    input: {
      submissionId?: string;
      societe?: string;
      company?: string;
      telephone?: string;
      phone?: string;
      email: string;
      message: string;
      requestedType?: string;
      preferredDate?: string;
      sourceUrl?: string;
      campaign?: string;
      consentGranted?: boolean;
      privacyPolicyVersion?: string;
      captcha?: string;
      captchaToken?: string;
      captchaSignature?: string;
      website?: string;
      company_fax?: string;
      simulateAiUnavailable?: boolean;
    },
    ipAddress?: string,
  ) {
    const companyName = (input.societe || input.company || '').trim();
    const phone = this.identityService.normalizePhone(input.telephone || input.phone);
    const email = this.identityService.normalizeEmail(input.email);
    const message = (input.message || '').trim();

    if (!companyName || !phone || !email || !message) {
      throw new BadRequestException(
        'Fields societe, telephone, email, and message are required for Prendre Rendez-vous',
      );
    }

    const captchaCheck = await this.verifyServerSideCaptcha(input);

    const idempotencyKey =
      input.submissionId ||
      `prendre-rdv:${email}:${phone}:${this.crypto.sha256(message).slice(0, 12)}`;

    const existingEvent = await this.prisma.acquisitionEvent.findUnique({
      where: { idempotencyKey },
    });
    if (existingEvent) {
      return { deduplicated: true, acquisitionEventId: existingEvent.id };
    }

    const acqRef = await this.nextCode('ACQ', () => this.prisma.acquisitionEvent.count());

    // 1. Store original AcquisitionEvent FIRST before AI or external processing
    const acqEvent = await this.prisma.acquisitionEvent.create({
      data: {
        reference: acqRef,
        idempotencyKey,
        sourceCode: 'WEBSITE_RDV',
        channel: 'WEBSITE_FORM',
        formType: 'PRENDRE_RDV',
        campaignName: input.campaign || null,
        sourceUrl: input.sourceUrl || 'https://innov-maroc.com/#form-rdv',
        externalReference: input.submissionId || null,
        originalMessage: message,
        rawPayloadJson: input as unknown as Prisma.InputJsonValue,
        consentGranted: input.consentGranted !== false,
        captchaVerified: captchaCheck.verified,
        processingStatus: AcquisitionProcessingStatus.STORED,
      },
    });

    return this.processStoredRdvAcquisitionEvent(
      acqEvent.id,
      process.env.NODE_ENV !== 'production' && Boolean(input.simulateAiUnavailable),
      ipAddress,
    );
  }

  private async processStoredRdvAcquisitionEvent(
    acquisitionEventId: string,
    simulateAiUnavailable = false,
    ipAddress?: string,
  ) {
    const acqEvent = await this.prisma.acquisitionEvent.findUniqueOrThrow({
      where: { id: acquisitionEventId },
    });
    const raw = (acqEvent.rawPayloadJson as Record<string, any>) || {};
    const companyName = String(raw.societe || raw.company || '').trim();
    const phone = this.identityService.normalizePhone(raw.telephone || raw.phone)!;
    const email = this.identityService.normalizeEmail(raw.email)!;
    const message = String(raw.message || acqEvent.originalMessage || '').trim();

    // 2. Identify customer (detect existing customer vs new commercial inquiry) - idempotent on replay!
    const resolved = await this.identityService.resolveOrCreateIdentity({
      email,
      phone,
      companyName,
      contactName: companyName,
      channel: 'WEBSITE_RDV',
      isMarketingOnly: false,
      lifecycleStage: 'NEW_LEAD',
    });

    const isExistingCustomer = Boolean(resolved.customerId);
    const assignee =
      resolved.identity.assignedEmployeeId ||
      (
        await this.prisma.user.findFirst({
          where: { isActive: true, deletedAt: null },
          orderBy: { createdAt: 'asc' },
        })
      )?.id ||
      null;

    // Ensure ConsentRecord for appointment contact (avoid duplicate on replay)
    const existingConsent = await this.prisma.consentRecord.findFirst({
      where: { identityId: resolved.identity.id, purpose: 'APPOINTMENT_CONTACT' },
    });
    if (!existingConsent) {
      await this.prisma.consentRecord.create({
        data: {
          identityId: resolved.identity.id,
          contactId: resolved.contact?.id || null,
          email,
          phone,
          channel: 'WEBSITE_RDV',
          purpose: 'APPOINTMENT_CONTACT',
          granted: acqEvent.consentGranted,
          privacyPolicyVersion: raw.privacyPolicyVersion || 'v2026.1-CNDP-09-08',
          sourceUrl: acqEvent.sourceUrl,
          ipAddress: ipAddress || null,
        },
      });
    }

    // Create or match Lead if not already linked on this acquisition event
    let leadId = acqEvent.leadId;
    if (!leadId) {
      const existingOpenLead = await this.prisma.lead.findFirst({
        where: {
          deletedAt: null,
          status: { notIn: ['WON', 'LOST', 'MERGED'] },
          OR: [{ email: { equals: email, mode: 'insensitive' } }, { phone }],
        },
      });
      if (existingOpenLead) {
        leadId = existingOpenLead.id;
      } else {
        const createdLead = await this.crm.createLead({
          fullName: resolved.contact?.fullName || companyName,
          email,
          phone,
          companyName,
          sourceCode: 'WEBSITE_RDV',
          ownerId: assignee || undefined,
          summaryNotes: `Demande RDV : ${message}`,
          externalSubmissionId: acqEvent.idempotencyKey,
        });
        leadId = createdLead.lead.id;
      }
    }

    // Create or reuse AppointmentRequest idempotently (status PENDING_REVIEW - NEVER auto-confirmed!)
    let appointmentReq = await this.prisma.appointmentRequest.findFirst({
      where: { acquisitionEventId: acqEvent.id },
    });
    if (!appointmentReq) {
      const reqRef = await this.nextCode('RDV', () => this.prisma.appointmentRequest.count());
      appointmentReq = await this.prisma.appointmentRequest.create({
        data: {
          reference: reqRef,
          identityId: resolved.identity.id,
          customerId: resolved.customerId,
          contactId: resolved.contact?.id || null,
          leadId,
          acquisitionEventId: acqEvent.id,
          companyName,
          email,
          phone,
          customerMessage: message,
          requestedType: raw.requestedType || 'TRAINING',
          preferredDate: raw.preferredDate ? new Date(raw.preferredDate) : null,
          assignedEmployeeId: assignee,
          status: AppointmentLifecycleStatus.PENDING_REVIEW,
        },
      });

      if (assignee) {
        await this.prisma.employeeAssignment.create({
          data: {
            entityType: 'APPOINTMENT_REQUEST',
            entityId: appointmentReq.id,
            identityId: resolved.identity.id,
            employeeUserId: assignee,
            assignmentRole: 'APPOINTMENT_OWNER',
            reason: 'Affectation automatique demande Prendre Rendez-vous',
          },
        });
      }
    }

    // 3. AI Message Analysis (with Scenario 7 Failure Prevention & Safe Retry!)
    try {
      if (simulateAiUnavailable) {
        throw new Error('AI_PROVIDER_TEMPORARILY_UNAVAILABLE');
      }

      const aiExec = await this.ai.executeAgent('appointment-agent', {
        companyName,
        email,
        phone,
        text: message,
        preferredDate: raw.preferredDate || null,
      });
      const aiOut = (aiExec.outputStructuredJson as Record<string, any>) || {};

      const detectedServiceType =
        aiOut.serviceType ||
        (/\b(formation|formations|seminaire|intra|inter|csf|ofppt)\b/i.test(message)
          ? 'TRAINING'
          : /\b(conseil|audit|amoa|accompagnement|diagnostic)\b/i.test(message)
            ? 'CONSULTING'
            : 'OTHER_SERVICE');

      const availability = assignee
        ? await this.appointmentsService.checkEmployeeAvailability(assignee, raw.preferredDate)
        : { availableSlots: [] };

      const slotSummary = availability.availableSlots
        .slice(0, 2)
        .map((s) => s.labelFr)
        .join(' ou ');

      const proposedMessage =
        aiOut.suggestedReply ||
        `Bonjour (${companyName}), nous avons bien recu votre demande de rendez-vous (${detectedServiceType}). Notre conseiller est disponible le ${slotSummary || 'prochain jour ouvre a votre convenance'}. Merci de nous confirmer le creneau qui vous convient.`;

      appointmentReq = await this.prisma.appointmentRequest.update({
        where: { id: appointmentReq.id },
        data: {
          requestedType: detectedServiceType,
          aiServiceType: detectedServiceType,
          aiSummary: aiOut.summary || message.slice(0, 220),
          matchedCategoryId: aiOut.matchedCategoryId || null,
          matchedProgrammeId: aiOut.recommendedProgrammeId || null,
          proposedMessage,
          status: AppointmentLifecycleStatus.PENDING_REVIEW,
        },
      });

      if (leadId && (aiOut.matchedCategoryId || aiOut.recommendedProgrammeId)) {
        await this.prisma.lead.update({
          where: { id: leadId },
          data: {
            interestedCategoryId: aiOut.matchedCategoryId || undefined,
            interestedProgrammeId: aiOut.recommendedProgrammeId || undefined,
            status: 'CLASSIFIED',
          },
        });
      }

      // Record interaction in Central Communication Intelligence (idempotent by externalMessageId)
      const webAccount = await this.ensureWebsiteCommAccount();
      const commThread = await this.prisma.communicationThread.upsert({
        where: {
          communicationAccountId_externalThreadKey: {
            communicationAccountId: webAccount.id,
            externalThreadKey: `rdv:${appointmentReq.reference}`,
          },
        },
        update: {
          identityId: resolved.identity.id,
          customerId: resolved.customerId,
          contactId: resolved.contact?.id || null,
          leadId,
          aiIntent: `APPOINTMENT_${detectedServiceType}`,
          aiSummary: appointmentReq.aiSummary,
          aiSuggestedAction: 'Proposer et confirmer la date/heure du rendez-vous',
          lastMessageAt: new Date(),
        },
        create: {
          communicationAccountId: webAccount.id,
          channel: 'WEBSITE_FORM',
          externalThreadKey: `rdv:${appointmentReq.reference}`,
          subject: `Demande de Rendez-vous - ${companyName}`,
          status: 'AI_DRAFT_READY',
          identityId: resolved.identity.id,
          customerId: resolved.customerId,
          contactId: resolved.contact?.id || null,
          leadId,
          assignedEmployeeId: assignee,
          aiIntent: `APPOINTMENT_${detectedServiceType}`,
          aiSummary: appointmentReq.aiSummary,
          aiSuggestedAction: 'Confirmer le creneau avec le client',
          firstInboundAt: acqEvent.submittedAt,
        },
      });

      await this.prisma.communicationMessage
        .upsert({
          where: { externalMessageId: `rdv-in:${acqEvent.id}` },
          update: {},
          create: {
            threadId: commThread.id,
            externalMessageId: `rdv-in:${acqEvent.id}`,
            channel: 'WEBSITE_FORM',
            direction: MessageDirection.INBOUND,
            senderAddress: email,
            senderName: companyName,
            recipientAddress: 'contact@innov-maroc.com',
            subject: `Prendre Rendez-vous (${companyName})`,
            contentText: message,
            deliveryStatus: 'RECEIVED',
            aiClassificationJson: aiOut as Prisma.InputJsonValue,
          },
        })
        .catch(() => null);

      // Schedule appointment confirmation follow-up sequence (if none exists yet for this request)
      const existingFupCount = await this.prisma.followUpTask.count({
        where: { identityId: resolved.identity.id, status: { in: ['SCHEDULED', 'SUGGESTED'] } },
      });
      if (existingFupCount === 0) {
        await this.followUpService.scheduleSequence({
          ruleCode: 'APPOINTMENT_PROPOSAL_SEQUENCE',
          identityId: resolved.identity.id,
          customerId: resolved.customerId,
          leadId,
          assignedEmployeeId: assignee,
          contextSummary: `Demande RDV ${appointmentReq.reference} (${companyName})`,
        });
      }

      await this.identityService.appendTimelineEvent({
        identityId: resolved.identity.id,
        customerId: resolved.customerId,
        leadId,
        eventCategory: 'APPOINTMENT',
        eventType: 'APPOINTMENT_REQUEST_CAPTURED',
        title: `Demande Prendre Rendez-vous ${appointmentReq.reference} (${detectedServiceType})`,
        description: `Client existant: ${isExistingCustomer ? 'Oui' : 'Non'}. Proposition de creneau prete.`,
      });

      const updatedEvent = await this.prisma.acquisitionEvent.update({
        where: { id: acqEvent.id },
        data: {
          identityId: resolved.identity.id,
          contactId: resolved.contact?.id || null,
          leadId,
          customerId: resolved.customerId,
          processingStatus: AcquisitionProcessingStatus.PROCESSED,
          errorMessage: null,
          processedAt: new Date(),
        },
      });

      this.automations
        .triggerEvent(
          AutomationTriggerType.APPOINTMENT_REQUEST,
          acqEvent.idempotencyKey,
          {
            appointmentRequestId: appointmentReq.id,
            leadId,
            customerId: resolved.customerId,
            companyName,
            email,
            phone,
            serviceType: detectedServiceType,
          },
          { trustedSystem: true },
        )
        .catch((err) => {
          this.logger.warn(`Post-capture APPOINTMENT_REQUEST trigger deferred/failed: ${(err as Error).message}`);
        });

      return {
        deduplicated: false,
        acquisitionEvent: updatedEvent,
        identity: resolved.identity,
        isExistingCustomer,
        leadId,
        appointmentRequest: appointmentReq,
        appointmentConfirmedAutomatically: false,
        availableSlots: availability.availableSlots,
      };
    } catch (err) {
      // Scenario 7: AI service unavailable -> keep stored event, create manual review task, enqueue safe retry!
      const errMsg = (err as Error).message || 'AI classification failed';
      const updatedEvent = await this.prisma.acquisitionEvent.update({
        where: { id: acqEvent.id },
        data: {
          identityId: resolved.identity.id,
          contactId: resolved.contact?.id || null,
          leadId,
          customerId: resolved.customerId,
          processingStatus: AcquisitionProcessingStatus.NEEDS_MANUAL_REVIEW,
          retryCount: { increment: 1 },
          errorMessage: errMsg,
        },
      });

      const reviewTask = await this.prisma.task.create({
        data: {
          title: `Revue manuelle requise (IA indisponible) : RDV ${companyName}`,
          description: `Evenement ${acqEvent.reference} conserve en base (${errMsg}). Message client : ${message}`,
          taskType: TaskType.FOLLOW_UP,
          priority: PriorityLevel.CRITICAL,
          assigneeId: assignee,
          dueAt: new Date(Date.now() + 2 * 3600 * 1000),
          leadId,
          customerId: resolved.customerId,
          contactId: resolved.contact?.id || null,
        },
      });

      // Enqueue delayed background retry job (idempotent key prevents duplicate retries)
      const retryJob = await this.jobs.enqueue({
        queueName: 'lifecycle-acquisition',
        jobName: 'retry-event',
        payload: { acquisitionEventId: acqEvent.id },
        idempotencyKey: `acq-retry:${acqEvent.id}`,
        maxAttempts: 3,
        delayMs: 30_000,
      });

      return {
        deduplicated: false,
        degradedMode: true,
        acquisitionEvent: updatedEvent,
        identity: resolved.identity,
        leadId,
        appointmentRequest: appointmentReq,
        manualReviewTaskId: reviewTask.id,
        scheduledRetryJobId: retryJob.id,
      };
    }
  }

  /**
   * Universal Lead Acquisition Engine supporting Website, Outlook, WhatsApp, Facebook, LinkedIn, CSV, API, Manual.
   */
  async ingestUniversalEvent(input: {
    externalReference?: string;
    sourceCode: string;
    channel: string;
    campaignName?: string;
    fullName?: string;
    companyName?: string;
    email?: string;
    phone?: string;
    message?: string;
    consentGranted?: boolean;
    isMarketingOnly?: boolean;
    simulateAiUnavailable?: boolean;
  }) {
    const email = this.identityService.normalizeEmail(input.email);
    const phone = this.identityService.normalizePhone(input.phone);
    const idempotencyKey =
      input.externalReference ||
      `univ:${input.sourceCode}:${email || phone || Date.now()}:${this.crypto.sha256(input.message || '').slice(0, 10)}`;

    const existing = await this.prisma.acquisitionEvent.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      return { deduplicated: true, acquisitionEvent: existing };
    }

    const acqRef = await this.nextCode('ACQ', () => this.prisma.acquisitionEvent.count());
    const acqEvent = await this.prisma.acquisitionEvent.create({
      data: {
        reference: acqRef,
        idempotencyKey,
        sourceCode: input.sourceCode.toUpperCase(),
        channel: input.channel.toUpperCase(),
        campaignName: input.campaignName || null,
        externalReference: input.externalReference || null,
        originalMessage: input.message || '',
        rawPayloadJson: input as unknown as Prisma.InputJsonValue,
        consentGranted: Boolean(input.consentGranted),
        captchaVerified: true,
        processingStatus: AcquisitionProcessingStatus.STORED,
      },
    });

    const resolved = await this.identityService.resolveOrCreateIdentity({
      email,
      phone,
      companyName: input.companyName,
      contactName: input.fullName || input.companyName,
      channel: input.channel.toUpperCase(),
      isMarketingOnly: Boolean(input.isMarketingOnly),
    });

    let leadId: string | null = null;
    if (!input.isMarketingOnly) {
      const existingLead = await this.prisma.lead.findFirst({
        where: {
          deletedAt: null,
          status: { notIn: ['WON', 'LOST', 'MERGED'] },
          OR: [
            ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
            ...(phone ? [{ phone }] : []),
          ],
        },
      });
      if (existingLead) {
        leadId = existingLead.id;
      } else {
        const created = await this.crm.createLead({
          fullName: input.fullName || input.companyName || email || phone || acqRef,
          email: email || undefined,
          phone: phone || undefined,
          companyName: input.companyName,
          sourceCode: input.sourceCode.toUpperCase(),
          summaryNotes: input.message || '',
          externalSubmissionId: idempotencyKey,
        });
        leadId = created.lead.id;
      }
    }

    try {
      if (input.simulateAiUnavailable) {
        throw new Error('AI_PROVIDER_TEMPORARILY_UNAVAILABLE');
      }

      if (leadId && input.message) {
        const aiExec = await this.ai.executeAgent('lead-agent', {
          email,
          phone,
          companyName: input.companyName,
          text: input.message,
        });
        const out = (aiExec.outputStructuredJson as Record<string, any>) || {};
        if (out.matchedCategoryId) {
          await this.prisma.lead.update({
            where: { id: leadId },
            data: {
              interestedCategoryId: out.matchedCategoryId,
              interestedProgrammeId: out.recommendedProgrammeId || undefined,
              status: 'CLASSIFIED',
            },
          });
        }
      }

      const finalEvent = await this.prisma.acquisitionEvent.update({
        where: { id: acqEvent.id },
        data: {
          identityId: resolved.identity.id,
          contactId: resolved.contact?.id || null,
          leadId,
          customerId: resolved.customerId,
          processingStatus: AcquisitionProcessingStatus.PROCESSED,
          processedAt: new Date(),
        },
      });

      return { deduplicated: false, acquisitionEvent: finalEvent, identity: resolved.identity, leadId };
    } catch (err) {
      const reviewTask = await this.prisma.task.create({
        data: {
          title: `Qualification manuelle requise (${input.sourceCode}) : ${input.companyName || input.fullName || email}`,
          description: `Erreur IA (${(err as Error).message}). Evenement ${acqEvent.reference} en file de revue.`,
          taskType: TaskType.FOLLOW_UP,
          priority: PriorityLevel.HIGH,
          leadId,
          customerId: resolved.customerId,
        },
      });

      const degraded = await this.prisma.acquisitionEvent.update({
        where: { id: acqEvent.id },
        data: {
          identityId: resolved.identity.id,
          contactId: resolved.contact?.id || null,
          leadId,
          customerId: resolved.customerId,
          processingStatus: AcquisitionProcessingStatus.NEEDS_MANUAL_REVIEW,
          retryCount: { increment: 1 },
          errorMessage: (err as Error).message,
        },
      });

      return {
        deduplicated: false,
        degradedMode: true,
        acquisitionEvent: degraded,
        identity: resolved.identity,
        leadId,
        manualReviewTaskId: reviewTask.id,
      };
    }
  }

  /**
   * Safe manual or queued replay of a failed / NEEDS_MANUAL_REVIEW AcquisitionEvent.
   * Never creates duplicate customers, contacts, leads, or messages.
   */
  async replayAcquisitionEvent(acquisitionEventId: string) {
    const ev = await this.prisma.acquisitionEvent.findUnique({
      where: { id: acquisitionEventId },
    });
    if (!ev) throw new NotFoundException('Acquisition event not found');

    if (ev.formType === 'PRENDRE_RDV') {
      return this.processStoredRdvAcquisitionEvent(ev.id, false);
    }

    if (ev.leadId) {
      const aiExec = await this.ai.executeAgent('lead-agent', {
        text: ev.originalMessage || JSON.stringify(ev.rawPayloadJson),
      });
      const out = (aiExec.outputStructuredJson as Record<string, any>) || {};
      if (out.matchedCategoryId) {
        await this.prisma.lead.update({
          where: { id: ev.leadId },
          data: {
            interestedCategoryId: out.matchedCategoryId,
            interestedProgrammeId: out.recommendedProgrammeId || undefined,
            status: 'CLASSIFIED',
          },
        });
      }
    }

    const updated = await this.prisma.acquisitionEvent.update({
      where: { id: ev.id },
      data: {
        processingStatus: AcquisitionProcessingStatus.PROCESSED,
        errorMessage: null,
        processedAt: new Date(),
      },
    });

    return { replayed: true, acquisitionEvent: updated };
  }

  async listAcquisitionEvents(status?: AcquisitionProcessingStatus) {
    return this.prisma.acquisitionEvent.findMany({
      where: status ? { processingStatus: status } : {},
      include: {
        identity: { select: { id: true, reference: true, displayName: true } },
        lead: { select: { id: true, reference: true, status: true } },
      },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    });
  }

  listWebsiteFormOptions() {
    return INNOV_MAROC_WEBSITE_OPTIONS;
  }
}
