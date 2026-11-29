'use client';

import React from 'react';
import {
  ResponsiveTable,
  StatusBadge,
  StatusTag,
  formatMad,
} from '@/components/ui';

export interface MonthlyBucket {
  monthKey: string;
  monthLabel: string;
  invoicedMad: number;
  collectedMad: number;
  expensesMad: number;
  netCashFlowMad: number;
}

export function ExecutiveKpiStrip({
  overview,
  onJumpToVerification,
  onJumpToOverdue,
}: {
  overview: any;
  onJumpToVerification: () => void;
  onJumpToOverdue: () => void;
}) {
  const mom = overview?.monthOverMonthPercent;
  const netCash = Number(overview?.cashFlow?.netCashFlowMad ?? 0);

  return (
    <section
      aria-label="Indicateurs financiers executifs"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5"
    >
      <div className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-2 hover:border-control transition-colors">
        <span className="text-[12.5px] font-medium text-muted">Revenu Mensuel Verifie</span>
        <p className="text-lg font-semibold text-ink tabular-nums tracking-tight">
          {formatMad(overview?.monthlyRevenueMad ?? 0)}
        </p>
        <span className="text-[11.5px] text-muted tabular-nums">
          {mom !== null && mom !== undefined
            ? `${mom >= 0 ? '+' : ''}${mom}% vs mois precedent`
            : `Mois prec.: ${formatMad(overview?.previousMonthRevenueMad ?? 0)}`}
        </span>
      </div>

      <div className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-2 hover:border-control transition-colors">
        <span className="text-[12.5px] font-medium text-muted">Total Encaissements</span>
        <p className="text-lg font-semibold text-ink tabular-nums tracking-tight">
          {formatMad(overview?.verifiedRevenueMad ?? 0)}
        </p>
        <span className="text-[11.5px] text-muted tabular-nums">
          {overview?.verifiedPaymentsCount ?? 0} reglement(s) certifie(s)
        </span>
      </div>

      <div className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-2 hover:border-control transition-colors">
        <span className="text-[12.5px] font-medium text-muted">Receivables (Encours)</span>
        <p className="text-lg font-semibold text-ink tabular-nums tracking-tight">
          {formatMad(overview?.outstandingBalanceMad ?? 0)}
        </p>
        <span className="text-[11.5px] text-muted tabular-nums">
          {overview?.openInvoicesCount ?? 0} facture(s) ouverte(s)
        </span>
      </div>

      <div className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-2 hover:border-control transition-colors">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[12.5px] font-medium text-muted">Factures Echues</span>
          {(overview?.overdueInvoicesCount ?? 0) > 0 && (
            <StatusBadge tone="danger" label={`${overview.overdueInvoicesCount}`} />
          )}
        </div>
        <p className="text-lg font-semibold text-ink tabular-nums tracking-tight">
          {formatMad(overview?.overdueAmountMad ?? 0)}
        </p>
        <button
          type="button"
          onClick={onJumpToOverdue}
          className="text-left text-[11.5px] font-medium text-brand hover:underline min-h-0 py-0.5"
        >
          Filtrer les factures echues
        </button>
      </div>

      <div className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-2 hover:border-control transition-colors">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[12.5px] font-medium text-muted">A Verifier</span>
          {(overview?.unverifiedPaymentsCount ?? 0) > 0 && (
            <StatusBadge tone="warning" label={`${overview.unverifiedPaymentsCount}`} />
          )}
        </div>
        <p className="text-lg font-semibold text-ink tabular-nums tracking-tight">
          {formatMad(overview?.unverifiedPaymentsAmountMad ?? 0)}
        </p>
        <button
          type="button"
          onClick={onJumpToVerification}
          className="text-left text-[11.5px] font-medium text-brand hover:underline min-h-0 py-0.5"
        >
          Ouvrir la file de verification
        </button>
      </div>

      <div className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-2 hover:border-control transition-colors">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[12.5px] font-medium text-muted">Tresorerie Nette</span>
          <StatusBadge
            tone={netCash >= 0 ? 'success' : 'danger'}
            label={netCash >= 0 ? 'Excedent' : 'Deficit'}
          />
        </div>
        <p className="text-lg font-semibold text-ink tabular-nums tracking-tight">
          {formatMad(netCash)}
        </p>
        <span className="text-[11.5px] text-muted tabular-nums">
          Charges: {formatMad(overview?.totalExpensesMad ?? 0)}
        </span>
      </div>
    </section>
  );
}

export function RevenueAndCashFlowCharts({ overview }: { overview: any }) {
  const series: MonthlyBucket[] = overview?.revenueEvolution || [];
  const categories: Array<{ category: string; invoicedMad: number; collectedMad: number }> =
    overview?.revenueByCategory || [];

  const maxVal = Math.max(
    1,
    ...series.flatMap((m) => [m.invoicedMad, m.collectedMad, m.expensesMad]),
  );
  const maxCatVal = Math.max(1, ...categories.map((c) => c.invoicedMad));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <section className="lg:col-span-7 rounded-panel border border-edge bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Evolution mensuelle : Facture TTC, Encaisse Verifie et Charges (6 derniers mois)
            </h2>
            <p className="text-xs text-muted">
              Comparaison reelle en Dirhams Marocains (MAD) entre facturation emise, encaissements certifies et depenses.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-ink">
              <span
                className="inline-block w-3 h-3 rounded-tag border border-edge"
                style={{ backgroundColor: 'var(--brand-bg)' }}
              />
              Encaisse Verifie
            </span>
            <span className="inline-flex items-center gap-1.5 text-ink">
              <span
                className="inline-block w-3 h-3 rounded-tag border border-control"
                style={{ backgroundColor: 'var(--border-control)' }}
              />
              Facture TTC
            </span>
            <span className="inline-flex items-center gap-1.5 text-ink">
              <span
                className="inline-block w-3 h-3 rounded-tag border border-edge"
                style={{ backgroundColor: 'var(--status-err-text)' }}
              />
              Charges TTC
            </span>
          </div>
        </div>

        {series.every(
          (s) => s.invoicedMad === 0 && s.collectedMad === 0 && s.expensesMad === 0,
        ) ? (
          <div className="rounded-control border border-edge bg-canvas p-5 text-xs text-muted">
            Aucune ecriture de facturation, d&apos;encaissement verifie ou de depense sur les 6 derniers mois. Emettez une facture ou verifiez un reglement pour alimenter la courbe.
          </div>
        ) : (
          <div className="pt-2">
            <svg
              viewBox="0 0 600 200"
              role="img"
              aria-label="Graphique en barres de l evolution mensuelle des revenus et charges sur 6 mois"
              className="w-full h-48 overflow-visible"
            >
              {[0, 0.5, 1].map((ratio) => {
                const y = 165 - ratio * 140;
                return (
                  <g key={ratio}>
                    <line
                      x1={48}
                      y1={y}
                      x2={590}
                      y2={y}
                      stroke="var(--border-subtle)"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={42}
                      y={y + 4}
                      textAnchor="end"
                      fill="var(--text-secondary)"
                      fontSize="10"
                      fontFamily="var(--font-mono)"
                    >
                      {Math.round((maxVal * ratio) / 1000)}k
                    </text>
                  </g>
                );
              })}

              {series.map((bucket, idx) => {
                const groupX = 68 + idx * 86;
                const invH = Math.max(2, (bucket.invoicedMad / maxVal) * 140);
                const colH = Math.max(2, (bucket.collectedMad / maxVal) * 140);
                const expH = Math.max(2, (bucket.expensesMad / maxVal) * 140);

                return (
                  <g key={bucket.monthKey}>
                    <rect
                      x={groupX}
                      y={165 - invH}
                      width={16}
                      height={bucket.invoicedMad > 0 ? invH : 0}
                      rx={2}
                      fill="var(--border-control)"
                    >
                      <title>{`${bucket.monthLabel} - Facture: ${formatMad(bucket.invoicedMad)}`}</title>
                    </rect>
                    <rect
                      x={groupX + 19}
                      y={165 - colH}
                      width={16}
                      height={bucket.collectedMad > 0 ? colH : 0}
                      rx={2}
                      fill="var(--brand-bg)"
                    >
                      <title>{`${bucket.monthLabel} - Encaisse Verifie: ${formatMad(bucket.collectedMad)}`}</title>
                    </rect>
                    <rect
                      x={groupX + 38}
                      y={165 - expH}
                      width={16}
                      height={bucket.expensesMad > 0 ? expH : 0}
                      rx={2}
                      fill="var(--status-err-text)"
                    >
                      <title>{`${bucket.monthLabel} - Charges: ${formatMad(bucket.expensesMad)}`}</title>
                    </rect>
                    <text
                      x={groupX + 27}
                      y={184}
                      textAnchor="middle"
                      fill="var(--text-secondary)"
                      fontSize="10"
                      fontFamily="var(--font-mono)"
                    >
                      {bucket.monthLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      <section className="lg:col-span-5 rounded-panel border border-edge bg-surface p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            Chiffre d&apos;affaires par categorie de formation (MAD)
          </h2>
          <p className="text-xs text-muted">
            Repartition du volume facture et encaisse selon la taxonomie reelle INNOV MAROC.
          </p>
        </div>

        {categories.length === 0 ? (
          <div className="rounded-control border border-edge bg-canvas p-5 text-xs text-muted">
            Aucune facture associee a un programme de formation pour le moment.
          </div>
        ) : (
          <ul className="space-y-2.5 pt-1">
            {categories.slice(0, 6).map((cat) => {
              const widthPct = Math.max(4, Math.round((cat.invoicedMad / maxCatVal) * 100));
              const paidPct =
                cat.invoicedMad > 0
                  ? Math.min(100, Math.round((cat.collectedMad / cat.invoicedMad) * 100))
                  : 0;
              return (
                <li key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-ink truncate">{cat.category}</span>
                    <span className="font-mono text-ink shrink-0">
                      {formatMad(cat.invoicedMad)} ({paidPct}% encaisse)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-tag bg-elevated overflow-hidden border border-edge">
                    <div
                      className="h-full"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: 'var(--brand-bg)',
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export function FinancialAnalyticsPanels({
  overview,
  taxes,
  onSelectCustomerFilter,
  onOpenNewTaxModal,
}: {
  overview: any;
  taxes: any[];
  onSelectCustomerFilter: (customerId: string) => void;
  onOpenNewTaxModal: () => void;
}) {
  const series: MonthlyBucket[] = overview?.revenueEvolution || [];
  const byCustomer: any[] = overview?.revenueByCustomer || [];
  const byProgramme: any[] = overview?.revenueByProgramme || [];
  const timeline: any[] = overview?.financialTimeline || [];

  return (
    <div className="space-y-5">
      <RevenueAndCashFlowCharts overview={overview} />

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-ink">
          Comparatif Mensuel de Tresorerie & Taux de Recouvrement (6 mois)
        </h2>
        <ResponsiveTable
          caption="Comparatif mensuel facturation, encaissements, charges et flux net"
          headers={[
            'Mois',
            'Facture TTC',
            'Encaisse Verifie (Inflows)',
            'Charges TTC (Outflows)',
            'Flux Net (Cash Flow)',
            'Recouvrement',
          ]}
        >
          {series.map((m) => {
            const rate =
              m.invoicedMad > 0
                ? `${Math.round((m.collectedMad / m.invoicedMad) * 100)}%`
                : '-';
            return (
              <tr key={m.monthKey}>
                <td data-label="Mois" className="px-3.5 py-2.5 font-mono text-xs font-semibold text-ink">
                  {m.monthLabel}
                </td>
                <td data-label="Facture TTC" className="px-3.5 py-2.5 font-mono text-xs text-ink">
                  {formatMad(m.invoicedMad)}
                </td>
                <td data-label="Encaisse Verifie" className="px-3.5 py-2.5 font-mono text-xs font-semibold text-ink">
                  {formatMad(m.collectedMad)}
                </td>
                <td data-label="Charges TTC" className="px-3.5 py-2.5 font-mono text-xs text-muted">
                  {formatMad(m.expensesMad)}
                </td>
                <td data-label="Flux Net" className="px-3.5 py-2.5 font-mono text-xs">
                  <StatusTag
                    tone={m.netCashFlowMad >= 0 ? 'ok' : 'err'}
                    label={formatMad(m.netCashFlowMad)}
                  />
                </td>
                <td data-label="Recouvrement" className="px-3.5 py-2.5 font-mono text-xs text-muted">
                  {rate}
                </td>
              </tr>
            );
          })}
        </ResponsiveTable>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-ink">
            Chiffre d&apos;Affaires & Encours par Compte Client
          </h2>
          {byCustomer.length === 0 ? (
            <div className="rounded-panel border border-edge bg-surface p-5 text-xs text-muted">
              Aucun chiffre d&apos;affaires client sur la periode.
            </div>
          ) : (
            <ResponsiveTable
              caption="Revenus et soldes par client"
              headers={['Client', 'Facture TTC', 'Encaisse Verifie', 'Reste Du', 'Historique']}
            >
              {byCustomer.map((c) => (
                <tr key={c.customerId}>
                  <td data-label="Client" className="px-3.5 py-2.5">
                    <div className="font-semibold text-ink text-xs">{c.displayName}</div>
                    <div className="font-mono text-[11px] text-muted">
                      {c.customerCode} ({c.invoicesCount} fact.)
                    </div>
                  </td>
                  <td data-label="Facture TTC" className="px-3.5 py-2.5 font-mono text-xs text-ink">
                    {formatMad(c.invoicedMad)}
                  </td>
                  <td data-label="Encaisse" className="px-3.5 py-2.5 font-mono text-xs text-ink">
                    {formatMad(c.collectedMad)}
                  </td>
                  <td data-label="Reste Du" className="px-3.5 py-2.5 font-mono text-xs font-semibold text-ink">
                    {formatMad(c.outstandingMad)}
                  </td>
                  <td data-label="Action" className="px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => onSelectCustomerFilter(c.customerId)}
                      className="rounded-control border border-control px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                    >
                      Paiements client
                    </button>
                  </td>
                </tr>
              ))}
            </ResponsiveTable>
          )}
        </section>

        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-ink">
            Chiffre d&apos;Affaires par Programme de Formation
          </h2>
          {byProgramme.length === 0 ? (
            <div className="rounded-panel border border-edge bg-surface p-5 text-xs text-muted">
              Associez un programme du catalogue lors de la creation d&apos;un devis ou d&apos;une facture pour mesurer la rentabilite par module.
            </div>
          ) : (
            <ResponsiveTable
              caption="Revenus par programme de formation"
              headers={['Ref.', 'Programme', 'Facture TTC', 'Encaisse']}
            >
              {byProgramme.map((p) => (
                <tr key={p.programmeId}>
                  <td data-label="Ref." className="px-3.5 py-2.5 font-mono text-xs font-semibold text-ink">
                    {p.reference}
                  </td>
                  <td data-label="Programme" className="px-3.5 py-2.5">
                    <div className="text-xs font-medium text-ink">{p.title}</div>
                    <div className="text-[11px] text-muted">{p.categoryName}</div>
                  </td>
                  <td data-label="Facture TTC" className="px-3.5 py-2.5 font-mono text-xs text-ink">
                    {formatMad(p.invoicedMad)}
                  </td>
                  <td data-label="Encaisse" className="px-3.5 py-2.5 font-mono text-xs text-ink">
                    {formatMad(p.collectedMad)}
                  </td>
                </tr>
              ))}
            </ResponsiveTable>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">
              Regles Fiscales & TVA Maroc Configurables
            </h2>
            <button
              type="button"
              onClick={onOpenNewTaxModal}
              className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink"
            >
              + Regime TVA
            </button>
          </div>
          <ResponsiveTable
            caption="Regimes TVA configurables"
            headers={['Code', 'Intitule', 'Taux', 'Mention Legale']}
          >
            {taxes.map((tx: any) => (
              <tr key={tx.id}>
                <td data-label="Code" className="px-3.5 py-2.5 font-mono text-xs font-semibold text-ink">
                  {tx.code}
                </td>
                <td data-label="Intitule" className="px-3.5 py-2.5 text-xs font-medium text-ink">
                  {tx.name} {tx.isDefault ? '(Par defaut)' : ''}
                </td>
                <td data-label="Taux" className="px-3.5 py-2.5 font-mono text-xs text-ink">
                  {Number(tx.ratePercent)}%
                </td>
                <td data-label="Mention" className="px-3.5 py-2.5 text-xs text-muted">
                  {tx.legalMention}
                </td>
              </tr>
            ))}
          </ResponsiveTable>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-ink">
            Journal Chronologique des Operations Financieres
          </h2>
          {timeline.length === 0 ? (
            <div className="rounded-panel border border-edge bg-surface p-5 text-xs text-muted">
              Aucune activite financiere enregistree.
            </div>
          ) : (
            <ul className="rounded-panel border border-edge bg-surface divide-y divide-edge max-h-80 overflow-y-auto">
              {timeline.map((ev: any) => (
                <li key={ev.id} className="p-3 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-muted">{ev.type}</span>
                    <span className="font-mono text-[11px] text-muted">
                      {new Date(ev.occurredAt).toLocaleString('fr-MA')}
                    </span>
                  </div>
                  <p className="text-ink font-medium">{ev.summary}</p>
                  {ev.actorUser && (
                    <p className="text-[11px] text-muted">
                      Operateur: {ev.actorUser.firstName} {ev.actorUser.lastName}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
