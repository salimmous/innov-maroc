'use client';

import React, { useEffect, useState } from 'react';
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

type MarketingTab = 'campaigns' | 'templates' | 'segments';

export default function MarketingGrowthPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTab = searchParams.get('tab') as MarketingTab | null;
  const [tab, setTab] = useState<MarketingTab>(
    paramTab && ['campaigns', 'templates', 'segments'].includes(paramTab)
      ? paramTab
      : 'campaigns',
  );

  useEffect(() => {
    if (
      paramTab &&
      ['campaigns', 'templates', 'segments'].includes(paramTab) &&
      paramTab !== tab
    ) {
      setTab(paramTab);
    }
  }, [paramTab, tab]);

  const switchTab = (next: MarketingTab) => {
    setTab(next);
    router.replace(`/marketing?tab=${next}`, { scroll: false });
  };

  const [createCampaignOpen, setCreateCampaignOpen] = useState(false);
  const [createSegmentOpen, setCreateSegmentOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmLaunchCampaign, setConfirmLaunchCampaign] = useState<{
    id: string;
    name: string;
    totalRecipients: number;
  } | null>(null);

  const [segmentForm, setSegmentForm] = useState({
    name: '',
    description: '',
    city: 'Casablanca',
  });

  const [campaignForm, setCampaignForm] = useState({
    name: '',
    subject: 'Calendrier des sessions inter-entreprises INNOV MAROC (Eligible CSF/OFPPT)',
    segmentId: '',
    triggerType: 'MANUAL',
  });

  const campaignsQuery = useQuery({
    queryKey: ['marketing-campaigns'],
    queryFn: () => apiFetch<any[]>('/marketing/campaigns'),
  });

  const templatesQuery = useQuery({
    queryKey: ['marketing-templates'],
    queryFn: () => apiFetch<any[]>('/marketing/templates'),
    enabled: tab === 'templates',
  });

  const segmentsQuery = useQuery({
    queryKey: ['marketing-segments'],
    queryFn: () => apiFetch<any[]>('/marketing/segments'),
  });

  const suppressionQuery = useQuery({
    queryKey: ['marketing-suppression'],
    queryFn: () => apiFetch<any[]>('/marketing/suppression-list'),
  });

  const createSegmentMutation = useMutation({
    mutationFn: () =>
      apiFetch('/marketing/segments', {
        method: 'POST',
        body: JSON.stringify({
          name: segmentForm.name,
          description: segmentForm.description,
          filterCriteria: segmentForm.city ? { city: segmentForm.city } : {},
        }),
      }),
    onSuccess: () => {
      setCreateSegmentOpen(false);
      setFeedback('Segment marketing opt-in cree.');
      queryClient.invalidateQueries({ queryKey: ['marketing-segments'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createCampaignMutation = useMutation({
    mutationFn: () =>
      apiFetch('/marketing/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          ...campaignForm,
          segmentId: campaignForm.segmentId || undefined,
        }),
      }),
    onSuccess: (res) => {
      setCreateCampaignOpen(false);
      setFeedback(
        `Campagne "${res.data.name}" creee (${res.data.totalRecipients} destinataires consentants eligibles).`,
      );
      queryClient.invalidateQueries({ queryKey: ['marketing-campaigns'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const launchMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/marketing/campaigns/${id}/launch`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Campagne mise en file d envoi SMTP.');
      queryClient.invalidateQueries({ queryKey: ['marketing-campaigns'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const campaigns = campaignsQuery.data?.data || [];
  const segments = segmentsQuery.data?.data || [];
  const suppressed = suppressionQuery.data?.data || [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Marketing & Campaigns"
        description="Campagnes email B2B, segments d audience opt-in et gouvernance CNDP Loi 09-08 separee du statut CRM."
        actions={
          <>
            <button
              type="button"
              onClick={() => setCreateSegmentOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Nouveau Segment
            </button>
            <button
              type="button"
              onClick={() => setCreateCampaignOpen(true)}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
            >
              + Nouvelle Campagne
            </button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiMetricCard
          label="Campagnes Creees"
          value={campaigns.length}
          subtext="Envois manuels & triggers"
          onAction={() => switchTab('campaigns')}
        />
        <KpiMetricCard
          label="Segments Opt-in"
          value={segments.length}
          subtext="Audiences consentantes"
          onAction={() => switchTab('segments')}
        />
        <KpiMetricCard
          label="Liste de Suppression"
          value={suppressed.length}
          subtext="Desinscrits & rebonds bloques"
          tone="ok"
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

      <div className="enterprise-tablist" role="tablist" aria-label="Sections Croissance">
        {(
          [
            ['campaigns', 'Marketing Campaigns'],
            ['templates', 'Email Marketing & Modeles'],
            ['segments', 'Customer Segments & Suppression'],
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

      {tab === 'campaigns' && (
        <DataStateView
          loading={campaignsQuery.isLoading}
          error={campaignsQuery.error as Error | null}
          empty={campaigns.length === 0}
          emptyTitle="Aucune campagne marketing"
          emptyDescription="Preparez une campagne ciblee par segment ou declencheur metier."
          emptyActionLabel="+ Preparer une Campagne"
          onEmptyAction={() => setCreateCampaignOpen(true)}
        >
          <EnterpriseDataTable
            caption="Campagnes Emailing"
            rows={campaigns}
            columns={[
              {
                key: 'name',
                header: 'Campagne',
                sortable: true,
                render: (cp: any) => (
                  <span className="text-xs font-semibold text-ink">{cp.name}</span>
                ),
              },
              {
                key: 'subject',
                header: 'Objet Email',
                sortable: true,
                render: (cp: any) => <span className="text-xs text-ink">{cp.subject}</span>,
              },
              {
                key: 'triggerType',
                header: 'Declencheur',
                render: (cp: any) => (
                  <span className="font-mono text-xs text-muted">{cp.triggerType}</span>
                ),
              },
              {
                key: 'totalRecipients',
                header: 'Destinataires Opt-in',
                sortable: true,
                sortType: 'number',
                render: (cp: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {cp.totalRecipients}
                  </span>
                ),
              },
              {
                key: 'unsubscribedCount',
                header: 'Desinscrits / Bounces',
                render: (cp: any) => (
                  <span className="font-mono text-xs text-muted">
                    {cp.unsubscribedCount} / {cp.bouncedCount}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                render: (cp: any) => <StatusTag tone="brand" label={cp.status} />,
              },
              {
                key: 'action',
                header: 'Action',
                hideable: false,
                render: (cp: any) =>
                  cp.status === 'DRAFT' ? (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmLaunchCampaign({
                          id: cp.id,
                          name: cp.name,
                          totalRecipients: Number(cp.totalRecipients || 0),
                        })
                      }
                      className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                    >
                      Envoyer SMTP
                    </button>
                  ) : (
                    <span className="text-xs text-muted">-</span>
                  ),
              },
            ]}
          />
        </DataStateView>
      )}

      {tab === 'templates' && (
        <DataStateView
          loading={templatesQuery.isLoading}
          error={templatesQuery.error as Error | null}
          empty={(templatesQuery.data?.data || []).length === 0}
          emptyTitle="Aucun modele email specifique"
          emptyDescription="Les campagnes utilisent le gabarit institutionnel INNOV MAROC avec lien de desinscription obligatoire."
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(templatesQuery.data?.data || []).map((tpl: any) => (
              <article
                key={tpl.id}
                className="rounded-panel border border-edge bg-surface p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-ink">{tpl.name}</h2>
                  <StatusTag tone="brand" label={tpl.category || 'MARKETING'} />
                </div>
                <p className="text-xs font-medium text-ink">Objet : {tpl.subject}</p>
                <p className="text-xs text-muted line-clamp-3">{tpl.bodyText}</p>
              </article>
            ))}
          </div>
        </DataStateView>
      )}

      {tab === 'segments' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-panel border border-edge bg-surface p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">
              Segments d Audience Consentante ({segments.length})
            </h2>
            {segments.length === 0 ? (
              <p className="text-xs text-muted">Aucun segment defini.</p>
            ) : (
              <ul className="divide-y divide-edge text-xs m-0 p-0 list-none">
                {segments.map((s: any) => (
                  <li key={s.id} className="py-2.5 flex justify-between items-center">
                    <span className="font-semibold text-ink">{s.name}</span>
                    <StatusTag tone="ok" label="Opt-in obligatoire" />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-panel border border-edge bg-surface p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">
              Liste de Suppression & Desinscriptions ({suppressed.length})
            </h2>
            {suppressed.length === 0 ? (
              <p className="text-xs text-muted">Aucune adresse email supprimee.</p>
            ) : (
              <ul className="divide-y divide-edge text-xs m-0 p-0 list-none">
                {suppressed.map((sp: any) => (
                  <li key={sp.id} className="py-2 flex justify-between font-mono">
                    <span className="text-ink">{sp.email}</span>
                    <span className="text-muted">{sp.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <ModalDialog
        open={createSegmentOpen}
        onClose={() => setCreateSegmentOpen(false)}
        title="Nouveau Segment d Audience Consentante"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createSegmentMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="seg-name" className="text-xs font-medium text-ink">
              Nom du segment <span aria-hidden="true">*</span>
            </label>
            <input
              id="seg-name"
              required
              value={segmentForm.name}
              onChange={(e) => setSegmentForm({ ...segmentForm, name: e.target.value })}
              placeholder="Ex: DRH & Responsables Formation Casablanca"
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="seg-city" className="text-xs font-medium text-ink">
              Filtre Ville (optionnel)
            </label>
            <input
              id="seg-city"
              value={segmentForm.city}
              onChange={(e) => setSegmentForm({ ...segmentForm, city: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Creer le Segment
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={createCampaignOpen}
        onClose={() => setCreateCampaignOpen(false)}
        title="Nouvelle Campagne Emailing"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createCampaignMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="cp-name" className="text-xs font-medium text-ink">
              Nom interne <span aria-hidden="true">*</span>
            </label>
            <input
              id="cp-name"
              required
              value={campaignForm.name}
              onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })}
              placeholder="Ex: Campagne Catalogue T4 Casablanca"
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cp-subj" className="text-xs font-medium text-ink">
              Objet de l email <span aria-hidden="true">*</span>
            </label>
            <input
              id="cp-subj"
              required
              value={campaignForm.subject}
              onChange={(e) => setCampaignForm({ ...campaignForm, subject: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cp-trig" className="text-xs font-medium text-ink">
              Declencheur
            </label>
            <select
              id="cp-trig"
              value={campaignForm.triggerType}
              onChange={(e) => setCampaignForm({ ...campaignForm, triggerType: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="MANUAL">Envoi manuel planifie</option>
              <option value="NEW_LEAD">Nouveau lead opt-in</option>
              <option value="TRAINING_INTEREST">Interet categorie formation</option>
              <option value="COMPLETED_TRAINING">Post-formation completee</option>
              <option value="UPCOMING_TRAINING">Session approche</option>
            </select>
          </div>
          <button
            type="submit"
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Enregistrer la Campagne
          </button>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmLaunchCampaign)}
        onClose={() => setConfirmLaunchCampaign(null)}
        title="Lancer l'envoi SMTP de la campagne ?"
        description={`La campagne "${confirmLaunchCampaign?.name || ''}" sera expediee via SMTP vers ${confirmLaunchCampaign?.totalRecipients ?? 0} destinataire(s) opt-in non supprimes.`}
        confirmLabel="Lancer l'envoi SMTP"
        busy={launchMutation.isPending}
        onConfirm={() => {
          if (!confirmLaunchCampaign) return;
          launchMutation.mutate(confirmLaunchCampaign.id);
          setConfirmLaunchCampaign(null);
        }}
      />
    </div>
  );
}
