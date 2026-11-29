import { ConfigService } from '@nestjs/config';
import { LanguageCode } from '@prisma/client';
import { AiOrchestratorService } from './ai.module';

describe('AiOrchestratorService Policy, Language & CNDP Guards', () => {
  let service: AiOrchestratorService;

  beforeEach(() => {
    const config = new ConfigService({ OPENAI_API_KEY: '' });
    service = new AiOrchestratorService(
      {} as any,
      config,
      { broadcastEvent: jest.fn() } as any,
    );
  });

  it('detects French, Moroccan Darija, Arabic, and English accurately', () => {
    expect(
      service.detectLanguage('Salam afak bghit formation f froid industriel ch7al?'),
    ).toBe(LanguageCode.DARIJA);
    expect(
      service.detectLanguage('مرحبا بكم نريد عرض للتكوين المستمر'),
    ).toBe(LanguageCode.AR);
    expect(
      service.detectLanguage('Hello, please send the training schedule for our company.'),
    ).toBe(LanguageCode.EN);
    expect(
      service.detectLanguage('Bonjour, merci de nous adresser un devis intra-entreprise.'),
    ).toBe(LanguageCode.FR);
  });

  it('flags commercial commitments and MAD pricing for mandatory human approval', () => {
    expect(service.containsCommercialCommitment('Tarif propose : 18 000 MAD HT')).toBe(true);
    expect(service.containsCommercialCommitment('Remise exceptionnelle de 15%')).toBe(true);
    expect(
      service.containsCommercialCommitment(
        'Pouvez-vous nous confirmer le nombre de participants ?',
      ),
    ).toBe(false);
  });

  it('redacts personal emails and phone numbers under CNDP Law 09-08 policy', () => {
    const res = service.redactPiiForCndp(
      'Contactez karim@atlas.ma au +212 661 44 55 66 rapidement.',
    );
    expect(res.redactions).toBe(2);
    expect(res.sanitized).not.toContain('karim@atlas.ma');
    expect(res.sanitized).not.toContain('661 44 55 66');
    expect(res.sanitized).toContain('[EMAIL_REDACTED_CNDP_09_08]');
  });
});
