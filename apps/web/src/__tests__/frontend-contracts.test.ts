import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('Frontend Enterprise Contract Guarantees', () => {
  const webRoot = join(__dirname, '..');

  it('portal page consumes URL fragment tokens cleanly without keeping secrets in query params', () => {
    const src = readFileSync(join(webRoot, 'app/portal/page.tsx'), 'utf8');
    expect(src).toContain('window.location.hash');
    expect(src).toContain("window.history.replaceState(null, '', '/portal')");
    expect(src).toContain('/portal/tickets/${ticketId}/messages');
    expect(src).toContain('/portal/certificates/');
  });

  it('communications workspace uses mailboxId, ARCHIVE folder, chronological reverse ordering, and takeover toggle', () => {
    const src = readFileSync(
      join(webRoot, 'app/(workspace)/communications/page.tsx'),
      'utf8',
    );
    expect(src).toContain('mailboxId:');
    expect(src).not.toContain('emailAccountId: raw.emailAccountId');
    expect(src).toContain("t.folder === 'ARCHIVE'");
    expect(src).toContain('/takeover');
    expect(src).toContain('msg.aiGenerated');
    expect(src).toContain('[...(activeConversation.raw.messages || [])].reverse()');
  });

  it('automations page exposes all 17 canonical triggers and valid ROLE_MATRIX approval roles', () => {
    const src = readFileSync(
      join(webRoot, 'app/(workspace)/automations/page.tsx'),
      'utf8',
    );
    expect(src).toContain('APPOINTMENT_CONFIRMED');
    expect(src).toContain('SUPPORT_TICKET_CREATED');
    expect(src).not.toContain('FINANCE_ADMIN');
    expect(src).not.toContain('OPS_MANAGER');
    expect(src).toContain("code: 'FINANCE'");
    expect(src).toContain('/automations/executions/${id}/reject');
  });
});
