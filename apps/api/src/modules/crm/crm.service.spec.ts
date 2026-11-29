import { PriorityLevel, TrainingFormat } from '@prisma/client';
import { CrmService } from './crm.service';

describe('CrmService Lead Scoring & Qualification', () => {
  let service: CrmService;

  beforeEach(() => {
    service = new CrmService({} as any, { broadcastEvent: jest.fn() } as any);
  });

  it('assigns CRITICAL/HIGH priority to B2B intra-company CSF leads with high headcount', () => {
    const result = service.computeLeadScore({
      email: 'drh@entreprise.ma',
      phone: '+212661223344',
      companyName: 'Societe Industrielle Casablanca',
      interestedCategoryId: 'cat-1',
      requestedFormat: TrainingFormat.IN_COMPANY,
      participantCount: 12,
      csfInterest: true,
      estimatedValueMad: 36000,
    });

    expect(result.score).toBeGreaterThanOrEqual(85);
    expect(result.priority).toBe(PriorityLevel.CRITICAL);
  });

  it('assigns LOW/MEDIUM priority to minimal unverified individual inquiries', () => {
    const result = service.computeLeadScore({
      email: 'visiteur@example.ma',
    });

    expect(result.score).toBe(30);
    expect(result.priority).toBe(PriorityLevel.LOW);
  });
});
