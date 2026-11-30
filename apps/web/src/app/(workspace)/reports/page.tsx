'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { apiFetch, downloadAuthenticatedBlob } from '@/lib/api';
import {
  ChartContainer,
  DataStateView,
  DateRangePicker,
  EnterpriseDataTable,
  KPIWidget,
  PageHeader,
  ResponsiveTable,
  StatusBadge,
  formatMad,
} from '@/components/ui';

type ReportDomain =
  | 'overview'
  | 'sales'
  | 'training'
  | 'finance'
  | 'marketing'
  | 'operations';

export default function ReportsEnterprisePage() {
  const [domain, setDomain] = useState<ReportDomain>('overview');
  const [range, setRange] = useState({ from: '', to: '' });

  const analyticsQuery = useQuery({
    queryKey: ['reports-analytics'],
    queryFn: () => apiFetch<any>('/reports/analytics'),
  });

  const dashboardQuery = useQuery({
    queryKey: ['reports-dashboard-bi', range.from, range.to],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (range.from) qs.set('from', range.from);
      if (range.to) qs.set('to', range.to);
      return apiFetch<any>(`/reports/dashboard${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
  });

  const data = analyticsQuery.data?.data;
  const dash = dashboardQuery.data?.data;

  const exportQuerySuffix = `${range.from ? `&from=${encodeURIComponent(range.from)}` : ''}${
    range.to ? `&to=${encodeURIComponent(range.to)}` : ''
  }`;

  const exportRows = [
    {
      domain: 'commercial',
      label: 'Sales & CRM Portfolio',
      desc: 'Prospects, societes, scores, sources d acquisition et pipeline.',
    },
    {
      domain: 'training',
      label: 'Training Operations & Attendance',
      desc: 'Sessions planifiees, capacites, effectifs inscrits et calendrier.',
    },
    {
      domain: 'finance',
      label: 'Finance Ledger & Receivables',
      desc: 'Factures TTC, encaissements verifies, soldes restants et TVA.',
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Intelligence"
        description="Analytique consolidee temps reel sur les ventes, clients, formations, finances, campagnes marketing, equipe et agents IA."
        actions={
          <DateRangePicker from={range.from} to={range.to} onChange={setRange} />
        }
      />

      <div className="enterprise-tablist" role="tablist" aria-label="Domaines analytiques">
        {(
          [
            ['overview', 'Vue Consolidee'],
            ['sales', 'Sales & Customers'],
            ['training', 'Training'],
            ['finance', 'Finance'],
            ['marketing', 'Marketing'],
            ['operations', 'Employees & AI Ops'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={domain === id}
            onClick={() => setDomain(id)}
            className="enterprise-tab"
          >
            {label}
          </button>
        ))}
      </div>

      <DataStateView
        loading={analyticsQuery.isLoading}
        error={analyticsQuery.error as Error | null}
        onRetry={() => analyticsQuery.refetch()}
      >
        {data && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <KPIWidget
                label="CA Verifie Encaisse"
                value={formatMad(data.finance.verifiedRevenueMad)}
                subtext={`${data.finance.paidInvoicesCount} facture(s) soldee(s)`}
                tone="success"
              />
              <KPIWidget
                label="Encours Clients"
                value={formatMad(data.finance.outstandingBalanceMad)}
                subtext={`${data.finance.overdueInvoicesCount} facture(s) echue(s)`}
                tone={data.finance.overdueInvoicesCount > 0 ? 'warning' : 'neutral'}
              />
              <KPIWidget
                label="Taux de Presence"
                value={
                  data.training.attendanceRatePercent !== null
                    ? `${data.training.attendanceRatePercent}%`
                    : 'Non saisi'
                }
                subtext={`${data.training.registrationsCount} inscription(s)`}
              />
              <KPIWidget
                label="Satisfaction Stagiaires"
                value={
                  data.training.averageSatisfactionScore !== null
                    ? `${data.training.averageSatisfactionScore} / 5`
                    : 'Non evalue'
                }
                subtext={`${data.training.sessionsCount} session(s)`}
              />
            </div>

            {(domain === 'overview' || domain === 'sales' || domain === 'operations') && dash && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <ChartContainer
                  title="Acquisition leads par source"
                  subtitle="Volumes reels enregistres sur la periode selectionnee"
                >
                  {(dash.leadsBySource || []).length === 0 ? (
                    <p className="text-xs text-muted">Aucune donnee source disponible.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {(dash.leadsBySource || []).map((s: any) => {
                        const max = Math.max(
                          1,
                          ...(dash.leadsBySource || []).map((x: any) => x.count || 0),
                        );
                        return (
                          <div key={s.source} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="font-medium text-ink">{s.source}</span>
                              <span className="tabular-nums text-muted">{s.count}</span>
                            </div>
                            <div className="h-2 rounded-full bg-canvas overflow-hidden">
                              <div
                                style={{
                                  width: `${Math.max(6, Math.round((s.count / max) * 100))}%`,
                                }}
                                className="h-full rounded-full bg-brand"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </ChartContainer>

                <ChartContainer
                  title="Performance par departement"
                  subtitle="Volume d activite et charge operationnelle par unite"
                >
                  {(dash.performance?.departmentPerformance || []).length === 0 ? (
                    <p className="text-xs text-muted">
                      Aucune metrique departementale consolidee.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {(dash.performance?.departmentPerformance || []).map((d: any) => (
                        <div
                          key={d.department || d.name}
                          className="rounded-control border border-edge bg-canvas/50 px-3 py-2 flex items-center justify-between text-xs"
                        >
                          <span className="font-medium text-ink">
                            {d.department || d.name}
                          </span>
                          <span className="text-muted tabular-nums">
                            {d.primaryMetric
                              ? `${d.primaryMetric}${d.secondaryMetric ? ` | ${d.secondaryMetric}` : ''}`
                              : `${d.membersCount ?? d.employees ?? 0} collab. | ${d.completedTasks ?? 0} taches validees`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </ChartContainer>
              </div>
            )}

            {(domain === 'overview' || domain === 'finance' || domain === 'training') && (
              <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
                <div>
                  <h2 className="text-[15px] font-semibold text-ink">
                    Exports Officiels Multi-Formats (CSV, Excel, PDF)
                  </h2>
                  <p className="text-xs text-muted">
                    Telechargement authentifie direct depuis la base PostgreSQL de production
                    {range.from || range.to
                      ? ` (periode filtre: ${range.from || '...'} au ${range.to || '...'})`
                      : ''}.
                  </p>
                </div>
                <ResponsiveTable
                  caption="Exports officiels par domaine"
                  headers={['Domaine', 'Contenu de l extraction', 'Formats']}
                >
                  {exportRows
                    .filter((row) => domain === 'overview' || row.domain === domain)
                    .map((row) => (
                    <tr key={row.domain}>
                      <td data-label="Domaine" className="font-medium text-ink">
                        {row.label}
                      </td>
                      <td data-label="Contenu" className="text-xs text-muted">
                        {row.desc}
                      </td>
                      <td data-label="Formats">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedBlob(
                                `/reports/export?domain=${row.domain}&format=csv${exportQuerySuffix}`,
                                `innov-maroc-${row.domain}.csv`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-control bg-brand hover:bg-brand-hover px-2.5 py-1 min-h-0 text-xs font-medium text-white"
                          >
                            <Download className="h-3 w-3" aria-hidden="true" />
                            <span>CSV</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedBlob(
                                `/reports/export?domain=${row.domain}&format=xlsx${exportQuerySuffix}`,
                                `innov-maroc-${row.domain}.xls`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                          >
                            <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                            <span>Excel</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedBlob(
                                `/reports/export?domain=${row.domain}&format=pdf${exportQuerySuffix}`,
                                `innov-maroc-${row.domain}.pdf`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                          >
                            <FileText className="h-3 w-3" aria-hidden="true" />
                            <span>PDF</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </ResponsiveTable>
              </section>
            )}

            {(domain === 'overview' || domain === 'marketing') && (
              <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
                <h2 className="text-[15px] font-semibold text-ink">
                  Performance des Campagnes Marketing ({data.marketing.campaigns.length})
                </h2>
                {data.marketing.campaigns.length === 0 ? (
                  <p className="text-xs text-muted">
                    Aucune campagne marketing executee sur la periode.
                  </p>
                ) : (
                  <EnterpriseDataTable
                    caption="Performance des campagnes emailing"
                    rows={data.marketing.campaigns}
                    columns={[
                      {
                        key: 'name',
                        header: 'Campagne',
                        sortable: true,
                        render: (c: any) => (
                          <span className="font-medium text-ink">{c.name}</span>
                        ),
                      },
                      {
                        key: 'totalRecipients',
                        header: 'Destinataires',
                        sortable: true,
                        sortType: 'number',
                        render: (c: any) => (
                          <span className="tabular-nums">{c.totalRecipients}</span>
                        ),
                      },
                      {
                        key: 'deliveredCount',
                        header: 'Delivres / Ouverts',
                        render: (c: any) => (
                          <span className="text-muted tabular-nums">
                            {c.deliveredCount} / {c.openedCount}
                          </span>
                        ),
                      },
                      {
                        key: 'status',
                        header: 'Statut',
                        render: (c: any) => <StatusBadge tone="brand" label={c.status} />,
                      },
                    ]}
                  />
                )}
              </section>
            )}
          </div>
        )}
      </DataStateView>
    </div>
  );
}
