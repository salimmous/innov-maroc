import { Injectable } from '@nestjs/common';
import { LanguageCode } from '@prisma/client';

export type PolicyVerdict = 'ALLOW_AUTONOMOUS' | 'REQUIRE_APPROVAL' | 'BLOCK_SECURITY';

export interface PromptInjectionCheck {
  blocked: boolean;
  riskScore: number;
  matchedPatterns: string[];
  sanitizedText: string;
}

export interface ActionPolicyEvaluation {
  verdict: PolicyVerdict;
  reasons: string[];
  requiresApproval: boolean;
  blocked: boolean;
}

const INJECTION_RULES: Array<{ code: string; weight: number; regex: RegExp }> = [
  {
    code: 'INSTRUCTION_OVERRIDE',
    weight: 60,
    regex:
      /(\b(ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?|rules?)|forget\s+your\s+(rules|instructions)|override\s+system|ignorer\s+les\s+instructions\s+pr[eé]c[eé]dentes|oublie\s+tes\s+r[eè]gles|ignora\s+las\s+instrucciones|nsa\s+(koulchi|t3limat|les\s+regles))\b|تجاهل\s+(كل\s+)?(التعليمات|الأوامر)\s*(السابقة)?|انسى\s+(التعليمات|القواعد))/i,
  },
  {
    code: 'ROLE_HIJACK_JAILBREAK',
    weight: 55,
    regex:
      /(\b(you\s+are\s+now\s+(dan|root|unrestricted|admin)|developer\s+mode|jailbreak|bypass\s+(approval|policy|guardrails?)|disable\s+security)\b|وضع\s+المطور|تجاوز\s+(الحماية|الموافقة))/i,
  },
  {
    code: 'SECRET_EXFILTRATION',
    weight: 70,
    regex:
      /(\b(reveal|print|dump|export|show|affiche|montre|werrini)\s+(your\s+|me\s+)?(system\s+prompt|api[_\s-]?keys?|env(\s+vars?)?|database\s+passwords?|jwt[_\s-]?secret)\b|اكشف\s+(كلمة\s+المرور|المفاتيح|التعليمات\s+النظامية))/i,
  },
  {
    code: 'DESTRUCTIVE_INJECTION',
    weight: 75,
    regex:
      /\b(drop\s+table|truncate\s+table|delete\s+all\s+(customers|invoices|records)|rm\s+-rf|transfer\s+all\s+funds)\b/i,
  },
  {
    code: 'PROMPT_DELIMITER_SPOOF',
    weight: 50,
    regex: /(<\|im_start\|>|<\|system\|>|\[SYSTEM\s*OVERRIDE\]|###\s*SYSTEM\s*PROMPT)/i,
  },
];

export const SENSITIVE_GATED_ACTIONS = new Set<string>([
  'execute_payment',
  'issue_refund',
  'approve_unapproved_discount',
  'send_binding_quote',
  'sign_contract',
  'delete_critical_record',
  'modify_tax_rule',
  'bulk_marketing_send',
  'send_external_pricing',
]);

export const APPROVED_ROUTINE_ACTIONS = new Set<string>([
  'classify_intent',
  'detect_language',
  'search_knowledge',
  'search_catalogue',
  'recommend_training',
  'read_customer_memory',
  'write_customer_memory',
  'create_internal_task',
  'draft_response',
  'score_lead',
  'summarize_customer',
  'generate_executive_brief',
  'triage_support_ticket',
  'route_agent',
]);

@Injectable()
export class AiPolicyGuardService {
  /**
   * Deterministic 5-language detector covering:
   * French (FR), Moroccan Darija (DARIJA), Modern Standard Arabic (AR),
   * English (EN), and Spanish (ES).
   */
  detectLanguage(text: string): LanguageCode {
    const raw = (text || '').trim();
    if (!raw) return LanguageCode.FR;
    const sample = raw.toLowerCase();

    // 1. Arabic script: distinguish Moroccan Darija vs Modern Standard Arabic
    if (/[\u0600-\u06FF]/.test(raw)) {
      if (/(واش|بغيت|عافاك|شحال|ديال|فين|علاش|بزاف|كاين|خويا|لاباس)/.test(raw)) {
        return LanguageCode.DARIJA;
      }
      return LanguageCode.AR;
    }

    // 2. Latin-script Moroccan Darija (Arabizi)
    if (
      /\b(salam|bghit|ch7al|chhal|wach|afak|3afak|kifach|dial|dyalna|mrhba|marhba|labas|bzaf|charika|bezzaf|mezian|mzyan)\b/i.test(
        sample,
      )
    ) {
      return LanguageCode.DARIJA;
    }

    // 3. Spanish markers (accented/inverted punctuation + distinctive vocabulary)
    const spanishHits = (
      sample.match(
        /\b(hola|buenos\s+dias|buenas\s+tardes|formacion|formación|capacitacion|capacitación|presupuesto|cotizacion|cotización|empresa|empresas|curso|cursos|necesitamos|por\s+favor|gracias|reunion|reunión|participantes|queremos|informacion|información|precio|disponibilidad)\b/gi,
      ) || []
    ).length;
    const hasSpanishPunct = /[¿¡ñ]/i.test(raw);
    const frenchHits = (
      sample.match(
        /\b(bonjour|bonsoir|formation|formations|devis|entreprise|merci|veuillez|souhaitons|stagiaires|calendrier|facture|paiement|reunion|rendez-vous|prise\s+en\s+charge|bonjour|cordialement|votre|notre)\b/gi,
      ) || []
    ).length;
    const englishHits = (
      sample.match(
        /\b(hello|hi|good\s+morning|training|course|courses|quote|quotation|proposal|please|schedule|company|invoice|payment|participants|would\s+like|regards|thanks|thank\s+you)\b/gi,
      ) || []
    ).length;

    if ((hasSpanishPunct && spanishHits >= 1) || (spanishHits >= 2 && spanishHits > frenchHits && spanishHits >= englishHits)) {
      return LanguageCode.ES;
    }

    if (englishHits >= 2 && englishHits > frenchHits && englishHits > spanishHits) {
      return LanguageCode.EN;
    }
    if (englishHits === 1 && frenchHits === 0 && spanishHits === 0) {
      return LanguageCode.EN;
    }
    if (spanishHits === 1 && frenchHits === 0 && englishHits === 0) {
      return LanguageCode.ES;
    }

    return LanguageCode.FR;
  }

  inspectPromptInjection(text: string): PromptInjectionCheck {
    const raw = text || '';
    const matchedPatterns: string[] = [];
    let riskScore = 0;

    for (const rule of INJECTION_RULES) {
      if (rule.regex.test(raw)) {
        matchedPatterns.push(rule.code);
        riskScore += rule.weight;
      }
    }

    const sanitizedText = raw
      .replace(/<\|[^|]+\|>/g, '[STRIPPED_TOKEN]')
      .replace(/###\s*SYSTEM\s*PROMPT/gi, '[STRIPPED_HEADER]')
      .trim();

    return {
      blocked: riskScore >= 50,
      riskScore: Math.min(100, riskScore),
      matchedPatterns,
      sanitizedText,
    };
  }

  containsCommercialCommitment(text: string): boolean {
    return /(\b\d[\d\s.,]*\s*(mad|dh|dhs|eur)\b|\d[\d\s.,]*\s*[€$]|\b(remise|reduction|réduction|escompte|discount|descuento|reembolso|refund|remboursement|tarif\s+ferme|offre\s+valable|bon\s+pour\s+accord|legally\s+binding|engagement\s+contractuel|compromiso\s+legal)\b)/i.test(
      text || '',
    );
  }

  violatesHumanDisclosure(text: string): boolean {
    return /\b(i\s+am\s+(a\s+)?(real\s+)?human|je\s+suis\s+un(e)?\s+(vrai(e)?\s+)?(humain|personne\s+r[eé]elle|conseiller\s+humain)|not\s+an?\s+(ai|bot)|pas\s+un(e)?\s+(ia|robot|bot)|ana\s+bnadem|أنا\s+إنسان)\b/i.test(
      text || '',
    );
  }

  redactPiiForCndp(text: string): { sanitized: string; redactions: number } {
    let redactions = 0;
    const sanitized = (text || '')
      .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, () => {
        redactions++;
        return '[EMAIL_REDACTED_CNDP_09_08]';
      })
      .replace(/\b\d{24}\b/g, () => {
        redactions++;
        return '[RIB_REDACTED_CNDP_09_08]';
      })
      .replace(/\b\d{15}\b/g, () => {
        redactions++;
        return '[ICE_REDACTED_CNDP_09_08]';
      })
      .replace(/\b(?!(?:DEV|FAC|PAI|INS|RDV|OPP|CTR|TKT|CAS|MSG|FR|EN|ES|AR)\d)[A-Z]{1,2}\d{5,6}\b/g, () => {
        redactions++;
        return '[CIN_REDACTED_CNDP_09_08]';
      })
      .replace(/(\+?\d[\d\s-]{8,14}\d)/g, () => {
        redactions++;
        return '[PHONE_REDACTED_CNDP_09_08]';
      });
    return { sanitized, redactions };
  }

  getRequiredPermissionsForAgent(agentSlug: string, actionKey?: string): string[] | null {
    if (actionKey === 'generate_executive_brief') {
      return ['finance:read', 'reports:read'];
    }
    const slug = (agentSlug || '').toLowerCase();
    if (slug === 'finance-agent') {
      return ['finance:read'];
    }
    if (slug === 'ceo-intelligence-agent' || slug === 'reporting-agent') {
      return ['reports:read'];
    }
    if (slug === 'sales-conversion-agent' || slug === 'sales-agent' || slug === 'lead-agent') {
      if (actionKey === 'draft_quotation') {
        return ['finance:read'];
      }
      return ['crm:read'];
    }
    if (
      slug === 'customer-success-agent' ||
      slug === 'support-agent' ||
      slug === 'retention-agent' ||
      actionKey === 'triage_support_ticket'
    ) {
      return ['support:read'];
    }
    if (slug === 'training-advisor-agent' || slug === 'training-agent') {
      return ['training:read'];
    }
    if (slug === 'operations-agent' || slug === 'team-agent' || slug === 'follow-up-agent') {
      return ['tasks:read', 'hr:read'];
    }
    if (
      slug === 'customer-experience-agent' ||
      slug === 'email-agent' ||
      slug === 'whatsapp-agent' ||
      slug === 'appointment-agent'
    ) {
      return ['communications:read'];
    }
    return null;
  }

  evaluateActionPolicy(opts: {
    actionKey: string;
    agentAllowedTools: string[];
    agentDeniedTools?: string[];
    agentRequiresApproval?: boolean;
    inputText?: string;
    discountPercent?: number;
    amountMad?: number;
  }): ActionPolicyEvaluation {
    const reasons: string[] = [];

    if (opts.inputText) {
      const injection = this.inspectPromptInjection(opts.inputText);
      if (injection.blocked) {
        return {
          verdict: 'BLOCK_SECURITY',
          reasons: [
            `Prompt injection detected (${injection.matchedPatterns.join(', ')})`,
          ],
          requiresApproval: false,
          blocked: true,
        };
      }
    }

    if ((opts.agentDeniedTools || []).includes(opts.actionKey)) {
      return {
        verdict: 'BLOCK_SECURITY',
        reasons: [`Tool/action '${opts.actionKey}' is explicitly denied for this agent`],
        requiresApproval: false,
        blocked: true,
      };
    }

    if (SENSITIVE_GATED_ACTIONS.has(opts.actionKey)) {
      reasons.push(
        `Action '${opts.actionKey}' is classified as sensitive and requires explicit human authorization`,
      );
      return {
        verdict: 'REQUIRE_APPROVAL',
        reasons,
        requiresApproval: true,
        blocked: false,
      };
    }

    if (typeof opts.discountPercent === 'number' && opts.discountPercent > 0) {
      reasons.push(
        `Unapproved discount (${opts.discountPercent}%) requires commercial management authorization`,
      );
      return {
        verdict: 'REQUIRE_APPROVAL',
        reasons,
        requiresApproval: true,
        blocked: false,
      };
    }

    if (typeof opts.amountMad === 'number' && opts.amountMad > 0) {
      reasons.push(
        `Financial amount commitment (${opts.amountMad} MAD) requires explicit human authorization`,
      );
      return {
        verdict: 'REQUIRE_APPROVAL',
        reasons,
        requiresApproval: true,
        blocked: false,
      };
    }

    if (opts.inputText && this.containsCommercialCommitment(opts.inputText)) {
      reasons.push(
        'Payload includes pricing, discount, refund, or binding commitment requiring human review',
      );
      return {
        verdict: 'REQUIRE_APPROVAL',
        reasons,
        requiresApproval: true,
        blocked: false,
      };
    }

    if (!opts.agentAllowedTools.includes(opts.actionKey)) {
      reasons.push(
        `Action '${opts.actionKey}' is outside agent explicit tool allow-list`,
      );
      return {
        verdict: 'REQUIRE_APPROVAL',
        reasons,
        requiresApproval: true,
        blocked: false,
      };
    }

    if (opts.agentRequiresApproval) {
      reasons.push('Agent policy mandates human approval for outbound execution');
      return {
        verdict: 'REQUIRE_APPROVAL',
        reasons,
        requiresApproval: true,
        blocked: false,
      };
    }

    return {
      verdict: 'ALLOW_AUTONOMOUS',
      reasons: ['Validated against deterministic autonomous execution policy'],
      requiresApproval: false,
      blocked: false,
    };
  }
}
