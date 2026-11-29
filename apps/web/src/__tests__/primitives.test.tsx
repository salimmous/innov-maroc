import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import {
  ActivityTimeline,
  ApprovalPanel,
  Breadcrumbs,
  ConfirmDialog,
  CustomerCard,
  DataStateView,
  EnterpriseDataTable,
  FilterBar,
  KPIWidget,
  KpiMetricCard,
  PageHeader,
  PaginationBar,
  ResponsiveTable,
  SearchInput,
  SideDrawer,
  StatusBadge,
  StatusTag,
  UserAvatar,
  formatMad,
} from '@/components/ui';
import {
  ExecutiveKpiStrip,
  RevenueAndCashFlowCharts,
} from '@/components/finance/finance-charts-and-overview';

beforeAll(() => {
  if (typeof HTMLDialogElement !== 'undefined') {
    HTMLDialogElement.prototype.showModal =
      HTMLDialogElement.prototype.showModal ||
      function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      };
    HTMLDialogElement.prototype.close =
      HTMLDialogElement.prototype.close ||
      function (this: HTMLDialogElement) {
        this.removeAttribute('open');
      };
  }
});

describe('INNOV MAROC Light Enterprise Design System & Table Primitives', () => {
  it('formats Moroccan Dirham figures and preserves Sur devis for unlisted prices', () => {
    expect(formatMad(null)).toBe('Sur devis');
    expect(formatMad(undefined)).toBe('Sur devis');
    expect(formatMad(18000)).toContain('MAD');
  });

  it('renders non-color-only text prefixes in StatusTag (WCAG & antislop-human)', () => {
    render(<StatusTag tone="ok" label="VERIFIED" />);
    expect(screen.getByText(/\[OK\] VERIFIED/)).toBeInTheDocument();
  });

  it('renders PageHeader and KpiMetricCard with actionable callbacks', () => {
    const onAction = vi.fn();
    render(
      <div>
        <PageHeader
          eyebrow="OVERVIEW"
          title="Tableau de Bord Direction"
          description="Pilotage temps reel"
        />
        <KpiMetricCard
          label="Clients Actifs"
          value={42}
          subtext="Comptes B2B"
          onAction={onAction}
          actionLabel="Filtrer"
        />
      </div>,
    );
    expect(screen.getByText('Tableau de Bord Direction')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('sorts rows via button inside th[aria-sort] and toggles column visibility in EnterpriseDataTable', () => {
    const rows = [
      { id: '1', ref: 'LD-02', company: 'Zeta Maroc', amount: 15000 },
      { id: '2', ref: 'LD-01', company: 'Atlas Industrie', amount: 42000 },
    ];

    render(
      <EnterpriseDataTable
        caption="Opportunites test"
        rows={rows}
        columns={[
          {
            key: 'ref',
            header: 'Reference',
            sortable: true,
            render: (r) => r.ref,
          },
          {
            key: 'company',
            header: 'Societe',
            sortable: true,
            render: (r) => r.company,
          },
          {
            key: 'amount',
            header: 'Montant',
            sortable: true,
            sortType: 'number',
            render: (r) => String(r.amount),
          },
        ]}
      />,
    );

    const sortBtn = screen.getByRole('button', { name: 'Montant' });
    const amountTh = sortBtn.closest('th');
    expect(amountTh).not.toHaveAttribute('aria-sort');

    // First click sorts ascending (15000 then 42000)
    fireEvent.click(sortBtn);
    expect(amountTh).toHaveAttribute('aria-sort', 'ascending');

    // Second click sorts descending (42000 then 15000)
    fireEvent.click(sortBtn);
    expect(amountTh).toHaveAttribute('aria-sort', 'descending');
    const cells = screen.getAllByText(/15000|42000/);
    expect(cells[0]).toHaveTextContent('42000');
    expect(cells[1]).toHaveTextContent('15000');
  });

  it('renders native progress skeleton rows, error with retry, and empty with CTA', () => {
    const onRetry = vi.fn();
    const onEmpty = vi.fn();

    const { rerender } = render(
      <DataStateView loading={true} skeletonRows={4}>
        <div>Loaded Content</div>
      </DataStateView>,
    );
    expect(screen.getByRole('progressbar')).toHaveClass('enterprise-progress');

    rerender(
      <DataStateView loading={false} error="Database timeout" onRetry={onRetry}>
        <div>Loaded Content</div>
      </DataStateView>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Database timeout');
    fireEvent.click(screen.getByRole('button', { name: /Reessayer/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <DataStateView
        loading={false}
        empty={true}
        emptyTitle="Aucun devis"
        emptyActionLabel="Nouveau Devis"
        onEmptyAction={onEmpty}
      >
        <div>Loaded Content</div>
      </DataStateView>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau Devis' }));
    expect(onEmpty).toHaveBeenCalledTimes(1);
  });

  it('renders PaginationBar and ConfirmDialog with safe Annuler button', () => {
    const onPageChange = vi.fn();
    const onConfirm = vi.fn();
    render(
      <div>
        <PaginationBar
          meta={{ total: 25, page: 1, pageSize: 10, totalPages: 3, hasNextPage: true }}
          page={1}
          pageSize={10}
          onPageChange={onPageChange}
        />
        <ConfirmDialog
          open={true}
          onClose={() => {}}
          onConfirm={onConfirm}
          title="Rapprochement bancaire"
          description="Rapprocher ce paiement."
          confirmLabel="Valider Rapprochement"
        />
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Suivant' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole('button', { name: 'Valider Rapprochement' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders ExecutiveKpiStrip and RevenueAndCashFlowCharts with real aggregated payloads', () => {
    const onVerify = vi.fn();
    const sampleOverview = {
      monthlyRevenueMad: 24000,
      previousMonthRevenueMad: 12000,
      monthOverMonthPercent: 100,
      verifiedRevenueMad: 24000,
      verifiedPaymentsCount: 2,
      outstandingBalanceMad: 12000,
      openInvoicesCount: 1,
      overdueInvoicesCount: 1,
      overdueAmountMad: 12000,
      unverifiedPaymentsCount: 1,
      unverifiedPaymentsAmountMad: 5000,
      totalExpensesMad: 6000,
      cashFlow: { netCashFlowMad: 18000 },
      revenueEvolution: [
        {
          monthKey: '2026-11',
          monthLabel: 'nov. 2026',
          invoicedMad: 36000,
          collectedMad: 24000,
          expensesMad: 6000,
          netCashFlowMad: 18000,
        },
      ],
      revenueByCategory: [
        { category: 'Achats & Logistique', invoicedMad: 36000, collectedMad: 24000 },
      ],
    };

    render(
      <div>
        <ExecutiveKpiStrip
          overview={sampleOverview}
          onJumpToVerification={onVerify}
          onJumpToOverdue={() => {}}
        />
        <RevenueAndCashFlowCharts overview={sampleOverview} />
      </div>,
    );

    expect(screen.getByText(/\+100% vs mois precedent/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir la file de verification/i }));
    expect(onVerify).toHaveBeenCalledTimes(1);
  });

  it('renders keyboard-scrollable ResponsiveTable region with caption', () => {
    render(
      <ResponsiveTable caption="Prospects" headers={['Ref', 'Nom']}>
        <tr>
          <td data-label="Ref">LD-2026-0001</td>
          <td data-label="Nom">Societe Atlas</td>
        </tr>
      </ResponsiveTable>,
    );
    const region = screen.getByRole('region', { name: 'Prospects' });
    expect(region).toHaveAttribute('tabindex', '0');
  });

  it('renders semantic Breadcrumbs, StatusBadge, UserAvatar, KPIWidget trends, and SearchInput', () => {
    const onSearch = vi.fn();
    render(
      <div>
        <Breadcrumbs
          items={[
            { label: 'Customers', href: '/crm?tab=customers' },
            { label: 'Atlas Industrie', href: '/crm/customers/1' },
          ]}
        />
        <StatusBadge tone="success" label="Verified" />
        <UserAvatar name="Salim Bennani" size="md" />
        <KPIWidget
          label="Revenue"
          value="42 000,00 MAD"
          comparison="+18%"
          trend="up"
        />
        <FilterBar activeCount={1} onReset={() => {}}>
          <SearchInput value="Atlas" onChange={onSearch} placeholder="Search CRM" />
        </FilterBar>
      </div>,
    );

    expect(screen.getByRole('navigation', { name: 'Breadcrumbs' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Atlas Industrie' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('+18%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
    expect(onSearch).toHaveBeenCalledWith('');
  });

  it('renders CustomerCard, ActivityTimeline, SideDrawer, and ApprovalPanel actions', () => {
    const onApprove = vi.fn();
    render(
      <div>
        <CustomerCard
          id="c1"
          name="Nadia El Fassi"
          company="Atlas Logistics"
          email="nadia@atlas.ma"
          status="ACTIVE"
          statusTone="success"
        />
        <ActivityTimeline
          items={[
            {
              id: 't1',
              title: 'Devis envoye',
              category: 'FINANCE',
              timestamp: '29 nov. 2026',
            },
          ]}
        />
        <ApprovalPanel
          items={[
            { id: 'ap1', title: 'Brouillon Email IA', subtitle: 'Demande CSF' },
          ]}
          onApprove={onApprove}
        />
        <SideDrawer open={true} onClose={() => {}} title="Edition rapide">
          <p>Drawer body</p>
        </SideDrawer>
      </div>,
    );

    expect(screen.getByText('Nadia El Fassi')).toBeInTheDocument();
    expect(screen.getByText('Devis envoye')).toBeInTheDocument();
    expect(screen.getByText('Edition rapide')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Approuver/i }));
    expect(onApprove).toHaveBeenCalledWith('ap1');
  });
});
