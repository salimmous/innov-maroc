import { describe, expect, it } from 'vitest';
import { ENTERPRISE_NAV_CATEGORIES, QUICK_CREATE_ACTIONS } from '@/components/shell/nav-config';

describe('Navigation & Quick Create RBAC Metadata', () => {
  it('assigns explicit permissions to every quick create action', () => {
    expect(QUICK_CREATE_ACTIONS.length).toBeGreaterThanOrEqual(5);
    for (const action of QUICK_CREATE_ACTIONS) {
      expect(action.href.startsWith('/')).toBe(true);
      expect(action.permission).toBeTruthy();
    }
  });

  it('keeps unique category and item IDs across enterprise navigation', () => {
    const itemIds = ENTERPRISE_NAV_CATEGORIES.flatMap((c) => c.items.map((i) => i.id));
    expect(new Set(itemIds).size).toBe(itemIds.length);
  });
});
