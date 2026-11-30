'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import {
  DataStateView,
  EnterpriseDataTable,
  KpiMetricCard,
  ModalDialog,
  PageHeader,
  StatusTag,
} from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/overlays';

type SupportTab = 'tickets' | 'portal-access';

export default function SupportAndPortalAdminPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTab = searchParams.get('tab') as SupportTab | null;
  const [tab, setTab] = useState<SupportTab>(
    paramTab === 'portal-access' ? 'portal-access' : 'tickets',
  );

  useEffect(() => {
    const next: SupportTab = paramTab === 'portal-access' ? 'portal-access' : 'tickets';
    if (next !== tab) setTab(next);
  }, [paramTab, tab]);

  const switchTab = (next: SupportTab) => {
    setTab(next);
    router.replace(`/support?tab=${next}`, { scroll: false });
  };

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [createTicketOpen, setCreateTicketOpen] = useState(false);
  const [issueTokenOpen, setIssueTokenOpen] = useState(false);
  const [issuedSecret, setIssuedSecret] = useState<{ token: string; path: string } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmRevokeToken, setConfirmRevokeToken] = useState<{
    id: string;
    label: string;
    email: string;
  } | null>(null);

  const [ticketForm, setTicketForm] = useState({
    customerId: '',
    email: '',
    subject: '',
    description: '',
    category: 'TRAINING_ACCESS',
    priority: 'HIGH',
  });

  const [replyText, setReplyText] = useState('');
  const [replyInternal, setReplyInternal] = useState(false);

  const [tokenForm, setTokenForm] = useState({
    customerId: '',
    email: '',
    label: 'Portail Client Entreprise B2B',
    expiresInDays: 90,
  });

  const ticketsQuery = useQuery({
    queryKey: ['support-tickets'],
    queryFn: () => apiFetch<any[]>('/support/tickets'),
  });

  const ticketDetailQuery = useQuery({
    queryKey: ['support-ticket-detail', selectedTicketId],
    queryFn: () => apiFetch<any>(`/support/tickets/${selectedTicketId}`),
    enabled: Boolean(selectedTicketId),
  });

  const portalTokensQuery = useQuery({
    queryKey: ['portal-admin-tokens'],
    queryFn: () => apiFetch<any[]>('/portal/admin/tokens'),
  });

  const customersQuery = useQuery({
    queryKey: ['crm-customers-support-select'],
    queryFn: () => apiFetch<any[]>('/crm/customers?page=1&pageSize=100'),
  });

  const createTicketMutation = useMutation({
    mutationFn: () =>
      apiFetch('/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          customerId: ticketForm.customerId || undefined,
          email: ticketForm.email || undefined,
          subject: ticketForm.subject,
          description: ticketForm.description,
          category: ticketForm.category,
          priority: ticketForm.priority,
        }),
      }),
    onSuccess: (res) => {
      setCreateTicketOpen(false);
      setTicketForm({
        customerId: '',
        email: '',
        subject: '',
        description: '',
        category: 'TRAINING_ACCESS',
        priority: 'HIGH',
      });
      setSelectedTicketId(res.data.id);
      setFeedback(`Ticket ${res.data.reference} cree avec calcul SLA et qualification SupportAgent.`);
      queryClient.invalidateQueries({ queryKey: ['support-tickets'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const replyMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/support/tickets/${selectedTicketId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: replyText, isInternal: replyInternal }),
      }),
    onSuccess: () => {
      setReplyText('');
      setFeedback(
        replyInternal
          ? 'Note interne enregistree (masquee sur le Portail Client).'
          : 'Reponse envoyee au client et SLA premiere reponse valide.',
      );
      queryClient.invalidateQueries({ queryKey: ['support-ticket-detail', selectedTicketId] });
      queryClient.invalidateQueries({ queryKey: ['support-tickets'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const resolveTicketMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/support/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'RESOLVED' }),
      }),
    onSuccess: () => {
      setFeedback('Ticket marque comme RESOLU.');
      queryClient.invalidateQueries({ queryKey: ['support-tickets'] });
      if (selectedTicketId) {
        queryClient.invalidateQueries({ queryKey: ['support-ticket-detail', selectedTicketId] });
      }
    },
  });

  const issueTokenMutation = useMutation({
    mutationFn: () =>
      apiFetch('/portal/admin/tokens', {
        method: 'POST',
        body: JSON.stringify({
          customerId: tokenForm.customerId,
          email: tokenForm.email || undefined,
          label: tokenForm.label,
          expiresInDays: Number(tokenForm.expiresInDays),
        }),
      }),
    onSuccess: (res) => {
      setIssueTokenOpen(false);
      setIssuedSecret({
        token: res.data.portalAccessToken,
        path: res.data.portalPath,
      });
      setFeedback('Cle Portail Client generee et hachee en SHA-256.');
      queryClient.invalidateQueries({ queryKey: ['portal-admin-tokens'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const revokeTokenMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/portal/admin/tokens/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Acces Portail Client revoque immediatement.');
      queryClient.invalidateQueries({ queryKey: ['portal-admin-tokens'] });
    },
  });

  const tickets = ticketsQuery.data?.data || [];
  const portalTokens = portalTokensQuery.data?.data || [];
  const customers = customersQuery.data?.data || [];
  const activeDetail = ticketDetailQuery.data?.data;

  const openTicketsCount = tickets.filter(
    (t: any) => t.status === 'OPEN' || t.status === 'IN_PROGRESS',
  ).length;
  const criticalTicketsCount = tickets.filter((t: any) => t.priority === 'CRITICAL').length;
  const resolvedTicketsCount = tickets.filter(
    (t: any) => t.status === 'RESOLVED' || t.status === 'CLOSED',
  ).length;
  const activeTokensCount = portalTokens.filter((t: any) => !t.revokedAt).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Help & Customer Support"
        description="Gestion des tickets SLA clients (attestations, sessions, dossiers CSF/OFPPT) et administration des jetons d acces au Portail Client B2B."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCreateTicketOpen(true)}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              + Ouvrir un Ticket Support
            </button>
            <button
              type="button"
              onClick={() => setIssueTokenOpen(true)}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
            >
              + Generer Acces Portail Client
            </button>
            <Link
              href="/portal"
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated inline-flex items-center"
            >
              Ouvrir Portail Externe
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiMetricCard
          label="Tickets Ouverts"
          value={openTicketsCount}
          subtext={`Sur ${tickets.length} tickets total`}
          tone={openTicketsCount > 0 ? 'warn' : 'ok'}
          onAction={() => switchTab('tickets')}
        />
        <KpiMetricCard
          label="Urgences / Reclamations"
          value={criticalTicketsCount}
          subtext="SLA reponse 2h ouvrees"
          tone={criticalTicketsCount > 0 ? 'err' : 'ok'}
          onAction={() => switchTab('tickets')}
        />
        <KpiMetricCard
          label="Tickets Resolus"
          value={resolvedTicketsCount}
          subtext="Clotures verifiees"
          tone="ok"
        />
        <KpiMetricCard
          label="Acces Portail Actifs"
          value={activeTokensCount}
          subtext="Jetons SHA-256 isoles par client"
          tone="brand"
          onAction={() => switchTab('portal-access')}
        />
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-panel border border-edge bg-surface px-4 py-2.5 text-xs text-ink flex justify-between items-center"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-muted underline min-h-0 py-0.5"
          >
            Fermer
          </button>
        </div>
      )}

      {issuedSecret && (
        <div className="rounded-panel border border-brand bg-surface p-4 space-y-2 text-xs">
          <div className="font-semibold text-ink">
            Jeton Portail Client genere (copiez-le maintenant, seul son condensat SHA-256 est stocke) :
          </div>
          <div className="font-mono bg-canvas border border-edge rounded-control p-2 break-all text-ink">
            {issuedSecret.token}
          </div>
          <div className="flex items-center gap-3">
            <Link href={issuedSecret.path} className="font-semibold text-brand underline">
              Tester cet acces dans /portal
            </Link>
            <button
              type="button"
              onClick={() => setIssuedSecret(null)}
              className="text-muted underline"
            >
              Masquer
            </button>
          </div>
        </div>
      )}

      <div className="enterprise-tablist" role="tablist" aria-label="Sections Support et Portail">
        {(
          [
            ['tickets', `File Tickets Support (${tickets.length})`],
            ['portal-access', `Acces Portail Client B2B (${portalTokens.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => switchTab(id)}
            className="enterprise-tab"
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <DataStateView
              loading={ticketsQuery.isLoading}
              error={ticketsQuery.error as Error | null}
              empty={tickets.length === 0}
              emptyTitle="Aucun ticket support en attente"
              emptyDescription="Les demandes soumises depuis le Portail Client ou ouvertes par les conseillers apparaitront ici."
              emptyActionLabel="+ Ouvrir un Ticket"
              onEmptyAction={() => setCreateTicketOpen(true)}
            >
              <EnterpriseDataTable
                caption="File des tickets support client"
                rows={tickets}
                columns={[
                  {
                    key: 'reference',
                    header: 'Reference',
                    sortable: true,
                    render: (t: any) => (
                      <button
                        type="button"
                        onClick={() => setSelectedTicketId(t.id)}
                        className="font-mono text-xs font-semibold text-brand underline"
                      >
                        {t.reference}
                      </button>
                    ),
                  },
                  {
                    key: 'subject',
                    header: 'Client & Sujet',
                    sortable: true,
                    render: (t: any) => (
                      <div className="text-xs">
                        <div className="font-semibold text-ink">{t.subject}</div>
                        <div className="text-muted">
                          {t.customer?.displayName || t.identity?.displayName || 'Contact externe'} |{' '}
                          {t.category}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'priority',
                    header: 'Priorite / SLA',
                    sortable: true,
                    render: (t: any) => (
                      <div className="space-y-1">
                        <StatusTag
                          tone={
                            t.priority === 'CRITICAL'
                              ? 'err'
                              : t.priority === 'HIGH'
                                ? 'warn'
                                : 'neutral'
                          }
                          label={t.priority}
                        />
                        {t.slaDueAt && (
                          <div className="font-mono text-[11px] text-muted">
                            SLA: {new Date(t.slaDueAt).toISOString().slice(0, 16).replace('T', ' ')}
                          </div>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Statut',
                    sortable: true,
                    render: (t: any) => (
                      <StatusTag
                        tone={
                          t.status === 'RESOLVED' || t.status === 'CLOSED'
                            ? 'ok'
                            : t.status === 'OPEN'
                              ? 'warn'
                              : 'brand'
                        }
                        label={t.status}
                      />
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Action',
                    hideable: false,
                    render: (t: any) => (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedTicketId(t.id)}
                          className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                        >
                          Traiter
                        </button>
                        {t.status !== 'RESOLVED' && t.status !== 'CLOSED' && (
                          <button
                            type="button"
                            onClick={() => resolveTicketMutation.mutate(t.id)}
                            className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                          >
                            Resoudre
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </DataStateView>
          </div>

          <aside className="rounded-panel border border-edge bg-surface p-4 space-y-3">
            {!selectedTicketId ? (
              <p className="text-xs text-muted">
                Selectionnez un ticket pour consulter les echanges client, les notes internes et la suggestion SupportAgent.
              </p>
            ) : ticketDetailQuery.isLoading ? (
              <progress className="w-full" />
            ) : activeDetail ? (
              <>
                <div className="border-b border-edge pb-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-ink">
                      {activeDetail.reference}
                    </span>
                    <StatusTag tone="brand" label={activeDetail.status} />
                  </div>
                  <h2 className="text-sm font-semibold text-ink">{activeDetail.subject}</h2>
                  <p className="text-xs text-muted">
                    Client: {activeDetail.customer?.displayName || 'Non rattache'} | Canal:{' '}
                    {activeDetail.sourceChannel}
                  </p>
                </div>

                {activeDetail.aiSuggestedReply && (
                  <div className="rounded-control border border-edge bg-canvas p-2.5 space-y-1.5 text-xs">
                    <div className="font-semibold text-ink">Reponse suggeree (SupportAgent) :</div>
                    <p className="text-muted">{activeDetail.aiSuggestedReply}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyText(activeDetail.aiSuggestedReply);
                        setReplyInternal(false);
                      }}
                      className="rounded-control border border-control bg-surface px-2 py-1 text-[11px] font-medium text-ink"
                    >
                      Utiliser ce brouillon
                    </button>
                  </div>
                )}

                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {(activeDetail.messages || []).map((m: any) => (
                    <div
                      key={m.id}
                      className={`rounded-control border p-2.5 text-xs ${
                        m.isInternal
                          ? 'border-amber-300 bg-amber-50 text-slate-900'
                          : 'border-edge bg-canvas text-ink'
                      }`}
                    >
                      <div className="flex justify-between font-mono text-[10.5px] text-muted mb-1">
                        <span>
                          {m.isInternal ? '[NOTE INTERNE MASQUEE PORTAIL]' : m.senderType}
                        </span>
                        <span>{new Date(m.createdAt).toISOString().slice(0, 16).replace('T', ' ')}</span>
                      </div>
                      <p>{m.content}</p>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    replyMutation.mutate();
                  }}
                  className="space-y-2 pt-2 border-t border-edge"
                >
                  <label htmlFor="support-reply-box" className="text-xs font-medium text-ink block">
                    Message ou note interne
                  </label>
                  <textarea
                    id="support-reply-box"
                    rows={3}
                    required
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Saisissez votre reponse verifiee..."
                    className="w-full rounded-control border border-control bg-canvas p-2 text-xs text-ink"
                  />
                  <label className="flex items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={replyInternal}
                      onChange={(e) => setReplyInternal(e.target.checked)}
                    />
                    Enregistrer comme note interne (jamais visible par le client)
                  </label>
                  <button
                    type="submit"
                    disabled={replyMutation.isPending}
                    className="w-full rounded-control bg-brand px-3 py-2 text-xs font-semibold text-brand-ink"
                  >
                    Publier
                  </button>
                </form>
              </>
            ) : null}
          </aside>
        </div>
      )}

      {tab === 'portal-access' && (
        <DataStateView
          loading={portalTokensQuery.isLoading}
          error={portalTokensQuery.error as Error | null}
          empty={portalTokens.length === 0}
          emptyTitle="Aucun jeton Portail Client emis"
          emptyDescription="Generez un acces securise isole par compte client pour permettre la consultation des devis, factures, inscriptions et certificats."
          emptyActionLabel="+ Generer un Acces Portail"
          onEmptyAction={() => setIssueTokenOpen(true)}
        >
          <EnterpriseDataTable
            caption="Jetons d acces au Portail Client B2B"
            rows={portalTokens}
            columns={[
              {
                key: 'customer',
                header: 'Compte Client',
                sortable: true,
                getSortValue: (t: any) => t.customer?.displayName || '',
                render: (t: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{t.customer?.displayName}</div>
                    <div className="font-mono text-muted">{t.customer?.customerCode}</div>
                  </div>
                ),
              },
              {
                key: 'email',
                header: 'Email / Libelle',
                render: (t: any) => (
                  <div className="text-xs">
                    <div className="text-ink">{t.email}</div>
                    <div className="text-muted">{t.label}</div>
                  </div>
                ),
              },
              {
                key: 'expiresAt',
                header: 'Expiration',
                render: (t: any) => (
                  <span className="font-mono text-xs text-ink">
                    {new Date(t.expiresAt).toISOString().slice(0, 10)}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Etat',
                render: (t: any) => (
                  <StatusTag
                    tone={t.revokedAt ? 'err' : 'ok'}
                    label={t.revokedAt ? 'REVOQUE' : 'ACTIF'}
                  />
                ),
              },
              {
                key: 'actions',
                header: 'Securite',
                hideable: false,
                render: (t: any) =>
                  !t.revokedAt ? (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmRevokeToken({
                          id: t.id,
                          label: t.label || 'Acces Portail',
                          email: t.email || '',
                        })
                      }
                      className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                    >
                      Revoquer
                    </button>
                  ) : (
                    <span className="text-xs text-muted">Ferme</span>
                  ),
              },
            ]}
          />
        </DataStateView>
      )}

      <ModalDialog
        open={createTicketOpen}
        onClose={() => setCreateTicketOpen(false)}
        title="Ouvrir un Ticket Support Client"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTicketMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="tkt-cust" className="text-xs font-medium text-ink">
              Compte Client B2B (optionnel si email renseigne)
            </label>
            <select
              id="tkt-cust"
              value={ticketForm.customerId}
              onChange={(e) => setTicketForm({ ...ticketForm, customerId: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner un client...</option>
              {customers.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.customerCode} - {c.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="tkt-email" className="text-xs font-medium text-ink">
              Email du demandeur
            </label>
            <input
              id="tkt-email"
              type="email"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={ticketForm.email}
              onChange={(e) => setTicketForm({ ...ticketForm, email: e.target.value })}
              placeholder="contact@entreprise.ma"
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="tkt-cat" className="text-xs font-medium text-ink">
                Categorie
              </label>
              <select
                id="tkt-cat"
                value={ticketForm.category}
                onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="TRAINING_ACCESS">TRAINING_ACCESS</option>
                <option value="CERTIFICATE">CERTIFICATE</option>
                <option value="BILLING_CSF">BILLING_CSF</option>
                <option value="COMPLAINT">COMPLAINT</option>
                <option value="GENERAL">GENERAL</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="tkt-prio" className="text-xs font-medium text-ink">
                Priorite SLA
              </label>
              <select
                id="tkt-prio"
                value={ticketForm.priority}
                onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="MEDIUM">MEDIUM (24h)</option>
                <option value="HIGH">HIGH (8h)</option>
                <option value="CRITICAL">CRITICAL (2h)</option>
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="tkt-subj" className="text-xs font-medium text-ink">
              Sujet
            </label>
            <input
              id="tkt-subj"
              required
              value={ticketForm.subject}
              onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="tkt-desc" className="text-xs font-medium text-ink">
              Description detaillee
            </label>
            <textarea
              id="tkt-desc"
              rows={3}
              required
              value={ticketForm.description}
              onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })}
              className="rounded-control border border-control bg-surface p-2 text-xs text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={createTicketMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Creer et Qualifier le Ticket
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={issueTokenOpen}
        onClose={() => setIssueTokenOpen(false)}
        title="Generer un Acces Portail Client B2B"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            issueTokenMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="ptl-cust" className="text-xs font-medium text-ink">
              Compte Client autorise
            </label>
            <select
              id="ptl-cust"
              required
              value={tokenForm.customerId}
              onChange={(e) => setTokenForm({ ...tokenForm, customerId: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner un client...</option>
              {customers.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.customerCode} - {c.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="ptl-email" className="text-xs font-medium text-ink">
              Email destinataire
            </label>
            <input
              id="ptl-email"
              type="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={tokenForm.email}
              onChange={(e) => setTokenForm({ ...tokenForm, email: e.target.value })}
              placeholder="drh@client.ma"
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="ptl-days" className="text-xs font-medium text-ink">
              Duree de validite (jours)
            </label>
            <input
              id="ptl-days"
              type="number"
              min={1}
              max={365}
              value={tokenForm.expiresInDays}
              onChange={(e) =>
                setTokenForm({ ...tokenForm, expiresInDays: Number(e.target.value) })
              }
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={issueTokenMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Emettre le Jeton Portail Securise
          </button>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmRevokeToken)}
        onClose={() => setConfirmRevokeToken(null)}
        title="Revoquer ce jeton Portail Client ?"
        description={`L'acces externe "${confirmRevokeToken?.label || ''}" (${confirmRevokeToken?.email || ''}) sera immediatement invalide (HTTP 401).`}
        confirmLabel="Revoquer l'acces"
        destructive
        busy={revokeTokenMutation.isPending}
        onConfirm={() => {
          if (!confirmRevokeToken) return;
          revokeTokenMutation.mutate(confirmRevokeToken.id);
          setConfirmRevokeToken(null);
        }}
      />
    </div>
  );
}
