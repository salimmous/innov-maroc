import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityType, QuotationStatus, RegistrationStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AiOrchestratorService } from '../ai/ai.module';
import { IdentityService } from './identity.service';
import { FollowUpService } from './followup.service';

@Injectable()
export class TrainingSalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiOrchestratorService,
    private readonly identityService: IdentityService,
    private readonly followUpService: FollowUpService,
  ) {}

  private async nextCode(
    prefix: string,
    modelCountFn: () => Promise<number>,
    tx?: any,
  ): Promise<string> {
    return this.prisma.nextDocumentReference(prefix, modelCountFn, tx);
  }

  /**
   * Section 10: Training Sales Automation
   * Searches ONLY verified INNOV MAROC categories, programmes, scheduled sessions, conflict-free trainers,
   * and verified prices (never invents availability, prices, trainer names, dates, or certifications).
   */
  async recommendAndPrepareProposal(
    input: {
      customerId?: string;
      leadId?: string;
      query: string;
      requestedFormat?: 'INTER_COMPANY' | 'IN_COMPANY' | 'CUSTOM';
      participantCount?: number;
      preferredCity?: string;
      csfRequested?: boolean;
      prepareDraftQuotation?: boolean;
    },
    actorUserId: string,
  ) {
    const catalogueMatch = await this.ai.searchVerifiedCatalogue(input.query, 5);
    const matchedCategory = catalogueMatch.matchedCategory;
    const programmes = catalogueMatch.programmes;
    const primaryProgramme = programmes[0] || null;

    // Check real upcoming sessions for matched programmes
    const programmeIds = programmes.map((p) => p.id);
    const availableSessions = programmeIds.length
      ? await this.prisma.trainingSession.findMany({
          where: {
            deletedAt: null,
            programmeId: { in: programmeIds },
            startDate: { gte: new Date() },
            status: { in: ['PLANNED', 'OPEN', 'CONFIRMED'] },
          },
          include: {
            trainer: { select: { id: true, firstName: true, lastName: true, specialtiesJson: true } },
            location: { select: { name: true, city: true } },
            _count: { select: { registrations: true } },
          },
          orderBy: { startDate: 'asc' },
          take: 10,
        })
      : [];

    // Check active verified trainers
    const activeTrainers = await this.prisma.trainer.findMany({
      where: { deletedAt: null, isActive: true },
      select: { id: true, firstName: true, lastName: true, roleType: true },
      take: 10,
    });

    // Identify missing customer requirements honestly
    const missingInformation: string[] = [];
    if (!input.requestedFormat) missingInformation.push('Format souhaite (Inter-entreprises vs Intra-entreprise)');
    if (!input.participantCount) missingInformation.push('Nombre exact de participants a former');
    if (!input.preferredCity) missingInformation.push('Ville / site souhaites ou distanciel');
    if (input.csfRequested === undefined) missingInformation.push('Recours aux Contrats Speciaux de Formation (CSF / OFPPT)');

    const verifiedPricing = primaryProgramme
      ? {
          programmeReference: primaryProgramme.reference,
          programmeTitle: primaryProgramme.title,
          durationDays: primaryProgramme.durationDays,
          verifiedInterMadHt: primaryProgramme.priceInterMad ? Number(primaryProgramme.priceInterMad) : null,
          verifiedIntraMadHt: primaryProgramme.priceIntraMad ? Number(primaryProgramme.priceIntraMad) : null,
          pricingDisclosure:
            primaryProgramme.priceInterMad || primaryProgramme.priceIntraMad
              ? 'Tarif catalogue verifie HT (hors TVA 20%)'
              : 'Tarif non publie au catalogue public : chiffrage Sur devis soumis a validation direction',
        }
      : null;

    // Resolve customer if provided or via lead
    let customerId = input.customerId || null;
    if (!customerId && input.leadId) {
      const lead = await this.prisma.lead.findUnique({ where: { id: input.leadId } });
      customerId = lead?.customerId || null;
    }

    let opportunity = null;
    let draftQuotation = null;

    if (customerId) {
      const customer = await this.prisma.customer.findUnique({ where: { id: customerId } });
      if (customer) {
        const oppRef = await this.nextCode('OPP', () => this.prisma.opportunity.count());
        const unitVerifiedPrice =
          input.requestedFormat === 'IN_COMPANY'
            ? Number(primaryProgramme?.priceIntraMad ?? 0)
            : Number(primaryProgramme?.priceInterMad ?? 0);
        const estimatedAmount =
          unitVerifiedPrice > 0
            ? unitVerifiedPrice * Math.max(1, input.requestedFormat === 'IN_COMPANY' ? 1 : Number(input.participantCount || 1))
            : 0;

        opportunity = await this.prisma.opportunity.create({
          data: {
            reference: oppRef,
            title: primaryProgramme
              ? `${customer.displayName} - ${primaryProgramme.reference} ${primaryProgramme.title}`
              : `${customer.displayName} - Projet Formation`,
            customerId: customer.id,
            companyId: customer.companyId,
            contactId: customer.contactId,
            leadId: input.leadId || null,
            ownerId: customer.accountManagerId || actorUserId,
            amountMad: estimatedAmount,
            probability: 55,
            lifecycleStageCode: input.prepareDraftQuotation ? 'PROPOSAL_PREPARATION' : 'NEEDS_ANALYSIS',
            csfDossier: Boolean(input.csfRequested),
            nextAction:
              missingInformation.length > 0
                ? `Collecter les informations manquantes (${missingInformation[0]})`
                : 'Valider et transmettre le devis commercial',
            nextActionAt: new Date(Date.now() + 24 * 3600 * 1000),
          },
        });

        if (input.prepareDraftQuotation && primaryProgramme && unitVerifiedPrice > 0) {
          const taxCfg = await this.prisma.taxConfiguration.findFirst({
            where: { isDefault: true, isActive: true },
          });
          const taxRate = Number(taxCfg?.ratePercent ?? 20);
          const qty = input.requestedFormat === 'IN_COMPANY' ? 1 : Math.max(1, Number(input.participantCount || 1));
          const subtotalHt = Number((unitVerifiedPrice * qty).toFixed(2));
          const taxAmount = Number(((subtotalHt * taxRate) / 100).toFixed(2));
          const totalTtc = Number((subtotalHt + taxAmount).toFixed(2));
          const quoteRef = await this.nextCode('DEV', () => this.prisma.quotation.count());

          draftQuotation = await this.prisma.quotation.create({
            data: {
              reference: quoteRef,
              customerId: customer.id,
              companyId: customer.companyId,
              contactId: customer.contactId,
              leadId: input.leadId || null,
              opportunityId: opportunity.id,
              relatedProgrammeId: primaryProgramme.id,
              relatedSessionId: availableSessions[0]?.id || null,
              taxConfigId: taxCfg?.id || null,
              validUntil: new Date(Date.now() + 30 * 24 * 3600 * 1000),
              subtotalHt,
              taxRatePercent: taxRate,
              taxAmount,
              totalTtc,
              csfMention: Boolean(input.csfRequested),
              status: QuotationStatus.PENDING_APPROVAL,
              assignedEmployeeId: customer.accountManagerId || actorUserId,
              notes: 'Brouillon genere a partir des tarifs verifies du catalogue INNOV MAROC (approbation requise avant envoi).',
              items: {
                create: [
                  {
                    programmeId: primaryProgramme.id,
                    description: `${primaryProgramme.reference} - ${primaryProgramme.title} (${primaryProgramme.durationDays}j)`,
                    quantity: qty,
                    unitPriceMad: unitVerifiedPrice,
                    taxRatePercent: taxRate,
                    lineTotalHt: subtotalHt,
                    lineTotalTtc: totalTtc,
                  },
                ],
              },
            },
            include: { items: true },
          });
        }

        await this.followUpService.scheduleSequence({
          ruleCode: 'COMMERCIAL_STANDARD_SEQUENCE',
          customerId: customer.id,
          opportunityId: opportunity.id,
          leadId: input.leadId || null,
          quotationId: draftQuotation?.id || null,
          assignedEmployeeId: customer.accountManagerId || actorUserId,
          contextSummary: opportunity.title,
        });
      }
    }

    const recommendationText = primaryProgramme
      ? [
          `Categorie identifiee : ${matchedCategory?.name || primaryProgramme.category.name} (Pole ${primaryProgramme.category.pole.name}).`,
          `Programme verifie recommande : ${primaryProgramme.reference} - "${primaryProgramme.title}" (${primaryProgramme.durationDays} jours).`,
          availableSessions.length > 0
            ? `${availableSessions.length} session(s) planifiee(s) disponible(s) (prochaine : ${availableSessions[0].startDate.toISOString().slice(0, 10)}).`
            : `Aucune session inter ouverte a ce jour sur ce code ; planification Intra-entreprise sur-mesure possible avec nos ${activeTrainers.length} formateur(s) referencie(s).`,
          verifiedPricing?.pricingDisclosure || '',
        ].join(' ')
      : 'Aucun programme exact trouve sur ces mots-cles ; orientation vers un cadrage sur-mesure par notre pole pedagogique.';

    return {
      matchedCategory: matchedCategory
        ? { id: matchedCategory.id, name: matchedCategory.name, slug: matchedCategory.slug }
        : null,
      recommendedProgrammes: programmes.map((p) => ({
        id: p.id,
        reference: p.reference,
        title: p.title,
        durationDays: p.durationDays,
        priceInterMad: p.priceInterMad ? Number(p.priceInterMad) : null,
        priceIntraMad: p.priceIntraMad ? Number(p.priceIntraMad) : null,
      })),
      availableSessions: availableSessions.map((s) => ({
        id: s.id,
        reference: s.reference,
        startDate: s.startDate,
        endDate: s.endDate,
        seatsRemaining: Math.max(0, s.capacity - s._count.registrations),
        trainer: s.trainer ? `${s.trainer.firstName} ${s.trainer.lastName}` : null,
        location: s.location?.name || null,
      })),
      verifiedTrainersCount: activeTrainers.length,
      verifiedPricing,
      missingInformation,
      recommendationText,
      opportunity,
      draftQuotation,
    };
  }

  /**
   * Converts an accepted commercial Opportunity into real Training Registrations.
   */
  async convertOpportunityToRegistrations(
    opportunityId: string,
    input: {
      sessionId: string;
      participants: Array<{ firstName: string; lastName: string; email: string; phone?: string; jobTitle?: string }>;
    },
    actorUserId: string,
  ) {
    if (!input.participants?.length) {
      throw new BadRequestException('At least one participant is required');
    }

    const { opp, session, createdRegistrations } = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "training_sessions" WHERE id = ${input.sessionId}::uuid FOR UPDATE`;
      const oppRecord = await tx.opportunity.findUnique({ where: { id: opportunityId } });
      if (!oppRecord) throw new NotFoundException('Opportunity not found');

      const sessionRecord = await tx.trainingSession.findUnique({
        where: { id: input.sessionId },
      });
      if (!sessionRecord) throw new NotFoundException('Training session not found');

      let currentConfirmed = await tx.registration.count({
        where: {
          sessionId: sessionRecord.id,
          status: { in: [RegistrationStatus.CONFIRMED, RegistrationStatus.COMPLETED] },
        },
      });

      const created: any[] = [];
      for (const p of input.participants) {
        const participantEmail = p.email.trim().toLowerCase();
        let participant = await tx.participant.findFirst({
          where: { email: { equals: participantEmail, mode: 'insensitive' } },
        });
        if (!participant) {
          participant = await tx.participant.create({
            data: {
              companyId: oppRecord.companyId,
              contactId: oppRecord.contactId,
              firstName: p.firstName.trim(),
              lastName: p.lastName.trim(),
              email: participantEmail,
              phone: p.phone || null,
              jobTitle: p.jobTitle || null,
            },
          });
        }

        const existingReg = await tx.registration.findFirst({
          where: {
            sessionId: sessionRecord.id,
            participantId: participant.id,
            status: { not: RegistrationStatus.CANCELLED },
          },
        });
        if (existingReg) {
          created.push(existingReg);
          continue;
        }

        const hasSeat = currentConfirmed < sessionRecord.capacity;
        if (hasSeat) currentConfirmed++;
        const regRef = await this.nextCode('REG', () => tx.registration.count(), tx);

        const reg = await tx.registration.create({
          data: {
            reference: regRef,
            sessionId: sessionRecord.id,
            participantId: participant.id,
            customerId: oppRecord.customerId,
            companyId: oppRecord.companyId,
            leadId: oppRecord.leadId,
            status: hasSeat ? RegistrationStatus.CONFIRMED : RegistrationStatus.WAITLISTED,
            confirmedAt: hasSeat ? new Date() : null,
          },
          include: { participant: true },
        });
        created.push(reg);
      }

      await tx.opportunity.update({
        where: { id: oppRecord.id },
        data: {
          status: 'WON',
          probability: 100,
          lifecycleStageCode: 'TRAINING_REGISTERED',
          lastInteractionAt: new Date(),
        },
      });

      await tx.activity.create({
        data: {
          type: ActivityType.REGISTRATION_CREATED,
          summary: `Opportunite ${oppRecord.reference} convertie en ${created.length} inscription(s) sur session ${sessionRecord.reference}`,
          actorUserId,
          customerId: oppRecord.customerId,
          opportunityId: oppRecord.id,
        },
      });

      return { opp: oppRecord, session: sessionRecord, createdRegistrations: created };
    });

    await this.followUpService.stopActiveFollowUps({
      opportunityId: opp.id,
      customerId: opp.customerId,
      stopReason: 'OPPORTUNITY_WON',
      actorUserId,
      recalculateNextActionText: 'Suivre la presence et la certification des participants inscrits',
    });

    await this.identityService.appendTimelineEvent({
      customerId: opp.customerId,
      leadId: opp.leadId,
      opportunityId: opp.id,
      eventCategory: 'TRAINING',
      eventType: 'OPPORTUNITY_CONVERTED_TO_REGISTRATIONS',
      title: `${createdRegistrations.length} participant(s) inscrit(s) sur ${session.reference}`,
      actorUserId,
    });

    return { opportunityId: opp.id, registrations: createdRegistrations };
  }
}
