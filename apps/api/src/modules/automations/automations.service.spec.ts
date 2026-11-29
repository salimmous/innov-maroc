import { AutomationsService } from './automations.module';

describe('AutomationsService Condition Engine', () => {
  let service: AutomationsService;

  beforeEach(() => {
    service = new AutomationsService({} as any, {} as any);
  });

  it('evaluates exists, equals, contains, and numeric comparisons accurately', () => {
    const payload = {
      email: 'direction@client.ma',
      isDuplicate: false,
      category: 'Informatique & Digital',
      balanceDueMad: 24000,
    };

    expect(
      service.evaluateConditions(
        [
          { field: 'email', operator: 'exists' },
          { field: 'isDuplicate', operator: 'equals', value: false },
          { field: 'category', operator: 'contains', value: 'informatique' },
          { field: 'balanceDueMad', operator: 'gt', value: 10000 },
        ],
        payload,
      ),
    ).toBe(true);

    expect(
      service.evaluateConditions(
        [{ field: 'isDuplicate', operator: 'equals', value: true }],
        payload,
      ),
    ).toBe(false);
  });
});
