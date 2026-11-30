import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AiAutonomyLevel,
  AiExecutionStatus,
  ApprovalStatus,
  InvoiceStatus,
  KnowledgeSection,
  LanguageCode,
  LeadStatus,
  PriorityLevel,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { RealtimeGateway } from '../realtime/realtime.module';
import { AiPolicyGuardService } from './ai-policy-guard.service';
import { AiModelGatewayService } from './ai-model-gateway.service';
import { SkillsRegistryService } from './skills-registry.service';
import { CustomerMemoryService } from './customer-memory.service';
import { AiEvaluationService } from './ai-evaluation.service';
import { AiWorkforceService } from './ai-workforce.service';
import { AiWorkforceController } from './ai-workforce.controller';
import {
  HandoverAiExecutionDto,
  OrchestrateAiDto,
  PauseAgentDto,
  ReviewAiExecutionDto,
  UpdateAgentConfigDto,
  UpsertKnowledgeDocDto,
} from './dto/workforce.dto';

const sharedPolicyGuard = new AiPolicyGuardService();

@Injectable()
export class AiOrchestratorService {
  private readonly logger = new Logger(AiOrchestratorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly policyGuard?: AiPolicyGuardService,
    @Optional() private readonly gateway?: AiModelGatewayService,
    @Optional() private readonly memory?: CustomerMemoryService,
  ) {}

  private get guard(): AiPolicyGuardService {
    return this.policyGuard || sharedPolicyGuard;
  }

  detectLanguage(text: string): LanguageCode {
    return this.guard.detectLanguage(text);
  }

  containsCommercialCommitment(text: string): boolean {
    return this.guard.containsCommercialCommitment(text);
  }

  redactPiiForCndp(text: string): { sanitized: string; redactions: number } {
    return this.guard.redactPiiForCndp(text);
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length || a.length === 0) return 0;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  private computeTrigramSimilarity(a: string, b: string): number {
    const normalize = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const trigrams = (s: string): Set<string> => {
      const padded = `  ${normalize(s)}  `;
      const set = new Set<string>();
      for (let i = 0; i <= padded.length - 3; i++) {
        set.add(padded.slice(i, i + 3));
      }
      return set;
    };
    const setA = trigrams(a);
    const setB = trigrams(b);
    if (setA.size === 0 || setB.size === 0) return 0;
    let intersection = 0;
    for (const tri of setA) {
      if (setB.has(tri)) intersection++;
    }
    return intersection / Math.sqrt(setA.size * setB.size);
  }

  async searchKnowledge(query: string, sections?: KnowledgeSection[]) {
    const docs = await this.prisma.knowledgeDocument.findMany({
      where: {
        isActive: true,
        isVerified: true,
        ...(sections?.length ? { section: { in: sections } } : {}),
      },
    });

    const normQuery = query
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const terms = normQuery
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 3);

    const scored = docs.map((doc) => {
      const normTitle = doc.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const normBody = `${normTitle} ${String(doc.content || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')}`;
      let lexicalScore = 0;
      for (const term of terms) {
        if (normTitle.includes(term)) lexicalScore += 3;
        else if (normBody.includes(term)) lexicalScore += 1;
      }
      const semanticScore = this.computeTrigramSimilarity(query, `${doc.title} ${doc.content}`);
      return {
        id: doc.id,
        section: doc.section,
        slug: doc.slug,
        title: doc.title,
        content: doc.content,
        score: Math.round((lexicalScore + semanticScore * 4) * 1000) / 1000,
      };
    });

    return scored.sort((a, b) => b.score - a.score).slice(0, 6);
  }

  async searchVerifiedCatalogue(query: string, limit = 5) {
    const cleaned = query.trim();
    const tokens = cleaned
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !['formation', 'pour', 'dans', 'avec', 'entreprise', 'maroc', 'bonjour', 'devis'].includes(w));

    const categories = await this.prisma.trainingCategory.findMany({
      where: { isActive: true },
      include: { pole: true },
    });

    let matchedCategory = categories.find((cat) => {
      const target = `${cat.name} ${cat.keywords} ${cat.slug}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return tokens.some((tk) => target.includes(tk));
    });

    const programmes = await this.prisma.trainingProgramme.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        ...(tokens.length > 0
          ? {
              OR: tokens.slice(0, 4).flatMap((tk) => [
                { title: { contains: tk, mode: 'insensitive' as const } },
                { subcategoryLabel: { contains: tk, mode: 'insensitive' as const } },
                { reference: { equals: tk.toUpperCase() } },
              ]),
            }
          : matchedCategory
            ? { categoryId: matchedCategory.id }
            : {}),
      },
      include: { category: { include: { pole: true } } },
      take: limit,
    });

    if (!matchedCategory && programmes[0]) {
      matchedCategory = programmes[0].category;
    }

    return { matchedCategory: matchedCategory || null, programmes };
  }

  async executeAgent(
    agentSlug: string,
    input: Record<string, any>,
    triggeredByUserId?: string,
    orchestratorTraceId = randomUUID(),
  ) {
    const startMs = Date.now();
    const agent = await this.prisma.aiAgent.findUnique({ where: { slug: agentSlug } });
    if (!agent) throw new NotFoundException(`AI Agent '${agentSlug}' not found`);
    if (!agent.isActive) {
      throw new BadRequestException(`AI Agent '${agent.name}' is currently disabled`);
    }
    if (agent.isPaused) {
      throw new BadRequestException(
        `AI Agent '${agent.name}' is currently paused${agent.pausedReason ? `: ${agent.pausedReason}` : ''}`,
      );
    }

    const execution = await this.prisma.aiAgentExecution.create({
      data: {
        agentId: agent.id,
        orchestratorTraceId,
        triggeredByUserId: triggeredByUserId || null,
        inputPayloadJson: input,
        status: AiExecutionStatus.RUNNING,
      },
    });

    const toolCalls: Array<{ tool: string; summary: string }> = [];

    try {
      const sections = (agent.knowledgeSectionsJson as KnowledgeSection[]) || [];
      const queryText = String(
        input.text || input.bodyText || input.query || input.subject || input.fullName || 'INNOV MAROC',
      );

      const injectionCheck = this.guard.inspectPromptInjection(queryText);
      if (injectionCheck.blocked) {
        const blockedExec = await this.prisma.aiAgentExecution.update({
          where: { id: execution.id },
          data: {
            status: AiExecutionStatus.BLOCKED_POLICY,
            approvalStatus: ApprovalStatus.REJECTED,
            injectionFlagged: true,
            policyVerdict: 'BLOCKED',
            errorMessage: `Prompt injection blocked (${injectionCheck.matchedPatterns.join(', ')})`,
            outputStructuredJson: {
              blocked: true,
              matchedPatterns: injectionCheck.matchedPatterns,
            },
            latencyMs: Date.now() - startMs,
          },
          include: { agent: { select: { id: true, slug: true, name: true, autonomyLevel: true } } },
        });
        return blockedExec;
      }

      const knowledge = await this.searchKnowledge(queryText, sections);
      toolCalls.push({
        tool: 'search_knowledge',
        summary: `Retrieved ${knowledge.length} verified policy sections`,
      });

      const catalogueMatch = await this.searchVerifiedCatalogue(queryText, 5);
      if ((agent.allowedToolsJson as string[]).includes('search_catalogue')) {
        toolCalls.push({
          tool: 'search_catalogue',
          summary: `Matched category=${catalogueMatch.matchedCategory?.name || 'none'}, programmes=${catalogueMatch.programmes.length}`,
        });
      }

      const memLookup = this.memory
        ? await this.memory
            .retrieveForAgent(
              { readCustomerMemory: true },
              {
                customerId: input.customerId ? String(input.customerId) : undefined,
                identityId: input.identityId ? String(input.identityId) : undefined,
              },
              4,
            )
            .catch(() => ({ allowed: true, entries: [] as Array<{ memoryType: string; summary: string }> }))
        : { allowed: true, entries: [] as Array<{ memoryType: string; summary: string }> };
      const memContext = memLookup.entries || [];
      if (memContext.length > 0) {
        toolCalls.push({
          tool: 'retrieve_customer_memory',
          summary: `Loaded ${memContext.length} prior customer memory entries`,
        });
      }

      let outputStructured: Record<string, any> = {};
      let promptTokens = 0;
      let completionTokens = 0;
      let providerUsed = 'DETERMINISTIC_POLICY_FALLBACK';
      let modelUsed = agent.modelName || 'deterministic-policy-v2';
      let estimatedCostUsd = 0;

      const privacySetting = await this.prisma.systemSetting
        .findUnique({
          where: { key: 'governance_and_privacy' },
        })
        .catch(() => null);
      const cndpActive =
        (privacySetting?.valueJson as any)?.cndpLaw0908PiiRedactionForExternalAi !== false;
      const promptInput = cndpActive
        ? this.redactPiiForCndp(JSON.stringify(input)).sanitized
        : JSON.stringify(input);

      if (this.gateway) {
        const knowledgeContext = knowledge
          .map((k) => `[${k.section}] ${k.title}: ${k.content}`)
          .join('\n');
        const catalogueContext = catalogueMatch.programmes
          .map(
            (p) =>
              `- ${p.reference}: ${p.title} (${p.durationDays}j, categorie: ${p.category.name}, tarif inter: ${p.priceInterMad ? `${p.priceInterMad} MAD` : 'Sur devis'})`,
          )
          .join('\n');
        const memorySection =
          memContext.length > 0
            ? `\n\nMEMOIRE CLIENT:\n${memContext.map((m) => `- [${m.memoryType}] ${m.summary}`).join('\n')}`
            : '';

        const gwRes = await this.gateway.generate({
          taskTier: agentSlug.includes('lead') ? 'FAST_CLASSIFICATION' : 'BALANCED_EXECUTION',
          systemPrompt: `${agent.systemPrompt}\nRegle stricte: Tu es un assistant IA officiel d'INNOV MAROC. Ne jamais pretender etre humain.\n\nCONNAISSANCES VERIFIEES INNOV MAROC:\n${knowledgeContext}\n\nCATALOGUE VERIFIE:\n${catalogueContext || 'Aucun module exact trouve; proposer orientation sur devis.'}${memorySection}\n\nRetourne strictement un objet JSON valide.`,
          userPrompt: promptInput,
          maxTokens: agent.maxTokens || 1000,
          temperature: Number(agent.temperature ?? 0.2),
          agentId: agent.id,
        });

        providerUsed = gwRes.providerUsed;
        modelUsed = gwRes.modelUsed;
        promptTokens = gwRes.promptTokens;
        completionTokens = gwRes.completionTokens;
        estimatedCostUsd = gwRes.estimatedCostUsd;

        if (gwRes.text) {
          try {
            const jsonMatch = gwRes.text.match(/\{[\s\S]*\}/);
            outputStructured = {
              providerMode: `${gwRes.providerUsed}:${gwRes.modelUsed}`,
              ...JSON.parse(jsonMatch ? jsonMatch[0] : gwRes.text),
            };
          } catch {
            outputStructured = await this.executeDeterministicDomainLogic(
              agent.slug,
              input,
              catalogueMatch,
              knowledge,
              toolCalls,
            );
          }
        } else {
          outputStructured = await this.executeDeterministicDomainLogic(
            agent.slug,
            input,
            catalogueMatch,
            knowledge,
            toolCalls,
          );
        }
      } else {
        outputStructured = await this.executeDeterministicDomainLogic(
          agent.slug,
          input,
          catalogueMatch,
          knowledge,
          toolCalls,
        );
      }

      const draftText = String(
        outputStructured.suggestedReply || outputStructured.draftBody || outputStructured.message || '',
      );
      const hasOffer = this.containsCommercialCommitment(draftText);
      const violatesHumanDisclosure = this.guard.violatesHumanDisclosure(draftText);
      const hasSensitiveEscalation =
        Boolean(outputStructured.escalateToHuman) || violatesHumanDisclosure;
      const needsApproval = Boolean(
        agent.requiresHumanApproval ||
          hasOffer ||
          hasSensitiveEscalation ||
          (agent.autonomyLevel === AiAutonomyLevel.LEVEL_2_SUPERVISED && draftText.length > 0),
      );
      const totalTokens = promptTokens + completionTokens;
      if (estimatedCostUsd === 0 && totalTokens > 0) {
        estimatedCostUsd = Number(((totalTokens / 1_000_000) * 0.35).toFixed(6));
      }
      const latencyMs = Date.now() - startMs;

      const finalExec = await this.prisma.aiAgentExecution.update({
        where: { id: execution.id },
        data: {
          outputStructuredJson: {
            ...outputStructured,
            autonomyLevel: agent.autonomyLevel,
            providerUsed,
            modelUsed,
          },
          toolCallsJson: toolCalls,
          status: needsApproval
            ? AiExecutionStatus.WAITING_APPROVAL
            : AiExecutionStatus.COMPLETED,
          approvalStatus: needsApproval
            ? ApprovalStatus.PENDING_APPROVAL
            : ApprovalStatus.NOT_REQUIRED,
          providerUsed,
          modelUsed,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostUsd,
          latencyMs,
        },
        include: { agent: { select: { id: true, slug: true, name: true, autonomyLevel: true } } },
      });

      if (needsApproval) {
        const sensitivityReason = hasOffer
          ? 'Engagement tarifaire / offre chiffree detectee'
          : hasSensitiveEscalation
            ? 'Reclamation ou demande sensible'
            : `Gouvernance agent (${agent.autonomyLevel})`;

        await this.prisma.aiApproval.create({
          data: {
            executionId: finalExec.id,
            agentSlug: agent.slug,
            autonomyLevel: agent.autonomyLevel,
            actionType: String(outputStructured.intent || 'AGENT_OUTPUT_REVIEW'),
            channel: String(input.channel || (agent.slug.includes('whatsapp') ? 'WHATSAPP' : 'EMAIL')),
            sensitivityReason,
            proposedPayloadJson: outputStructured,
            status: ApprovalStatus.PENDING_APPROVAL,
          },
        });

        this.realtime.broadcastEvent('ai:approval_required', {
          executionId: finalExec.id,
          agentName: agent.name,
        });
      }

      return finalExec;
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      await this.prisma.aiAgentExecution.update({
        where: { id: execution.id },
        data: {
          status: AiExecutionStatus.FAILED,
          errorMessage: (err as Error).message,
          toolCallsJson: toolCalls,
          latencyMs,
        },
      });
      throw err;
    }
  }

  private async executeDeterministicDomainLogic(
    slug: string,
    input: Record<string, any>,
    catalogueMatch: { matchedCategory: any; programmes: any[] },
    knowledge: Array<{ section: string; title: string; content: string }>,
    toolCalls: Array<{ tool: string; summary: string }>,
  ): Promise<Record<string, any>> {
    const rawText = String(input.text || input.bodyText || input.query || input.subject || '');
    const lang = this.detectLanguage(rawText);
    const matchedCat = catalogueMatch.matchedCategory;
    const topProg = catalogueMatch.programmes[0] || null;
    const escalateTriggered = /\b(remise|reduction|reclamation|litige|plainte|appel d offres|marche public|humain|directeur)\b/i.test(
      rawText,
    );

    switch (slug) {
      case 'email-agent': {
        const intent = /\b(devis|tarif|prix|offre|chiffrage)\b/i.test(rawText)
          ? 'QUOTE_REQUEST'
          : /\b(inscription|inscrire|session|date)\b/i.test(rawText)
            ? 'REGISTRATION_INQUIRY'
            : escalateTriggered
              ? 'ESCALATION_OR_SPECIAL_TERMS'
              : 'CATALOGUE_INFORMATION';

        const progLine = topProg
          ? `Nous avons identifie dans notre catalogue le programme "${topProg.title}" (Ref. ${topProg.reference}, duree indicative ${topProg.durationDays} jours).`
          : matchedCat
            ? `Votre demande releve de notre pole ${matchedCat.pole?.name || 'Formation'} (${matchedCat.name}).`
            : `Nous accompagnons les entreprises en formations inter-entreprises, intra-entreprise et sur-mesure.`;

        const suggestedReply = [
          `Bonjour${input.senderName ? ` ${input.senderName}` : ''},`,
          '',
          `Nous vous remercions pour votre prise de contact aupres d'INNOV MAROC.`,
          progLine,
          '',
          `Afin d'etablir votre programme detaille (PDF) et votre proposition adaptee sous 24h, pourriez-vous nous preciser :`,
          `- Le format souhaite (Inter-entreprises, Intra-entreprise sur site, Distanciel ou Hybride)`,
          `- Le nombre estime de participants`,
          `- La periode et la ville souhaitees (ainsi que votre souhait eventuel d'accompagnement CSF / OFPPT)`,
          '',
          `Cordialement,`,
          `L'equipe INNOV MAROC | Casablanca | +212 522 247 210 | contact@innov-maroc.com`,
        ].join('\n');

        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          detectedLanguage: lang,
          intent,
          matchedCategoryId: matchedCat?.id || null,
          matchedCategoryName: matchedCat?.name || null,
          recommendedProgrammes: catalogueMatch.programmes.map((p) => ({
            id: p.id,
            reference: p.reference,
            title: p.title,
            durationDays: p.durationDays,
          })),
          escalateToHuman: escalateTriggered,
          nextAction: escalateTriggered
            ? 'Escalader au responsable commercial pour validation'
            : 'Verifier le brouillon et creer une tache de suivi 24h',
          threadSummary: rawText.slice(0, 240),
          suggestedReply,
        };
      }

      case 'whatsapp-agent': {
        const ctxNote = input.customerContext?.existingQuotationsCount
          ? ` (Suivi devis actif detecte)`
          : '';
        let suggestedReply = '';
        if (lang === LanguageCode.DARIJA) {
          suggestedReply = topProg
            ? `Salam${input.profileName ? ` ${input.profileName}` : ''}, mrhba bik f INNOV MAROC. Bkhoussous formation "${topProg.title}" (${topProg.reference})${ctxNote}, wach bghitiha Inter-entreprises wla Intra l charika dyalkom, w ch7al men mcharak ta9riban?`
            : `Salam${input.profileName ? ` ${input.profileName}` : ''}, mrhba bik f INNOV MAROC${ctxNote}. Chno howa mawdou3 l-formation li kat9elleb 3lih w ch7al men mcharak?`;
        } else if (lang === LanguageCode.AR) {
          suggestedReply = `مرحبا بكم في INNOV MAROC. بخصوص طلبكم للتكوين${topProg ? ` (${topProg.title})` : ''}، هل ترغبون في صيغة ما بين المقاولات أم داخل مقاولتكم وكم عدد المشاركين المتوقع؟`;
        } else if (lang === LanguageCode.EN) {
          suggestedReply = `Hello from INNOV MAROC. Regarding your training inquiry${topProg ? ` on "${topProg.title}" (${topProg.reference})` : ''}, do you prefer an in-company or inter-company format, and for how many participants?`;
        } else {
          suggestedReply = topProg
            ? `Bonjour${input.profileName ? ` ${input.profileName}` : ''}, bienvenue chez INNOV MAROC${ctxNote}. Pour la formation "${topProg.title}" (Ref. ${topProg.reference}), souhaitez-vous un format Intra-entreprise ou Inter-entreprises, et pour combien de participants ?`
            : `Bonjour, bienvenue chez INNOV MAROC${ctxNote}. Sur quelle thematique recherchez-vous une formation et pour combien de collaborateurs ?`;
        }

        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          detectedLanguage: lang,
          matchedCategoryId: matchedCat?.id || null,
          retrievedCustomerContext: input.customerContext || null,
          escalateToHuman: escalateTriggered,
          escalationReason: escalateTriggered
            ? 'Demande sensible (remise speciale, reclamation ou intervention humaine)'
            : null,
          suggestedReply,
        };
      }

      case 'appointment-agent': {
        const hasTrainingSignal = /\b(formation|formations|seminaire|intra|inter|csf|ofppt|session)\b/i.test(rawText);
        const hasConsultingSignal = /\b(conseil|audit|amoa|accompagnement|diagnostic)\b/i.test(rawText);
        const serviceType = hasTrainingSignal
          ? 'TRAINING'
          : hasConsultingSignal
            ? 'CONSULTING'
            : 'GENERAL_ADVISORY';
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          detectedLanguage: lang,
          intent: 'APPOINTMENT_REQUEST',
          serviceType,
          matchedCategoryId: matchedCat?.id || null,
          matchedCategoryName: matchedCat?.name || null,
          recommendedProgrammeId: topProg?.id || null,
          recommendedProgrammeTitle: topProg?.title || null,
          summary: `Demande de rendez-vous (${serviceType})${topProg ? ` autour de ${topProg.reference} - ${topProg.title}` : ''}`,
          suggestedReply: `Bonjour${input.companyName ? ` (${input.companyName})` : ''}, nous avons bien enregistre votre demande de rendez-vous (${serviceType}). Merci de nous confirmer parmi nos creneaux disponibles celui qui vous convient afin de valider definitivement l invitation.`,
        };
      }

      case 'identity-agent': {
        const pendingDupes = await this.prisma.duplicateCandidate.count({
          where: { status: 'PENDING_REVIEW' },
        });
        toolCalls.push({
          tool: 'match_identity_points',
          summary: `Inspected ${pendingDupes} pending ambiguous duplicate candidates`,
        });
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          pendingDuplicateReviews: pendingDupes,
          policy: 'NEVER_AUTO_MERGE_AMBIGUOUS_IDENTITIES',
          recommendation:
            pendingDupes > 0
              ? `${pendingDupes} doublon(s) potentiel(s) attendent une fusion manuelle dans le CRM.`
              : 'Aucun doublon ambigu en attente.',
        };
      }

      case 'sales-agent': {
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          intent: 'PROPOSAL_PREPARATION',
          matchedCategoryName: matchedCat?.name || null,
          recommendedProgramme: topProg
            ? {
                id: topProg.id,
                reference: topProg.reference,
                title: topProg.title,
                durationDays: topProg.durationDays,
                verifiedPriceInterMad: topProg.priceInterMad ? Number(topProg.priceInterMad) : null,
              }
            : null,
          requiresManagerApproval: true,
          suggestedReply: topProg
            ? `Proposition commerciale en preparation pour ${topProg.reference} - ${topProg.title} (${topProg.priceInterMad ? `${topProg.priceInterMad} MAD HT` : 'Sur devis'}). Soumise a approbation humaine avant envoi.`
            : 'Cadrage technico-commercial requis avant emission du devis.',
        };
      }

      case 'retention-agent': {
        const completedRegs = await this.prisma.registration.count({
          where: { status: 'COMPLETED' },
        });
        const inactiveCutoff = new Date(Date.now() - 60 * 24 * 3600 * 1000);
        const inactiveCustomers = await this.prisma.customer.count({
          where: {
            deletedAt: null,
            OR: [{ lastInteractionAt: { lt: inactiveCutoff } }, { lastInteractionAt: null }],
          },
        });
        toolCalls.push({
          tool: 'detect_inactive_customers',
          summary: `inactiveCustomers=${inactiveCustomers}, completedRegistrations=${completedRegs}`,
        });
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          inactiveCustomersCount: inactiveCustomers,
          completedRegistrationsCount: completedRegs,
          recommendation:
            inactiveCustomers > 0
              ? `Planifier un point bilan formation / renouvellement CSF pour ${inactiveCustomers} compte(s) sans interaction recente.`
              : 'Portefeuille clients actif.',
        };
      }

      case 'lead-agent': {
        const duplicates = await this.prisma.lead.findMany({
          where: {
            deletedAt: null,
            status: { not: LeadStatus.MERGED },
            OR: [
              ...(input.email ? [{ email: { equals: String(input.email), mode: 'insensitive' as const } }] : []),
              ...(input.phone ? [{ phone: String(input.phone) }] : []),
            ],
          },
          take: 5,
        });
        toolCalls.push({
          tool: 'detect_duplicate_leads',
          summary: `Found ${duplicates.length} matching existing leads`,
        });

        const owner = await this.prisma.user.findFirst({
          where: { isActive: true, deletedAt: null },
          orderBy: { createdAt: 'asc' },
        });
        const priority =
          input.companyName && Number(input.participantCount || 0) >= 5
            ? PriorityLevel.HIGH
            : input.companyName
              ? PriorityLevel.MEDIUM
              : PriorityLevel.LOW;

        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          matchedCategoryId: matchedCat?.id || null,
          matchedCategoryName: matchedCat?.name || null,
          recommendedProgrammeId: topProg?.id || null,
          duplicateCount: duplicates.length,
          duplicateIds: duplicates.map((d) => d.id),
          recommendedPriority: priority,
          recommendedOwnerId: owner?.id || null,
        };
      }

      case 'training-agent': {
        const upcomingSessions = await this.prisma.trainingSession.findMany({
          where: {
            deletedAt: null,
            startDate: { gte: new Date() },
            ...(topProg ? { programmeId: topProg.id } : {}),
          },
          include: { programme: true, location: true },
          take: 5,
        });
        toolCalls.push({
          tool: 'list_upcoming_sessions',
          summary: `Found ${upcomingSessions.length} upcoming sessions`,
        });
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          matchedCategory: matchedCat?.name || null,
          programmes: catalogueMatch.programmes.map((p) => ({
            id: p.id,
            reference: p.reference,
            title: p.title,
            durationDays: p.durationDays,
            priceInterMad: p.priceInterMad ? Number(p.priceInterMad) : null,
            pricingNote: p.priceInterMad ? 'Tarif catalogue HT' : 'Sur devis personnalise sous 24h',
          })),
          upcomingSessions,
        };
      }

      case 'finance-agent': {
        const overdueInvoices = await this.prisma.invoice.findMany({
          where: {
            deletedAt: null,
            status: { in: [InvoiceStatus.OVERDUE, InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
            balanceDueMad: { gt: 0 },
          },
          include: { customer: true },
          orderBy: { dueDate: 'asc' },
          take: 10,
        });
        toolCalls.push({
          tool: 'list_overdue_invoices',
          summary: `Loaded ${overdueInvoices.length} open/overdue invoices`,
        });
        const totalOutstandingMad = overdueInvoices.reduce(
          (acc, inv) => acc + Number(inv.balanceDueMad),
          0,
        );
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          openInvoicesCount: overdueInvoices.length,
          totalOutstandingMad,
          suggestedReply: overdueInvoices[0]
            ? `Bonjour ${overdueInvoices[0].customer.displayName}, sauf erreur de notre part, la facture ${overdueInvoices[0].reference} presente un solde ouvert de ${overdueInvoices[0].balanceDueMad} MAD. Merci de nous confirmer la date previsionnelle de virement.`
            : 'Aucune facture en souffrance a relancer actuellement.',
        };
      }

      case 'follow-up-agent': {
        const [dueLeads, unansweredEmails, unansweredWa] = await Promise.all([
          this.prisma.lead.count({
            where: {
              deletedAt: null,
              status: { notIn: [LeadStatus.WON, LeadStatus.LOST, LeadStatus.MERGED] },
              nextFollowUpAt: { lte: new Date() },
            },
          }),
          this.prisma.emailThread.count({ where: { isAnswered: false } }),
          this.prisma.whatsappConversation.count({
            where: { state: { in: ['NEW', 'WAITING_FOR_EMPLOYEE'] } },
          }),
        ]);
        toolCalls.push({
          tool: 'list_pending_followups',
          summary: `dueLeads=${dueLeads}, unansweredEmails=${unansweredEmails}, unansweredWa=${unansweredWa}`,
        });
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          dueLeads,
          unansweredEmails,
          unansweredWhatsapp: unansweredWa,
          recommendedAction:
            dueLeads + unansweredEmails + unansweredWa > 0
              ? 'Traiter en priorite les messages entrants non repondus pour respecter le SLA 24h.'
              : 'Toutes les files de relance sont a jour.',
        };
      }

      case 'reporting-agent': {
        const [leadsCount, customersCount, sessionsCount, verifiedRev] = await Promise.all([
          this.prisma.lead.count({ where: { deletedAt: null } }),
          this.prisma.customer.count({ where: { deletedAt: null } }),
          this.prisma.trainingSession.count({ where: { deletedAt: null } }),
          this.prisma.payment.aggregate({
            where: { verificationStatus: 'VERIFIED' },
            _sum: { amountMad: true },
          }),
        ]);
        toolCalls.push({
          tool: 'get_executive_kpis',
          summary: `Aggregated live KPIs across leads, customers, sessions, and verified MAD payments`,
        });
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          metrics: {
            leadsCount,
            customersCount,
            sessionsCount,
            verifiedRevenueMad: Number(verifiedRev._sum.amountMad ?? 0),
          },
          summary: `Synthese INNOV MAROC: ${leadsCount} prospects actifs, ${customersCount} comptes clients, ${sessionsCount} sessions planifiees, ${Number(verifiedRev._sum.amountMad ?? 0)} MAD encaisses et verifies.`,
        };
      }

      case 'team-agent': {
        const overdueTasks = await this.prisma.task.count({
          where: { deletedAt: null, status: 'OVERDUE' },
        });
        const openTasks = await this.prisma.task.count({
          where: { deletedAt: null, status: { in: ['TODO', 'IN_PROGRESS'] } },
        });
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          openTasks,
          overdueTasks,
          recommendation:
            overdueTasks > 0
              ? `${overdueTasks} tache(s) ont depasse l'echeance et necessitent reassignation ou traitement.`
              : 'Charge equipe equilibree, aucune tache echue.',
        };
      }

      case 'marketing-agent': {
        const consentedCount = await this.prisma.contact.count({
          where: { deletedAt: null, marketingConsent: true, unsubscribedAt: null },
        });
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          eligibleConsentedContacts: consentedCount,
          recommendedSubject: matchedCat
            ? `Calendrier Inter & Intra INNOV MAROC : ${matchedCat.name} (Eligible CSF/OFPPT)`
            : `Nouvelles sessions professionnelles INNOV MAROC Casablanca (CSF / OFPPT)`,
          draftBody: `<p>Bonjour {{fullName}},</p><p>Decouvrez nos prochaines sessions ${matchedCat?.name || 'inter et intra-entreprises'} animees par nos experts a Casablanca et sur site client, eligibles aux Contrats Speciaux de Formation (CSF/OFPPT).</p><p><a href="{{unsubscribeUrl}}">Se desinscrire des communications marketing</a></p>`,
        };
      }

      case 'customer-intelligence-agent': {
        const customerId = input.customerId ? String(input.customerId) : null;
        const [openQuotes, overdueInvs, openTickets] = await Promise.all([
          customerId
            ? this.prisma.quotation.count({
                where: { customerId, status: 'SENT', deletedAt: null },
              })
            : Promise.resolve(0),
          customerId
            ? this.prisma.invoice.count({
                where: { customerId, status: 'OVERDUE', deletedAt: null },
              })
            : Promise.resolve(0),
          customerId
            ? this.prisma.supportTicket.count({
                where: { customerId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
              })
            : Promise.resolve(0),
        ]);
        const risks: string[] = [];
        if (overdueInvs > 0) risks.push(`${overdueInvs} facture(s) echue(s)`);
        if (openTickets > 0) risks.push(`${openTickets} ticket(s) support actif(s)`);
        if (openQuotes > 0) risks.push(`${openQuotes} devis en attente de reponse`);
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          riskIndicators: risks,
          recommendedNextAction:
            risks.length > 0
              ? `Prioriser la resolution de : ${risks.join(', ')}`
              : 'Proposer un point bilan formation / renouvellement CSF.',
          summary:
            risks.length > 0
              ? `Compte sous vigilancia : ${risks.join(' | ')}`
              : 'Relation client saine, aucun signal d alerte.',
        };
      }

      case 'support-agent': {
        const isSensitive = /\b(reclamation|litige|remboursement|plainte|erreur grave|avocat)\b/i.test(
          rawText,
        );
        const category = /\b(attestation|certificat)\b/i.test(rawText)
          ? 'CERTIFICATE'
          : /\b(facture|paiement|csf|ofppt|remboursement)\b/i.test(rawText)
            ? 'BILLING_CSF'
            : /\b(acces|lien|salle|horaire|session)\b/i.test(rawText)
              ? 'TRAINING_ACCESS'
              : isSensitive
                ? 'COMPLAINT'
                : 'GENERAL';
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          detectedCategory: category,
          recommendedPriority: isSensitive ? 'CRITICAL' : 'HIGH',
          escalateToHuman: isSensitive,
          summary: `Ticket Support (${category}) : ${rawText.slice(0, 160)}`,
          suggestedReply: isSensitive
            ? 'Bonjour, votre reclamation prioritaire a ete transmise immediatement a la Direction Qualite d INNOV MAROC. Un responsable vous contacte sous 2 heures ouvrees.'
            : 'Bonjour, notre equipe Support Client INNOV MAROC a bien pris en charge votre demande et revient vers vous avec les elements verifies dans les meilleurs delais.',
        };
      }

      default:
        return {
          providerMode: 'DETERMINISTIC_KNOWLEDGE_FALLBACK',
          matchedCategory: matchedCat?.name || null,
          knowledgeExcerpts: knowledge.map((k) => ({
            section: k.section,
            title: k.title,
            content: k.content,
          })),
        };
    }
  }

  resolveOrchestratorTargetSlug(taskDescription: string, payload?: Record<string, any>): string {
    const lower = `${taskDescription || ''} ${JSON.stringify(payload || {})}`.toLowerCase();
    if (lower.includes('ticket') || lower.includes('support') || lower.includes('reclamation'))
      return 'support-agent';
    if (lower.includes('360') || lower.includes('intelligence'))
      return 'customer-intelligence-agent';
    if (lower.includes('whatsapp') || lower.includes('darija')) return 'whatsapp-agent';
    if (lower.includes('rdv') || lower.includes('rendez-vous') || lower.includes('appointment'))
      return 'appointment-agent';
    if (lower.includes('doublon') || lower.includes('identite') || lower.includes('identity'))
      return 'identity-agent';
    if (lower.includes('devis') || lower.includes('proposition') || lower.includes('quote'))
      return 'sales-agent';
    if (lower.includes('fidelisation') || lower.includes('retention') || lower.includes('churn'))
      return 'retention-agent';
    if (lower.includes('email') || lower.includes('outlook')) return 'email-agent';
    if (lower.includes('lead') || lower.includes('prospect')) return 'lead-agent';
    if (lower.includes('facture') || lower.includes('invoice') || lower.includes('paiement'))
      return 'finance-agent';
    if (lower.includes('relance') || lower.includes('follow')) return 'follow-up-agent';
    if (lower.includes('campagne') || lower.includes('marketing')) return 'marketing-agent';
    if (lower.includes('rapport') || lower.includes('report')) return 'reporting-agent';
    if (lower.includes('equipe') || lower.includes('team')) return 'team-agent';
    if (lower.includes('formation') || lower.includes('session') || lower.includes('catalogue'))
      return 'training-agent';
    return 'knowledge-agent';
  }

  async orchestrate(taskDescription: string, payload: Record<string, any>, userId?: string) {
    const traceId = randomUUID();
    const targetSlug = this.resolveOrchestratorTargetSlug(taskDescription, payload);

    const execution = await this.executeAgent(
      targetSlug,
      { ...payload, text: payload.text || taskDescription },
      userId,
      traceId,
    );

    return {
      orchestratorTraceId: traceId,
      routedToAgent: targetSlug,
      execution,
    };
  }

  async listAgents() {
    const agents = await this.prisma.aiAgent.findMany({
      include: {
        _count: { select: { executions: true } },
      },
      orderBy: { name: 'asc' },
    });

    const usage = await this.prisma.aiAgentExecution.groupBy({
      by: ['agentId'],
      _sum: { totalTokens: true, estimatedCostUsd: true },
    });
    const usageMap = new Map(usage.map((u) => [u.agentId, u._sum]));

    const gwHealth = this.gateway?.getProviderHealth();
    return agents.map((a) => ({
      ...a,
      openAiConfigured: Boolean(gwHealth?.openai?.configured || gwHealth?.gemini?.configured),
      usage: {
        totalTokens: usageMap.get(a.id)?.totalTokens ?? 0,
        estimatedCostUsd: Number(usageMap.get(a.id)?.estimatedCostUsd ?? 0),
      },
    }));
  }

  async updateAgentConfig(
    id: string,
    data: Partial<{
      isActive: boolean;
      modelName: string;
      temperature: number;
      maxTokens: number;
      systemPrompt: string;
      autonomyLevel: AiAutonomyLevel;
      channelPermissionsJson: string[];
      actionPermissionsJson: string[];
      allowedToolsJson: string[];
      permissionScopeJson: string[];
      knowledgeSectionsJson: string[];
      requiresHumanApproval: boolean;
    }>,
  ) {
    return this.prisma.aiAgent.update({
      where: { id },
      data: {
        ...(data.isActive !== undefined ? { isActive: Boolean(data.isActive) } : {}),
        ...(data.modelName !== undefined ? { modelName: data.modelName } : {}),
        ...(data.temperature !== undefined ? { temperature: data.temperature } : {}),
        ...(data.maxTokens !== undefined ? { maxTokens: Number(data.maxTokens) } : {}),
        ...(data.systemPrompt !== undefined ? { systemPrompt: data.systemPrompt } : {}),
        ...(data.autonomyLevel !== undefined ? { autonomyLevel: data.autonomyLevel } : {}),
        ...(data.channelPermissionsJson !== undefined
          ? { channelPermissionsJson: data.channelPermissionsJson }
          : {}),
        ...(data.actionPermissionsJson !== undefined
          ? { actionPermissionsJson: data.actionPermissionsJson }
          : {}),
        ...(data.allowedToolsJson !== undefined ? { allowedToolsJson: data.allowedToolsJson } : {}),
        ...(data.permissionScopeJson !== undefined
          ? { permissionScopeJson: data.permissionScopeJson }
          : {}),
        ...(data.knowledgeSectionsJson !== undefined
          ? { knowledgeSectionsJson: data.knowledgeSectionsJson }
          : {}),
        ...(data.requiresHumanApproval !== undefined
          ? { requiresHumanApproval: Boolean(data.requiresHumanApproval) }
          : {}),
        version: { increment: 1 },
      },
    });
  }

  async listExecutions(status?: AiExecutionStatus, agentId?: string) {
    return this.prisma.aiAgentExecution.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(agentId ? { agentId } : {}),
      },
      include: {
        agent: { select: { id: true, slug: true, name: true } },
        approvedBy: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async reviewExecutionApproval(
    executionId: string,
    user: AuthenticatedUser,
    approve: boolean,
  ) {
    const isAllowed =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('communications:approve_offer') ||
      user.permissions.includes('ai_agents:manage');
    if (!isAllowed) {
      throw new ForbiddenException('Not authorized to approve AI commercial outputs');
    }

    const exec = await this.prisma.aiAgentExecution.findUnique({
      where: { id: executionId },
      include: {
        agent: true,
        approvals: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!exec) throw new NotFoundException('AI execution not found');
    if (
      exec.approvalStatus === ApprovalStatus.APPROVED ||
      exec.approvalStatus === ApprovalStatus.REJECTED
    ) {
      throw new BadRequestException(`AI execution has already been ${exec.approvalStatus.toLowerCase()}`);
    }

    const approvalRecord = exec.approvals[0];
    const proposed = (approvalRecord?.proposedPayloadJson as Record<string, any>) || {};
    const actionKey = String(proposed.actionKey || '');
    const actionPayload = (proposed.payload as Record<string, any>) || {};
    const existingOutput = (exec.outputStructuredJson as Record<string, any>) || {};
    let approvalOutcome: Record<string, unknown> = {
      approved: approve,
      reviewedByUserId: user.id,
      reviewedAt: new Date().toISOString(),
    };

    if (approve) {
      if (actionKey === 'create_internal_task') {
        const createdTask = await this.prisma.task.create({
          data: {
            title: String(actionPayload.taskTitle || `Action approuvee IA: ${exec.agent?.name || 'Agent'}`),
            description: `Generee apres approbation humaine de l'execution IA ${exec.id}`,
            priority: PriorityLevel.HIGH,
            customerId: actionPayload.customerId ? String(actionPayload.customerId) : null,
            leadId: actionPayload.leadId ? String(actionPayload.leadId) : null,
            creatorId: user.id,
          },
        });
        approvalOutcome = { ...approvalOutcome, executedAction: actionKey, taskId: createdTask.id };
      } else if (actionKey === 'write_customer_memory' && this.memory) {
        const inputJson = (exec.inputPayloadJson as Record<string, any>) || {};
        const mem = await this.memory.recordMemory({
          customerId: actionPayload.customerId ? String(actionPayload.customerId) : undefined,
          identityId: actionPayload.identityId ? String(actionPayload.identityId) : undefined,
          channel: String(actionPayload.channel || 'AI_APPROVED'),
          summary: String(inputJson.text || existingOutput.draftReply || 'Approved customer memory'),
          createdByAgent: exec.agent?.slug || 'ai-approved',
          sourceReference: exec.id,
        });
        approvalOutcome = { ...approvalOutcome, executedAction: actionKey, memoryEntryId: mem.id };
      } else {
        approvalOutcome = {
          ...approvalOutcome,
          executedAction: actionKey || 'human_signoff_recorded',
          authorizedForExecution: true,
        };
      }
    }

    const updatedExec = await this.prisma.$transaction(async (tx) => {
      await tx.aiApproval.updateMany({
        where: { executionId },
        data: {
          status: approve ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
          reviewedById: user.id,
          reviewedAt: new Date(),
        },
      });

      const updated = await tx.aiAgentExecution.update({
        where: { id: executionId },
        data: {
          approvalStatus: approve ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED,
          status: approve ? AiExecutionStatus.COMPLETED : AiExecutionStatus.BLOCKED_POLICY,
          approvedById: user.id,
          approvedAt: new Date(),
          outputStructuredJson: {
            ...existingOutput,
            executedOnApproval: approve,
            approvalOutcome,
          } as any,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: approve ? 'AI_APPROVAL_GRANTED' : 'AI_APPROVAL_REJECTED',
          entityType: 'AiAgentExecution',
          entityId: executionId,
          afterJson: approvalOutcome as any,
        },
      });

      return updated;
    });

    return updatedExec;
  }

  async listAiApprovals(status?: ApprovalStatus) {
    return this.prisma.aiApproval.findMany({
      where: status ? { status } : {},
      include: {
        execution: {
          include: { agent: { select: { id: true, slug: true, name: true, autonomyLevel: true } } },
        },
        reviewedBy: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async pauseAgent(agentId: string, reason?: string) {
    return this.prisma.aiAgent.update({
      where: { id: agentId },
      data: {
        isPaused: true,
        pausedReason: reason?.trim() || 'Mis en pause manuellement par un superviseur',
      },
    });
  }

  async resumeAgent(agentId: string) {
    return this.prisma.aiAgent.update({
      where: { id: agentId },
      data: { isPaused: false, pausedReason: null },
    });
  }

  async handoverExecutionToHuman(
    executionId: string,
    reason: string | undefined,
    actorUser: AuthenticatedUser,
  ) {
    const exec = await this.prisma.aiAgentExecution.findUnique({
      where: { id: executionId },
      include: { agent: true },
    });
    if (!exec) throw new NotFoundException('AI execution not found');

    const handoverNote = reason?.trim() || 'Reprise en main humaine demandee';
    const updatedExec = await this.prisma.aiAgentExecution.update({
      where: { id: executionId },
      data: {
        status: AiExecutionStatus.BLOCKED_POLICY,
        errorMessage: `HUMAN_HANDOVER: ${handoverNote}`,
      },
    });

    const task = await this.prisma.task.create({
      data: {
        title: `Reprise humaine IA (${exec.agent.name})`,
        description: handoverNote,
        assigneeId: actorUser.id,
        creatorId: actorUser.id,
        priority: PriorityLevel.CRITICAL,
        dueAt: new Date(Date.now() + 4 * 3600 * 1000),
      },
    });

    return { execution: updatedExec, handoverTask: task };
  }

  async getAgentPerformanceAnalytics() {
    const [agents, totalExecutions, completedExecutions, failedExecutions, pendingApprovals, aggregates] =
      await Promise.all([
        this.listAgents(),
        this.prisma.aiAgentExecution.count(),
        this.prisma.aiAgentExecution.count({ where: { status: AiExecutionStatus.COMPLETED } }),
        this.prisma.aiAgentExecution.count({ where: { status: AiExecutionStatus.FAILED } }),
        this.prisma.aiApproval.count({ where: { status: ApprovalStatus.PENDING_APPROVAL } }),
        this.prisma.aiAgentExecution.aggregate({
          _sum: { totalTokens: true, estimatedCostUsd: true },
          _avg: { latencyMs: true },
        }),
      ]);

    return {
      totalAgents: agents.length,
      activeAgents: agents.filter((a) => a.isActive && !a.isPaused).length,
      pausedAgents: agents.filter((a) => a.isPaused).length,
      totalExecutions,
      completedExecutions,
      failedExecutions,
      pendingApprovals,
      successRatePercent:
        totalExecutions > 0 ? Math.round((completedExecutions / totalExecutions) * 100) : 100,
      avgLatencyMs: Math.round(Number(aggregates._avg.latencyMs ?? 0)),
      totalTokens: Number(aggregates._sum.totalTokens ?? 0),
      totalEstimatedCostUsd: Number(aggregates._sum.estimatedCostUsd ?? 0),
      byAgent: agents.map((a) => ({
        id: a.id,
        slug: a.slug,
        name: a.name,
        autonomyLevel: a.autonomyLevel,
        isActive: a.isActive,
        isPaused: a.isPaused,
        executionsCount: a._count.executions,
        totalTokens: a.usage.totalTokens,
        estimatedCostUsd: a.usage.estimatedCostUsd,
      })),
    };
  }

  async listKnowledgeDocuments(section?: KnowledgeSection) {
    return this.prisma.knowledgeDocument.findMany({
      where: { ...(section ? { section } : {}) },
      orderBy: [{ section: 'asc' }, { title: 'asc' }],
    });
  }

  async upsertKnowledgeDocument(
    input: {
      slug: string;
      section: KnowledgeSection;
      title: string;
      content: string;
      tags?: string[];
      isVerified?: boolean;
      isActive?: boolean;
    },
    userId: string,
  ) {
    return this.prisma.knowledgeDocument.upsert({
      where: { slug: input.slug },
      update: {
        section: input.section,
        title: input.title,
        content: input.content,
        tagsJson: input.tags || [],
        isVerified: input.isVerified ?? true,
        isActive: input.isActive ?? true,
        updatedById: userId,
        version: { increment: 1 },
      },
      create: {
        slug: input.slug,
        section: input.section,
        title: input.title,
        content: input.content,
        tagsJson: input.tags || [],
        isVerified: input.isVerified ?? true,
        isActive: input.isActive ?? true,
        updatedById: userId,
      },
    });
  }
}

@ApiTags('AI Orchestrator & Agents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiOrchestratorService) {}

  private assertAgentModuleAccess(user: AuthenticatedUser, agentSlug: string) {
    if (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('ai_agents:manage')
    ) {
      return;
    }
    const reqPerms = sharedPolicyGuard.getRequiredPermissionsForAgent(agentSlug);
    if (reqPerms && !reqPerms.some((p) => user.permissions.includes(p))) {
      throw new ForbiddenException(
        `Agent '${agentSlug}' requires one of permissions: ${reqPerms.join(', ')}`,
      );
    }
  }

  @Get('agents')
  @RequirePermissions('ai_agents:read')
  listAgents() {
    return this.aiService.listAgents();
  }

  @Get('analytics')
  @RequirePermissions('ai_agents:read')
  analytics() {
    return this.aiService.getAgentPerformanceAnalytics();
  }

  @Patch('agents/:id')
  @RequirePermissions('ai_agents:manage')
  updateAgent(@Param('id') id: string, @Body() body: UpdateAgentConfigDto) {
    return this.aiService.updateAgentConfig(id, body as any);
  }

  @Post('agents/:id/pause')
  @RequirePermissions('ai_agents:manage')
  pauseAgent(@Param('id') id: string, @Body() body: PauseAgentDto) {
    return this.aiService.pauseAgent(id, body?.reason);
  }

  @Post('agents/:id/resume')
  @RequirePermissions('ai_agents:manage')
  resumeAgent(@Param('id') id: string) {
    return this.aiService.resumeAgent(id);
  }

  @Post('orchestrate')
  @RequirePermissions('ai_agents:read')
  @ApiOperation({ summary: 'Route business prompt through Central AI Orchestrator to specialized agent' })
  orchestrate(
    @Body() body: OrchestrateAiDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const targetSlug = this.aiService.resolveOrchestratorTargetSlug(body.task, body.payload);
    this.assertAgentModuleAccess(user, targetSlug);
    return this.aiService.orchestrate(body.task, body.payload || {}, user.id);
  }

  @Post('agents/:slug/execute')
  @RequirePermissions('ai_agents:read')
  executeAgent(
    @Param('slug') slug: string,
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    this.assertAgentModuleAccess(user, slug);
    return this.aiService.executeAgent(slug, body, user.id);
  }

  @Get('executions')
  @RequirePermissions('ai_agents:read')
  listExecutions(
    @Query('status') status?: AiExecutionStatus,
    @Query('agentId') agentId?: string,
  ) {
    return this.aiService.listExecutions(status, agentId);
  }

  @Post('executions/:id/review')
  @RequirePermissions('ai_agents:read')
  reviewExecution(
    @Param('id') id: string,
    @Body() body: ReviewAiExecutionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiService.reviewExecutionApproval(id, user, Boolean(body.approve));
  }

  @Post('executions/:id/handover')
  @RequirePermissions('ai_agents:read')
  handoverExecution(
    @Param('id') id: string,
    @Body() body: HandoverAiExecutionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiService.handoverExecutionToHuman(id, body?.reason, user);
  }

  @Get('approvals')
  @RequirePermissions('ai_agents:read')
  listApprovals(@Query('status') status?: ApprovalStatus) {
    return this.aiService.listAiApprovals(status);
  }

  @Get('knowledge')
  @RequirePermissions('ai_agents:read')
  listKnowledge(@Query('section') section?: KnowledgeSection) {
    return this.aiService.listKnowledgeDocuments(section);
  }

  @Post('knowledge')
  @RequirePermissions('ai_agents:manage')
  upsertKnowledge(
    @Body() body: UpsertKnowledgeDocDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiService.upsertKnowledgeDocument(body as any, user.id);
  }
}

@Module({
  controllers: [AiController, AiWorkforceController],
  providers: [
    AiPolicyGuardService,
    AiModelGatewayService,
    SkillsRegistryService,
    CustomerMemoryService,
    AiEvaluationService,
    AiWorkforceService,
    AiOrchestratorService,
  ],
  exports: [
    AiOrchestratorService,
    AiPolicyGuardService,
    AiModelGatewayService,
    SkillsRegistryService,
    CustomerMemoryService,
    AiEvaluationService,
    AiWorkforceService,
  ],
})
export class AiModule {}
