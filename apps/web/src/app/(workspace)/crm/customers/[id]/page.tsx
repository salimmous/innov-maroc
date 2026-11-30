'use client';

import React, { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bot,
  Calendar,
  CheckSquare,
  FileText,
  GraduationCap,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  ActivityTimeline,
  DataStateView,
  DetailPanel,
  EmptyState,
  KPIWidget,
  ResponsiveTable,
  SideDrawer,
  StatusBadge,
  UserAvatar,
  formatMad,
} from '@/components/ui';

type CenterTab =
  | 'timeline'
  | 'communications'
  | 'commercial'
  | 'training'
  | 'support';

export default function CustomerUnified360Page() {
  const params = useParams<{ id: string }>();
  const customerId = params.id;
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<CenterTab>('timeline');
  const [noteText, setNoteText] = useState('');
  const [callDrawerOpen, setCallDrawerOpen] = useState(false);
  const [taskDrawerOpen, setTaskDrawerOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [callForm, setCallForm] = useState({
    activityType: 'CALL',
    summary: '',
    details: '',
    nextFollowUpDate: '',
  });

  const [taskForm, setTaskForm] = useState({
    title: '',
    priority: 'HIGH',
    dueAt: '',
  });

  const profileQuery = useQuery({
    queryKey: ['customer-360', customerId],
    queryFn: () => apiFetch<any>(`/crm/customers/${customerId}`),
    enabled: Boolean(customerId),
  });

  const refreshAiSummaryMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/crm/customers/${customerId}/ai-summary`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Synthese IA actualisee a partir de l historique complet.');
      queryClient.invalidateQueries({ queryKey: ['customer-360', customerId] });
    },
  });

  const addNoteMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/notes', {
        method: 'POST',
        body: JSON.stringify({ customerId, content: noteText }),
      }),
    onSuccess: () => {
      setNoteText('');
      setFeedback('Note ajoutee au dossier client.');
      queryClient.invalidateQueries({ queryKey: ['customer-360', customerId] });
    },
  });

  const logCallMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/calls', {
        method: 'POST',
        body: JSON.stringify({
          ...callForm,
          customerId,
          nextFollowUpDate: callForm.nextFollowUpDate || undefined,
        }),
      }),
    onSuccess: () => {
      setCallDrawerOpen(false);
      setCallForm({
        activityType: 'CALL',
        summary: '',
        details: '',
        nextFollowUpDate: '',
      });
      setFeedback('Appel / reunion enregistre dans la chronologie.');
      queryClient.invalidateQueries({ queryKey: ['customer-360', customerId] });
    },
  });

  const createTaskMutation = useMutation({
    mutationFn: () =>
      apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskForm.title,
          priority: taskForm.priority,
          dueAt: taskForm.dueAt || undefined,
          customerId,
          taskType: 'FOLLOW_UP',
        }),
      }),
    onSuccess: () => {
      setTaskDrawerOpen(false);
      setTaskForm({ title: '', priority: 'HIGH', dueAt: '' });
      setFeedback('Tache de suivi planifiee.');
      queryClient.invalidateQueries({ queryKey: ['customer-360', customerId] });
    },
  });

  const c = profileQuery.data?.data;

  const timelineItems = useMemo(() => {
    const raw: any[] = c?.unifiedTimeline || [];
    return raw.map((ev: any, idx: number) => ({
      id: ev.id || `tl-${idx}`,
      title: ev.title || ev.summary || ev.type || 'Interaction',
      description: ev.detail || ev.description || ev.content,
      category: ev.channel || ev.type,
      tone: (
        ev.type === 'INVOICE'
          ? 'success'
          : ev.type === 'WHATSAPP'
            ? 'info'
            : 'neutral'
      ) as 'success' | 'info' | 'neutral',
      timestamp: ev.occurredAt || ev.createdAt
        ? new Date(ev.occurredAt || ev.createdAt).toLocaleString('fr-MA', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '',
    }));
  }, [c]);

  const openTasks = (c?.tasks || []).filter((t: any) => t.status !== 'COMPLETED');
  const upcomingAppointments = (c?.appointments || []).filter(
    (a: any) => a.status !== 'CANCELLED',
  );
  const emails = (c?.identity?.emailsJson || [c?.billingEmail || c?.contact?.email]).filter(
    Boolean,
  );
  const phones = (c?.identity?.phonesJson || [c?.billingPhone || c?.contact?.phone]).filter(
    Boolean,
  );
  const interests: any[] = c?.identity?.interests || [];
  const tags: string[] = (c?.tags || []).map((t: any) => t.name || t.tag?.name).filter(Boolean);

  return (
    <div className="space-y-5">
      {/* Top Context Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-edge">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/crm?tab=customers"
            aria-label="Retour a la liste clients"
            className="inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge bg-surface text-muted hover:bg-canvas hover:text-ink shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <UserAvatar name={c?.displayName || 'Client'} size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-semibold tracking-tight text-ink truncate">
                {c?.displayName || 'Chargement du profil...'}
              </h1>
              {c?.lifecycleStage && (
                <StatusBadge tone="brand" label={c.lifecycleStage} />
              )}
              {c?.customerCode && (
                <span className="font-mono text-xs text-muted">{c.customerCode}</span>
              )}
            </div>
            <p className="text-xs text-muted truncate">
              {c?.company?.name || c?.customerType || 'Profil client unifie 360'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCallDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink"
          >
            <Phone className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Consigner Appel / RDV</span>
          </button>
          <button
            type="button"
            onClick={() => setTaskDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3 py-1.5 text-xs font-medium text-white"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Planifier Relance</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-panel border border-status-ok-edge bg-status-ok-bg px-4 py-2 text-xs text-status-ok-ink"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline min-h-0"
          >
            Fermer
          </button>
        </div>
      )}

      <DataStateView
        loading={profileQuery.isLoading}
        error={profileQuery.error as Error | null}
        onRetry={() => profileQuery.refetch()}
      >
        {c && (
          <div className="space-y-5">
            {/* Compact Financial & Engagement KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <KPIWidget
                label="Total Facture TTC"
                value={formatMad(c.summaryMetrics?.totalInvoicedMad ?? 0)}
                subtext={`${c.invoices?.length ?? 0} facture(s) | ${c.quotations?.length ?? 0} devis`}
              />
              <KPIWidget
                label="Encaisse Verifie"
                value={formatMad(c.summaryMetrics?.verifiedPaidMad ?? 0)}
                subtext={`${c.payments?.length ?? 0} reglement(s)`}
                tone="success"
              />
              <KPIWidget
                label="Solde a Recouvrer"
                value={formatMad(c.summaryMetrics?.outstandingBalanceMad ?? 0)}
                subtext={`Conditions: ${c.paymentTermsDays ?? 30} jours`}
                tone={(c.summaryMetrics?.outstandingBalanceMad ?? 0) > 0 ? 'warning' : 'success'}
              />
              <KPIWidget
                label="Formations & Suivi"
                value={`${c.registrations?.length ?? 0} inscr.`}
                subtext={`${openTasks.length} tache(s) ouverte(s)`}
              />
            </div>

            {/* ATTIO-INSPIRED 3-COLUMN SPLIT LAYOUT */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* LEFT COLUMN (3 cols): Identity, Contact, Company, Owner, Tags, Consent */}
              <div className="xl:col-span-3 space-y-4">
                <DetailPanel
                  title="Identite & Coordonnees"
                  subtitle={c.identity?.reference || 'Identite unifiee'}
                  fields={[
                    {
                      label: 'Entreprise',
                      value: c.company?.name || c.displayName,
                    },
                    {
                      label: 'Contact principal',
                      value:
                        c.contact?.fullName ||
                        c.company?.contacts?.[0]?.fullName ||
                        '-',
                    },
                    {
                      label: 'Email',
                      value: emails.join(', ') || '-',
                    },
                    {
                      label: 'Telephone',
                      value: (
                        <span className="tabular-nums">
                          {phones.join(', ') || '-'}
                        </span>
                      ),
                    },
                    {
                      label: 'ICE',
                      value: (
                        <span className="font-mono">
                          {c.ice || c.company?.ice || 'Non renseigne'}
                        </span>
                      ),
                    },
                    {
                      label: 'Source',
                      value: c.summaryMetrics?.primarySource || c.originSource || '-',
                    },
                    {
                      label: 'Owner',
                      value: c.accountManager
                        ? `${c.accountManager.firstName} ${c.accountManager.lastName}`
                        : 'Direction Commerciale',
                    },
                    {
                      label: 'Statut',
                      value: <StatusBadge tone="brand" label={c.lifecycleStage} />,
                    },
                  ]}
                >
                  {tags.length > 0 && (
                    <div className="pt-2 border-t border-edge flex flex-wrap gap-1.5">
                      {tags.map((t) => (
                        <span
                          key={t}
                          className="rounded-tag border border-edge bg-canvas px-2 py-0.5 text-[11px] text-muted"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </DetailPanel>

                <DetailPanel
                  title="Confidentialite Loi 09-08"
                  action={
                    <ShieldCheck
                      className="h-4 w-4 text-status-ok"
                      aria-hidden="true"
                    />
                  }
                >
                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge
                      tone={
                        c.identity?.preference?.doNotContactMarketing
                          ? 'danger'
                          : 'success'
                      }
                      label={
                        c.identity?.preference?.doNotContactMarketing
                          ? 'Opt-out Marketing'
                          : 'Marketing Autorise'
                      }
                    />
                    <StatusBadge
                      tone="info"
                      label={
                        c.identity?.preference?.transactionalAllowed !== false
                          ? 'Transactionnel Actif'
                          : 'Restreint'
                      }
                    />
                  </div>
                </DetailPanel>

                {/* Quick Actions */}
                <section className="rounded-panel border border-edge bg-surface p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-muted">Actions rapides</h3>
                  <div className="grid grid-cols-1 gap-1.5">
                    <Link
                      href="/communications"
                      className="flex items-center gap-2 rounded-control border border-edge bg-canvas/50 hover:bg-canvas px-3 py-2 text-xs font-medium text-ink"
                    >
                      <Mail className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                      <span>Ouvrir la boite de reception</span>
                    </Link>
                    <Link
                      href="/sales?tab=quotations"
                      className="flex items-center gap-2 rounded-control border border-edge bg-canvas/50 hover:bg-canvas px-3 py-2 text-xs font-medium text-ink"
                    >
                      <FileText className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                      <span>Creer un devis / facture</span>
                    </Link>
                    <Link
                      href="/training?tab=sessions"
                      className="flex items-center gap-2 rounded-control border border-edge bg-canvas/50 hover:bg-canvas px-3 py-2 text-xs font-medium text-ink"
                    >
                      <GraduationCap className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                      <span>Inscrire a une formation</span>
                    </Link>
                  </div>
                </section>
              </div>

              {/* CENTER COLUMN (6 cols): Activity Timeline, Notes, Emails, WhatsApp, Deals, Training */}
              <div className="xl:col-span-6 space-y-4">
                <div className="rounded-panel border border-edge bg-surface overflow-hidden">
                  <div
                    className="enterprise-tablist"
                    role="tablist"
                    aria-label="Sections du dossier client"
                  >
                    {(
                      [
                        ['timeline', `Activite (${timelineItems.length})`],
                        [
                          'communications',
                          `Messages (${(c.emailThreads?.length ?? 0) + (c.waConversations?.length ?? 0)})`,
                        ],
                        [
                          'commercial',
                          `Commercial (${(c.opportunities?.length ?? 0) + (c.quotations?.length ?? 0) + (c.invoices?.length ?? 0)})`,
                        ],
                        ['training', `Formations (${c.registrations?.length ?? 0})`],
                        [
                          'support',
                          `Support & Contrats (${(c.supportTickets?.length ?? 0) + (c.contracts?.length ?? 0)})`,
                        ],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={tab === id}
                        onClick={() => setTab(id)}
                        className="enterprise-tab"
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="p-4 sm:p-5 space-y-4">
                    {tab === 'timeline' && (
                      <>
                        {/* Inline Quick Note Composer */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!noteText.trim()) return;
                            addNoteMutation.mutate();
                          }}
                          className="rounded-control border border-edge bg-canvas/60 p-3 space-y-2"
                        >
                          <textarea
                            rows={2}
                            value={noteText}
                            onChange={(e) => setNoteText(e.target.value)}
                            placeholder="Ajouter une note interne, un compte-rendu ou un point de vigilance..."
                            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-[13px] text-ink"
                          />
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={addNoteMutation.isPending || !noteText.trim()}
                              className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3 py-1.5 min-h-0 text-xs font-medium text-white disabled:opacity-50"
                            >
                              <Send className="h-3 w-3" aria-hidden="true" />
                              <span>Ajouter la note</span>
                            </button>
                          </div>
                        </form>

                        <ActivityTimeline items={timelineItems} />
                      </>
                    )}

                    {tab === 'communications' && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-muted inline-flex items-center gap-1.5">
                            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Fils Outlook ({c.emailThreads?.length ?? 0})</span>
                          </h3>
                          {(c.emailThreads || []).length === 0 ? (
                            <p className="text-xs text-muted">Aucun fil Outlook associe.</p>
                          ) : (
                            (c.emailThreads || []).map((t: any) => (
                              <div
                                key={t.id}
                                className="rounded-control border border-edge bg-canvas/50 p-3 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[13px] font-medium text-ink">
                                    {t.subject}
                                  </span>
                                  <StatusBadge
                                    tone={t.isAnswered ? 'success' : 'warning'}
                                    label={t.isAnswered ? 'Repondu' : 'En attente'}
                                  />
                                </div>
                                <p className="text-xs text-muted">
                                  {t.messages?.length ?? 0} message(s) - Intent IA: {t.aiIntent || 'General'}
                                </p>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="space-y-2 pt-3 border-t border-edge">
                          <h3 className="text-xs font-semibold text-muted inline-flex items-center gap-1.5">
                            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Conversations WhatsApp ({c.waConversations?.length ?? 0})</span>
                          </h3>
                          {(c.waConversations || []).length === 0 ? (
                            <p className="text-xs text-muted">Aucune conversation WhatsApp.</p>
                          ) : (
                            (c.waConversations || []).map((w: any) => (
                              <div
                                key={w.id}
                                className="rounded-control border border-edge bg-canvas/50 p-3 flex items-center justify-between gap-2"
                              >
                                <div>
                                  <p className="text-[13px] font-medium text-ink">
                                    {w.profileName || w.waPhone}
                                  </p>
                                  <p className="text-xs text-muted tabular-nums">
                                    {w.waPhone}
                                  </p>
                                </div>
                                <StatusBadge tone="info" label={w.state} />
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    {tab === 'commercial' && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-muted">
                            Opportunites ({c.opportunities?.length ?? 0})
                          </h3>
                          {(c.opportunities || []).length === 0 ? (
                            <p className="text-xs text-muted">Aucune opportunite enregistree.</p>
                          ) : (
                            <ResponsiveTable
                              caption="Opportunites du client"
                              headers={['Titre', 'Montant', 'Probabilite', 'Statut']}
                            >
                              {(c.opportunities || []).map((o: any) => (
                                <tr key={o.id}>
                                  <td data-label="Titre" className="font-medium text-ink">
                                    {o.title}
                                  </td>
                                  <td data-label="Montant" className="tabular-nums">
                                    {formatMad(o.amountMad)}
                                  </td>
                                  <td data-label="Probabilite" className="tabular-nums">
                                    {o.probability ?? 0}%
                                  </td>
                                  <td data-label="Statut">
                                    <StatusBadge tone="brand" label={o.status || 'OPEN'} />
                                  </td>
                                </tr>
                              ))}
                            </ResponsiveTable>
                          )}
                        </div>

                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-muted">
                            Devis & Factures ({(c.quotations?.length ?? 0) + (c.invoices?.length ?? 0)})
                          </h3>
                          {(c.invoices || []).length === 0 && (c.quotations || []).length === 0 ? (
                            <p className="text-xs text-muted">Aucun devis ni facture.</p>
                          ) : (
                            <ResponsiveTable
                              caption="Documents financiers du client"
                              headers={['Type', 'Reference', 'Montant TTC', 'Statut']}
                            >
                              {(c.quotations || []).map((q: any) => (
                                <tr key={`q-${q.id}`}>
                                  <td data-label="Type">Devis</td>
                                  <td data-label="Reference" className="font-mono text-xs">
                                    {q.reference}
                                  </td>
                                  <td data-label="Montant TTC" className="tabular-nums">
                                    {formatMad(q.totalTtc ?? q.totalMad)}
                                  </td>
                                  <td data-label="Statut">
                                    <StatusBadge tone="info" label={q.status} />
                                  </td>
                                </tr>
                              ))}
                              {(c.invoices || []).map((inv: any) => (
                                <tr key={`i-${inv.id}`}>
                                  <td data-label="Type">Facture</td>
                                  <td data-label="Reference" className="font-mono text-xs">
                                    {inv.reference}
                                  </td>
                                  <td data-label="Montant TTC" className="tabular-nums">
                                    {formatMad(inv.totalTtc ?? inv.totalMad)}
                                  </td>
                                  <td data-label="Statut">
                                    <StatusBadge
                                      tone={
                                        inv.status === 'PAID'
                                          ? 'success'
                                          : inv.status === 'OVERDUE'
                                            ? 'danger'
                                            : 'warning'
                                      }
                                      label={inv.status}
                                    />
                                  </td>
                                </tr>
                              ))}
                            </ResponsiveTable>
                          )}
                        </div>
                      </div>
                    )}

                    {tab === 'training' && (
                      <div className="space-y-3">
                        {(c.registrations || []).length === 0 ? (
                          <EmptyState
                            title="Aucune inscription formation"
                            description="Ce client n a pas encore de participants inscrits sur une session."
                          />
                        ) : (
                          <ResponsiveTable
                            caption="Inscriptions formation"
                            headers={['Programme', 'Participant', 'Statut', 'Certificat']}
                          >
                            {(c.registrations || []).map((r: any) => (
                              <tr key={r.id}>
                                <td data-label="Programme" className="font-medium text-ink">
                                  {r.session?.programme?.title || 'Session formation'}
                                </td>
                                <td data-label="Participant">
                                  {r.participant
                                    ? `${r.participant.firstName || ''} ${r.participant.lastName || ''}`.trim()
                                    : r.participantName || r.contact?.fullName || '-'}
                                </td>
                                <td data-label="Statut">
                                  <StatusBadge tone="brand" label={r.status} />
                                </td>
                                <td data-label="Certificat">
                                  {r.certificate ? (
                                    <StatusBadge tone="success" label="Delivre" />
                                  ) : (
                                    <span className="text-xs text-muted">En cours</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </ResponsiveTable>
                        )}
                      </div>
                    )}

                    {tab === 'support' && (
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-muted">
                            Tickets Support ({c.supportTickets?.length ?? 0})
                          </h3>
                          {(c.supportTickets || []).length === 0 ? (
                            <p className="text-xs text-muted">Aucun ticket support ouvert.</p>
                          ) : (
                            (c.supportTickets || []).map((t: any) => (
                              <div
                                key={t.id}
                                className="rounded-control border border-edge bg-canvas/50 p-3 flex items-center justify-between gap-2"
                              >
                                <div>
                                  <p className="text-[13px] font-medium text-ink">
                                    {t.reference} - {t.subject}
                                  </p>
                                  <p className="text-xs text-muted">Priorite: {t.priority}</p>
                                </div>
                                <StatusBadge tone="warning" label={t.status} />
                              </div>
                            ))
                          )}
                        </div>

                        <div className="space-y-2 pt-3 border-t border-edge">
                          <h3 className="text-xs font-semibold text-muted">
                            Contrats & Conventions CSF ({c.contracts?.length ?? 0})
                          </h3>
                          {(c.contracts || []).length === 0 ? (
                            <p className="text-xs text-muted">Aucun contrat associe.</p>
                          ) : (
                            (c.contracts || []).map((ct: any) => (
                              <div
                                key={ct.id}
                                className="rounded-control border border-edge bg-canvas/50 p-3 flex items-center justify-between gap-2"
                              >
                                <div>
                                  <p className="text-[13px] font-medium text-ink">
                                    {ct.reference} - {ct.title}
                                  </p>
                                  <p className="text-xs text-muted tabular-nums">
                                    {formatMad(ct.totalTtcMad ?? ct.valueHtMad ?? ct.valueMad)}
                                  </p>
                                </div>
                                <StatusBadge tone="brand" label={ct.status} />
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN (3 cols): AI Summary, Interests, Open Tasks, Appointments, Next Action */}
              <div className="xl:col-span-3 space-y-4">
                <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-edge">
                    <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink">
                      <Bot className="h-4 w-4 text-brand" aria-hidden="true" />
                      <span>Synthese IA</span>
                    </span>
                    <button
                      type="button"
                      disabled={refreshAiSummaryMutation.isPending}
                      onClick={() => refreshAiSummaryMutation.mutate()}
                      aria-label="Actualiser la synthese IA"
                      className="inline-flex items-center gap-1 rounded-control border border-edge bg-canvas hover:bg-elevated px-2 py-1 min-h-0 text-[11px] font-medium text-ink disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      <span>Actualiser</span>
                    </button>
                  </div>
                  <p className="text-xs text-ink leading-relaxed">
                    {c.aiIntelligence?.executiveSummary ||
                      c.aiExecutiveSummary ||
                      c.aiSummary ||
                      c.aiProfile?.summary ||
                      'Lancez une synthese IA pour analyser les echanges, opportunites et signaux de retention de ce compte.'}
                  </p>
                  {(c.aiIntelligence?.recommendedNextAction || c.aiRecommendedAction) && (
                    <div className="rounded-control border border-blue-200 bg-brand-subtle/60 p-2.5 space-y-1">
                      <p className="text-[11px] font-semibold text-brand-subtle-ink inline-flex items-center gap-1">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Prochaine action recommandee
                      </p>
                      <p className="text-xs text-ink">
                        {c.aiIntelligence?.recommendedNextAction || c.aiRecommendedAction}
                      </p>
                    </div>
                  )}
                </section>

                <DetailPanel title="Centres d interet Formation">
                  {interests.length === 0 ? (
                    <p className="text-xs text-muted">
                      {c.summaryMetrics?.primaryCategory || 'Aucun interet declare.'}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {interests.map((int: any, i: number) => (
                        <StatusBadge
                          key={int.id || i}
                          tone="neutral"
                          label={int.label || int.categoryName || 'Interet'}
                          dot={false}
                        />
                      ))}
                    </div>
                  )}
                </DetailPanel>

                <DetailPanel
                  title={`Taches ouvertes (${openTasks.length})`}
                  action={
                    <button
                      type="button"
                      onClick={() => setTaskDrawerOpen(true)}
                      className="text-xs font-medium text-brand hover:underline min-h-0"
                    >
                      + Ajouter
                    </button>
                  }
                >
                  {openTasks.length === 0 ? (
                    <p className="text-xs text-muted">Aucune tache ouverte.</p>
                  ) : (
                    <ul className="space-y-2 m-0 p-0 list-none">
                      {openTasks.slice(0, 5).map((t: any) => (
                        <li
                          key={t.id}
                          className="rounded-control border border-edge bg-canvas/50 p-2.5 text-xs space-y-0.5"
                        >
                          <p className="font-medium text-ink inline-flex items-center gap-1.5">
                            <CheckSquare className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
                            <span>{t.title}</span>
                          </p>
                          <p className="text-[11px] text-muted tabular-nums">
                            {t.dueAt
                              ? `Echeance: ${new Date(t.dueAt).toLocaleDateString('fr-MA')}`
                              : t.priority}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </DetailPanel>

                <DetailPanel title={`Rendez-vous (${upcomingAppointments.length})`}>
                  {upcomingAppointments.length === 0 ? (
                    <p className="text-xs text-muted">Aucun rendez-vous planifie.</p>
                  ) : (
                    <ul className="space-y-2 m-0 p-0 list-none">
                      {upcomingAppointments.slice(0, 4).map((a: any) => (
                        <li
                          key={a.id}
                          className="rounded-control border border-edge bg-canvas/50 p-2.5 text-xs space-y-0.5"
                        >
                          <p className="font-medium text-ink inline-flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-status-info shrink-0" aria-hidden="true" />
                            <span>{a.title || a.subject || 'Rendez-vous'}</span>
                          </p>
                          <p className="text-[11px] text-muted tabular-nums">
                            {a.scheduledStartAt || a.scheduledAt
                              ? new Date(a.scheduledStartAt || a.scheduledAt).toLocaleString('fr-MA')
                              : a.status}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </DetailPanel>
              </div>
            </div>
          </div>
        )}
      </DataStateView>

      {/* SideDrawer: Log Call / Meeting */}
      <SideDrawer
        open={callDrawerOpen}
        onClose={() => setCallDrawerOpen(false)}
        title="Consigner un appel ou une reunion"
        subtitle="Enregistrement trace dans la chronologie unifiee du client"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            logCallMutation.mutate();
          }}
          className="space-y-3.5"
        >
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Type d interaction</label>
            <select
              value={callForm.activityType}
              onChange={(e) =>
                setCallForm((p) => ({ ...p, activityType: e.target.value }))
              }
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="CALL">Appel telephonique</option>
              <option value="MEETING">Reunion client / Visio</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Resume *</label>
            <input
              required
              value={callForm.summary}
              onChange={(e) =>
                setCallForm((p) => ({ ...p, summary: e.target.value }))
              }
              placeholder="Ex: Cadrage besoin formation Achats intra-entreprise"
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Details</label>
            <textarea
              rows={4}
              value={callForm.details}
              onChange={(e) =>
                setCallForm((p) => ({ ...p, details: e.target.value }))
              }
              placeholder="Compte-rendu, decisions, participants, budget evoque..."
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Prochaine relance</label>
            <input
              type="date"
              value={callForm.nextFollowUpDate}
              onChange={(e) =>
                setCallForm((p) => ({ ...p, nextFollowUpDate: e.target.value }))
              }
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-edge">
            <button
              type="button"
              onClick={() => setCallDrawerOpen(false)}
              className="rounded-control border border-control bg-surface px-3.5 py-2 text-xs font-medium text-ink"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={logCallMutation.isPending}
              className="rounded-control bg-brand hover:bg-brand-hover px-4 py-2 text-xs font-medium text-white"
            >
              {logCallMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </SideDrawer>

      {/* SideDrawer: Create Follow-Up Task */}
      <SideDrawer
        open={taskDrawerOpen}
        onClose={() => setTaskDrawerOpen(false)}
        title="Planifier une tache de suivi"
        subtitle="Rattachee automatiquement a ce compte client"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTaskMutation.mutate();
          }}
          className="space-y-3.5"
        >
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Objet de la relance *</label>
            <input
              required
              value={taskForm.title}
              onChange={(e) =>
                setTaskForm((p) => ({ ...p, title: e.target.value }))
              }
              placeholder="Ex: Relancer validation devis intra-entreprise"
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink">Priorite</label>
              <select
                value={taskForm.priority}
                onChange={(e) =>
                  setTaskForm((p) => ({ ...p, priority: e.target.value }))
                }
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="LOW">Basse</option>
                <option value="MEDIUM">Normale</option>
                <option value="HIGH">Haute</option>
                <option value="CRITICAL">Critique</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink">Echeance</label>
              <input
                type="date"
                value={taskForm.dueAt}
                onChange={(e) =>
                  setTaskForm((p) => ({ ...p, dueAt: e.target.value }))
                }
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-edge">
            <button
              type="button"
              onClick={() => setTaskDrawerOpen(false)}
              className="rounded-control border border-control bg-surface px-3.5 py-2 text-xs font-medium text-ink"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={createTaskMutation.isPending}
              className="rounded-control bg-brand hover:bg-brand-hover px-4 py-2 text-xs font-medium text-white"
            >
              {createTaskMutation.isPending ? 'Creation...' : 'Creer la tache'}
            </button>
          </div>
        </form>
      </SideDrawer>
    </div>
  );
}
