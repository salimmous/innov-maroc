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
  PaginationBar,
  ResponsiveTable,
  StatusTag,
  formatMad,
} from '@/components/ui/primitives';

type TrainingTab =
  | 'catalogue'
  | 'categories'
  | 'sessions'
  | 'participants'
  | 'trainers'
  | 'attendance'
  | 'certificates'
  | 'profitability';

const VALID_TABS: TrainingTab[] = [
  'catalogue',
  'categories',
  'sessions',
  'participants',
  'trainers',
  'attendance',
  'certificates',
  'profitability',
];

export default function TrainingOperationsPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTab = searchParams.get('tab') as TrainingTab | null;
  const [tab, setTab] = useState<TrainingTab>(
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'catalogue',
  );

  useEffect(() => {
    if (paramTab && VALID_TABS.includes(paramTab) && paramTab !== tab) {
      setTab(paramTab);
    }
  }, [paramTab, tab]);

  const switchTab = (next: TrainingTab) => {
    setTab(next);
    router.replace(`/training?tab=${next}`, { scroll: false });
  };

  const [search, setSearch] = useState('');
  const [selectedPoleId, setSelectedPoleId] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [partSearch, setPartSearch] = useState('');
  const [sessionsView, setSessionsView] = useState<'table' | 'calendar'>('table');

  const [createSessionOpen, setCreateSessionOpen] = useState(false);
  const [registerModalSession, setRegisterModalSession] = useState<any | null>(null);
  const [createTrainerOpen, setCreateTrainerOpen] = useState(false);
  const [attendanceModalOpen, setAttendanceModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [sessionForm, setSessionForm] = useState({
    programmeId: '',
    deliveryMode: 'IN_PERSON',
    startDate: '2026-12-10',
    endDate: '2026-12-12',
    capacity: 15,
    locationId: '',
    trainerId: '',
  });

  const [regForm, setRegForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    jobTitle: '',
  });

  const [trainerForm, setTrainerForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    roleType: 'TRAINER',
    dailyRateMad: '',
  });

  const [attForm, setAttForm] = useState({
    registrationId: '',
    attendanceDate: new Date().toISOString().slice(0, 10),
    morningState: 'PRESENT',
    afternoonState: 'PRESENT',
    hoursAttended: 7,
  });

  const taxonomyQuery = useQuery({
    queryKey: ['training-taxonomy'],
    queryFn: () => apiFetch<any[]>('/training/taxonomy'),
  });

  const programmesQuery = useQuery({
    queryKey: ['training-programmes', search, selectedPoleId, selectedCategoryId, page, pageSize],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search) qs.set('search', search);
      if (selectedPoleId) qs.set('poleId', selectedPoleId);
      if (selectedCategoryId) qs.set('categoryId', selectedCategoryId);
      return apiFetch<any[]>(`/training/programmes?${qs.toString()}`);
    },
  });

  const sessionsQuery = useQuery({
    queryKey: ['training-sessions'],
    queryFn: () => apiFetch<any[]>('/training/sessions'),
  });

  const registrationsQuery = useQuery({
    queryKey: ['training-registrations', partSearch],
    queryFn: () =>
      apiFetch<any[]>(
        `/training/registrations${partSearch ? `?search=${encodeURIComponent(partSearch)}` : ''}`,
      ),
    enabled: tab === 'participants' || tab === 'attendance' || attendanceModalOpen,
  });

  const trainersQuery = useQuery({
    queryKey: ['training-trainers'],
    queryFn: () => apiFetch<any[]>('/training/trainers'),
  });

  const locationsQuery = useQuery({
    queryKey: ['training-locations'],
    queryFn: () => apiFetch<any[]>('/training/locations'),
    enabled: tab === 'trainers' || createSessionOpen,
  });

  const attendanceQuery = useQuery({
    queryKey: ['training-attendance-list'],
    queryFn: () => apiFetch<any[]>('/training/attendance'),
    enabled: tab === 'attendance',
  });

  const certificatesQuery = useQuery({
    queryKey: ['training-certificates-list'],
    queryFn: () => apiFetch<any[]>('/training/certificates'),
    enabled: tab === 'certificates',
  });

  const profitabilityQuery = useQuery({
    queryKey: ['training-profitability'],
    queryFn: () => apiFetch<any>('/training/profitability'),
    enabled: tab === 'profitability',
  });

  const createSessionMutation = useMutation({
    mutationFn: () =>
      apiFetch('/training/sessions', {
        method: 'POST',
        body: JSON.stringify({
          ...sessionForm,
          capacity: Number(sessionForm.capacity),
          locationId: sessionForm.locationId || undefined,
          trainerId: sessionForm.trainerId || undefined,
        }),
      }),
    onSuccess: (res) => {
      setCreateSessionOpen(false);
      setFeedback(`Session ${res.data.reference} planifiee avec verification de disponibilite formateur.`);
      queryClient.invalidateQueries({ queryKey: ['training-sessions'] });
      switchTab('sessions');
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const registerMutation = useMutation({
    mutationFn: () =>
      apiFetch('/training/registrations', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: registerModalSession?.id,
          ...regForm,
        }),
      }),
    onSuccess: (res) => {
      setRegisterModalSession(null);
      setRegForm({ firstName: '', lastName: '', email: '', phone: '', jobTitle: '' });
      setFeedback(`Inscription ${res.data.reference} validee (statut: ${res.data.status}).`);
      queryClient.invalidateQueries({ queryKey: ['training-sessions'] });
      queryClient.invalidateQueries({ queryKey: ['training-registrations'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const recordAttendanceMutation = useMutation({
    mutationFn: () =>
      apiFetch('/training/attendance', {
        method: 'POST',
        body: JSON.stringify({
          ...attForm,
          hoursAttended: Number(attForm.hoursAttended),
        }),
      }),
    onSuccess: () => {
      setAttendanceModalOpen(false);
      setFeedback('Feuille d emargement enregistree.');
      queryClient.invalidateQueries({ queryKey: ['training-attendance-list'] });
      queryClient.invalidateQueries({ queryKey: ['training-registrations'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const issueCertMutation = useMutation({
    mutationFn: (registrationId: string) =>
      apiFetch(`/training/registrations/${registrationId}/certificate`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setFeedback(
        `Certificat ${res.data.certificateNumber} delivre (code verification: ${res.data.verificationCode}).`,
      );
      queryClient.invalidateQueries({ queryKey: ['training-registrations'] });
      queryClient.invalidateQueries({ queryKey: ['training-certificates-list'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createTrainerMutation = useMutation({
    mutationFn: () =>
      apiFetch('/training/trainers', {
        method: 'POST',
        body: JSON.stringify({
          ...trainerForm,
          dailyRateMad: trainerForm.dailyRateMad ? Number(trainerForm.dailyRateMad) : undefined,
        }),
      }),
    onSuccess: () => {
      setCreateTrainerOpen(false);
      setFeedback('Formateur / Consultant enregistre.');
      queryClient.invalidateQueries({ queryKey: ['training-trainers'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const poles = taxonomyQuery.data?.data || [];
  const allCategories = poles.flatMap((p: any) =>
    p.categories.map((c: any) => ({ ...c, poleName: p.name, cabinet: p.cabinet })),
  );
  const filteredCategories = selectedPoleId
    ? poles.find((p: any) => p.id === selectedPoleId)?.categories || []
    : allCategories;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Training Management"
        description="Catalogue officiel innov-maroc.com (3 poles, 46 categories, 1 150 programmes), sessions Inter/Intra, intervenants, emargement et certificats."
        actions={
          <>
            <button
              type="button"
              onClick={() => setCreateTrainerOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Formateur
            </button>
            <button
              type="button"
              onClick={() => setAttendanceModalOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Emargement
            </button>
            <button
              type="button"
              onClick={() => setCreateSessionOpen(true)}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
            >
              + Planifier Session
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiMetricCard
          label="Catalogue Officiel"
          value={programmesQuery.data?.meta?.total ?? '...'}
          subtext="Modules configurables"
          onAction={() => switchTab('catalogue')}
        />
        <KpiMetricCard
          label="Taxonomie Metier"
          value={`${allCategories.length} categories`}
          subtext="Reparties sur 3 poles"
          onAction={() => switchTab('categories')}
        />
        <KpiMetricCard
          label="Sessions Planifiees"
          value={(sessionsQuery.data?.data || []).length}
          subtext="Inter, Intra & Distanciel"
          onAction={() => switchTab('sessions')}
        />
        <KpiMetricCard
          label="Intervenants"
          value={(trainersQuery.data?.data || []).length}
          subtext="Formateurs & Consultants"
          onAction={() => switchTab('trainers')}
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

      <div className="enterprise-tablist" role="tablist" aria-label="Sections Formation">
        {(
          [
            ['catalogue', 'Catalogue Programmes'],
            ['categories', 'Categories (46)'],
            ['sessions', 'Sessions'],
            ['participants', 'Participants & Inscriptions'],
            ['trainers', 'Formateurs & Salles'],
            ['attendance', 'Emargement (Presence)'],
            ['certificates', 'Certificats Delivres'],
            ['profitability', 'Rentabilite & Satisfaction'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => switchTab(key)}
            className="enterprise-tab"
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. CATALOGUE */}
      {tab === 'catalogue' && (
        <div className="space-y-3">
          <search className="rounded-panel border border-edge bg-surface p-3">
            <form
              onSubmit={(e) => e.preventDefault()}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2"
            >
              <input
                type="search"
                aria-label="Rechercher un programme"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Rechercher code (ACL02, FC02...), intitule ou objectif..."
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
              />
              <select
                aria-label="Filtrer par pole"
                value={selectedPoleId}
                onChange={(e) => {
                  setSelectedPoleId(e.target.value);
                  setSelectedCategoryId('');
                  setPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
              >
                <option value="">Les 3 Poles INNOV MAROC</option>
                {poles.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.cabinet})
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrer par categorie"
                value={selectedCategoryId}
                onChange={(e) => {
                  setSelectedCategoryId(e.target.value);
                  setPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
              >
                <option value="">Toutes categories ({filteredCategories.length})</option>
                {filteredCategories.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c._count?.programmes ?? 0})
                  </option>
                ))}
              </select>
            </form>
          </search>

          <DataStateView
            loading={programmesQuery.isLoading}
            error={programmesQuery.error as Error | null}
            empty={(programmesQuery.data?.data || []).length === 0}
          >
            <EnterpriseDataTable
              caption="Catalogue des programmes INNOV MAROC"
              rows={programmesQuery.data?.data || []}
              columns={[
                {
                  key: 'reference',
                  header: 'Ref.',
                  sortable: true,
                  render: (p: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {p.reference}
                    </span>
                  ),
                },
                {
                  key: 'title',
                  header: 'Intitule du Programme',
                  sortable: true,
                  render: (p: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">{p.title}</div>
                      {p.subcategoryLabel && (
                        <div className="text-muted">{p.subcategoryLabel}</div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'category',
                  header: 'Pole / Categorie',
                  sortable: true,
                  getSortValue: (p: any) => p.category?.name || '',
                  render: (p: any) => (
                    <span className="text-xs text-ink">
                      {p.category?.pole?.name} / {p.category?.name}
                    </span>
                  ),
                },
                {
                  key: 'durationDays',
                  header: 'Duree',
                  sortable: true,
                  sortType: 'number',
                  render: (p: any) => (
                    <span className="font-mono text-xs text-ink">
                      {p.durationDays}j ({p.durationHours || p.durationDays * 7}h)
                    </span>
                  ),
                },
                {
                  key: 'priceInterMad',
                  header: 'Tarif Inter',
                  sortable: true,
                  sortType: 'number',
                  getSortValue: (p: any) => Number(p.priceInterMad || 0),
                  render: (p: any) => (
                    <span className="font-mono text-xs text-muted">
                      {formatMad(p.priceInterMad)}
                    </span>
                  ),
                },
                {
                  key: 'action',
                  header: 'Planification',
                  hideable: false,
                  render: (p: any) => (
                    <button
                      type="button"
                      onClick={() => {
                        setSessionForm({ ...sessionForm, programmeId: p.id });
                        setCreateSessionOpen(true);
                      }}
                      className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                    >
                      Ouvrir Session
                    </button>
                  ),
                },
              ]}
            />
            <PaginationBar
              meta={programmesQuery.data?.meta}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(s) => {
                setPageSize(s);
                setPage(1);
              }}
            />
          </DataStateView>
        </div>
      )}

      {/* 2. CATEGORIES */}
      {tab === 'categories' && (
        <EnterpriseDataTable
          caption="46 Categories officielles INNOV MAROC"
          rows={allCategories}
          columns={[
            {
              key: 'poleName',
              header: 'Pole Metier',
              sortable: true,
              render: (c: any) => (
                <div className="text-xs">
                  <div className="font-semibold text-ink">{c.poleName}</div>
                  <div className="text-muted">{c.cabinet}</div>
                </div>
              ),
            },
            {
              key: 'name',
              header: 'Categorie de Formation',
              sortable: true,
              render: (c: any) => (
                <span className="text-xs font-semibold text-ink">{c.name}</span>
              ),
            },
            {
              key: 'subcategories',
              header: 'Sous-domaines',
              render: (c: any) => (
                <span className="font-mono text-xs text-muted">
                  {c.subcategories?.length ?? 0} sous-categorie(s)
                </span>
              ),
            },
            {
              key: 'programmesCount',
              header: 'Modules Actifs',
              sortable: true,
              sortType: 'number',
              getSortValue: (c: any) => c._count?.programmes ?? 0,
              render: (c: any) => (
                <StatusTag tone="brand" label={`${c._count?.programmes ?? 0} modules`} />
              ),
            },
            {
              key: 'explore',
              header: 'Action',
              hideable: false,
              render: (c: any) => (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId(c.id);
                    setPage(1);
                    switchTab('catalogue');
                  }}
                  className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                >
                  Voir les modules
                </button>
              ),
            },
          ]}
        />
      )}

      {/* 3. SESSIONS */}
      {tab === 'sessions' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted">
              Vue planning des sessions Inter, Intra et Distanciel
            </p>
            <div className="inline-flex rounded-control border border-edge bg-surface p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSessionsView('table')}
                className={`rounded px-2.5 py-1 min-h-0 font-medium transition-colors ${
                  sessionsView === 'table'
                    ? 'bg-brand-subtle text-brand-subtle-ink'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Tableau
              </button>
              <button
                type="button"
                onClick={() => setSessionsView('calendar')}
                className={`rounded px-2.5 py-1 min-h-0 font-medium transition-colors ${
                  sessionsView === 'calendar'
                    ? 'bg-brand-subtle text-brand-subtle-ink'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Calendrier
              </button>
            </div>
          </div>

          <DataStateView
            loading={sessionsQuery.isLoading}
            error={sessionsQuery.error as Error | null}
            empty={(sessionsQuery.data?.data || []).length === 0}
            emptyTitle="Aucune session planifiee"
            emptyDescription="Planifiez une session Inter-entreprises a Casablanca, Intra-entreprise chez le client ou Distanciel."
            emptyActionLabel="+ Planifier une Session"
            onEmptyAction={() => setCreateSessionOpen(true)}
          >
            {sessionsView === 'calendar' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {(sessionsQuery.data?.data || [])
                  .slice()
                  .sort(
                    (a: any, b: any) =>
                      new Date(a.startDate).getTime() - new Date(b.startDate).getTime(),
                  )
                  .map((s: any) => {
                    const filled = s._count?.registrations ?? 0;
                    const pct = Math.min(
                      100,
                      Math.round((filled / Math.max(1, s.capacity || 1)) * 100),
                    );
                    return (
                      <article
                        key={s.id}
                        className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-3 hover:border-control transition-colors"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-brand">
                              {new Date(s.startDate).toLocaleDateString('fr-MA', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}{' '}
                              -{' '}
                              {new Date(s.endDate).toLocaleDateString('fr-MA', {
                                day: '2-digit',
                                month: 'short',
                              })}
                            </span>
                            <StatusTag tone="brand" label={s.status || 'SCHEDULED'} />
                          </div>
                          <h3 className="text-[14px] font-semibold text-ink leading-snug">
                            {s.programme?.title || s.reference}
                          </h3>
                          <p className="text-xs text-muted">
                            {s.deliveryMode} | {s.location?.name || 'Site client'} |{' '}
                            {s.trainer
                              ? `${s.trainer.firstName} ${s.trainer.lastName}`
                              : 'Formateur a confirmer'}
                          </p>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-edge/70">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-muted">Remplissage</span>
                            <span className="font-semibold text-ink tabular-nums">
                              {filled} / {s.capacity} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-canvas overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full rounded-full bg-brand"
                            />
                          </div>
                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => setRegisterModalSession(s)}
                              className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                            >
                              + Inscrire Participant
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
              </div>
            ) : (
              <EnterpriseDataTable
                caption="Sessions de formation"
                rows={sessionsQuery.data?.data || []}
            columns={[
              {
                key: 'reference',
                header: 'Reference',
                sortable: true,
                render: (s: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {s.reference}
                  </span>
                ),
              },
              {
                key: 'programme',
                header: 'Programme',
                sortable: true,
                getSortValue: (s: any) => s.programme?.title || '',
                render: (s: any) => (
                  <div className="text-xs">
                    <span className="font-mono font-semibold text-brand">
                      {s.programme?.reference}
                    </span>{' '}
                    - <span className="font-medium text-ink">{s.programme?.title}</span>
                  </div>
                ),
              },
              {
                key: 'dates',
                header: 'Calendrier',
                sortable: true,
                getSortValue: (s: any) => s.startDate,
                render: (s: any) => (
                  <span className="font-mono text-xs text-muted">
                    {new Date(s.startDate).toLocaleDateString('fr-MA')} au{' '}
                    {new Date(s.endDate).toLocaleDateString('fr-MA')}
                  </span>
                ),
              },
              {
                key: 'trainer',
                header: 'Formateur & Lieu',
                render: (s: any) => (
                  <div className="text-xs">
                    <div className="font-medium text-ink">
                      {s.trainer
                        ? `${s.trainer.firstName} ${s.trainer.lastName}`
                        : 'A confirmer'}
                    </div>
                    <div className="text-muted">
                      {s.deliveryMode} | {s.location?.name || 'Site client'}
                    </div>
                  </div>
                ),
              },
              {
                key: 'capacity',
                header: 'Inscrits / Cap.',
                sortable: true,
                sortType: 'number',
                getSortValue: (s: any) => s._count?.registrations ?? 0,
                render: (s: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {s._count?.registrations ?? 0} / {s.capacity}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                render: (s: any) => <StatusTag tone="ok" label={s.status} />,
              },
              {
                key: 'actions',
                header: 'Actions',
                hideable: false,
                render: (s: any) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRegisterModalSession(s)}
                      className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                    >
                      Inscrire
                    </button>
                    <button
                      type="button"
                      onClick={() => switchTab('participants')}
                      className="rounded-control border border-control bg-surface px-2 py-1 text-xs font-medium text-ink hover:bg-elevated"
                    >
                      Participants
                    </button>
                  </div>
                ),
              },
                ]}
              />
            )}
          </DataStateView>
        </div>
      )}

      {/* 4. PARTICIPANTS */}
      {tab === 'participants' && (
        <div className="space-y-3">
          <div className="rounded-panel border border-edge bg-surface p-3">
            <input
              type="search"
              aria-label="Rechercher un participant"
              value={partSearch}
              onChange={(e) => setPartSearch(e.target.value)}
              placeholder="Rechercher par REG-, nom, prenom ou email..."
              className="w-full sm:w-80 rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
            />
          </div>
          <DataStateView
            loading={registrationsQuery.isLoading}
            error={registrationsQuery.error as Error | null}
            empty={(registrationsQuery.data?.data || []).length === 0}
            emptyTitle="Aucun participant inscrit"
            emptyDescription="Inscrivez des participants depuis l onglet Sessions."
            emptyActionLabel="Aller aux Sessions"
            onEmptyAction={() => switchTab('sessions')}
          >
            <EnterpriseDataTable
              caption="Registre des participants et inscriptions"
              rows={registrationsQuery.data?.data || []}
              columns={[
                {
                  key: 'reference',
                  header: 'Ref. Inscription',
                  sortable: true,
                  render: (r: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {r.reference}
                    </span>
                  ),
                },
                {
                  key: 'participant',
                  header: 'Participant',
                  sortable: true,
                  getSortValue: (r: any) => r.participant?.lastName || '',
                  render: (r: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">
                        {r.participant?.firstName} {r.participant?.lastName}
                      </div>
                      <div className="text-muted">{r.participant?.email}</div>
                    </div>
                  ),
                },
                {
                  key: 'session',
                  header: 'Session & Formation',
                  render: (r: any) => (
                    <div className="text-xs">
                      <div className="font-mono text-ink">{r.session?.reference}</div>
                      <div className="text-muted">{r.session?.programme?.title}</div>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Statut',
                  sortable: true,
                  render: (r: any) => (
                    <StatusTag
                      tone={r.status === 'WAITLISTED' ? 'warn' : 'ok'}
                      label={r.status}
                    />
                  ),
                },
                {
                  key: 'actions',
                  header: 'Emargement & Certificat',
                  hideable: false,
                  render: (r: any) => (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAttForm({ ...attForm, registrationId: r.id });
                          setAttendanceModalOpen(true);
                        }}
                        className="rounded-control border border-control bg-surface px-2 py-1 text-xs font-medium text-ink hover:bg-elevated"
                      >
                        Emarger
                      </button>
                      {r.certificate ? (
                        <StatusTag tone="ok" label={r.certificate.certificateNumber} />
                      ) : (
                        <button
                          type="button"
                          onClick={() => issueCertMutation.mutate(r.id)}
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                        >
                          Delivrer Certificat
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {/* 5. TRAINERS & LOCATIONS */}
      {tab === 'trainers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-8 space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">Formateurs & Consultants</h2>
            {(trainersQuery.data?.data || []).length === 0 ? (
              <div className="rounded-panel border border-edge bg-surface p-5 text-xs text-muted">
                Aucun formateur enregistre. Cliquez sur &laquo; + Formateur &raquo;.
              </div>
            ) : (
              <EnterpriseDataTable
                caption="Formateurs et consultants"
                rows={trainersQuery.data?.data || []}
                columns={[
                  {
                    key: 'name',
                    header: 'Intervenant',
                    sortable: true,
                    getSortValue: (t: any) => t.lastName,
                    render: (tr: any) => (
                      <span className="text-xs font-semibold text-ink">
                        {tr.firstName} {tr.lastName}
                      </span>
                    ),
                  },
                  {
                    key: 'roleType',
                    header: 'Profil',
                    render: (tr: any) => <StatusTag tone="brand" label={tr.roleType} />,
                  },
                  {
                    key: 'email',
                    header: 'Email',
                    render: (tr: any) => <span className="text-xs text-ink">{tr.email}</span>,
                  },
                  {
                    key: 'dailyRateMad',
                    header: 'TJM (MAD)',
                    sortable: true,
                    sortType: 'number',
                    render: (tr: any) => (
                      <span className="font-mono text-xs text-ink">
                        {formatMad(tr.dailyRateMad)}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </section>

          <section className="lg:col-span-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">Centres & Salles INNOV MAROC</h2>
            <ul className="space-y-2 m-0 p-0 list-none">
              {(locationsQuery.data?.data || []).map((loc: any) => (
                <li
                  key={loc.id}
                  className="rounded-panel border border-edge bg-surface p-4 space-y-1 text-xs"
                >
                  <div className="font-semibold text-ink">{loc.name}</div>
                  <p className="text-muted">{loc.address}</p>
                  {loc.rooms?.length > 0 && (
                    <p className="font-mono text-ink pt-1">
                      Salles:{' '}
                      {loc.rooms.map((r: any) => `${r.name} (${r.capacity} pl.)`).join(', ')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* 6. ATTENDANCE */}
      {tab === 'attendance' && (
        <DataStateView
          loading={attendanceQuery.isLoading}
          error={attendanceQuery.error as Error | null}
          empty={(attendanceQuery.data?.data || []).length === 0}
          emptyTitle="Aucune feuille d emargement saisie"
          emptyDescription="Enregistrez la presence matin/apres-midi des participants pour justifier les dossiers CSF/OFPPT."
          emptyActionLabel="+ Saisir un Emargement"
          onEmptyAction={() => setAttendanceModalOpen(true)}
        >
          <EnterpriseDataTable
            caption="Feuilles de presence"
            rows={attendanceQuery.data?.data || []}
            columns={[
              {
                key: 'attendanceDate',
                header: 'Date',
                sortable: true,
                render: (a: any) => (
                  <span className="font-mono text-xs text-ink">
                    {new Date(a.attendanceDate).toLocaleDateString('fr-MA')}
                  </span>
                ),
              },
              {
                key: 'participant',
                header: 'Participant',
                render: (a: any) => (
                  <span className="text-xs font-semibold text-ink">
                    {a.registration?.participant?.firstName}{' '}
                    {a.registration?.participant?.lastName}
                  </span>
                ),
              },
              {
                key: 'programme',
                header: 'Session / Formation',
                render: (a: any) => (
                  <span className="text-xs text-muted">
                    {a.registration?.session?.reference} -{' '}
                    {a.registration?.session?.programme?.title}
                  </span>
                ),
              },
              {
                key: 'morningState',
                header: 'Matin / Apres-midi',
                render: (a: any) => (
                  <div className="flex gap-1.5">
                    <StatusTag
                      tone={a.morningState === 'PRESENT' ? 'ok' : 'warn'}
                      label={`M: ${a.morningState}`}
                    />
                    <StatusTag
                      tone={a.afternoonState === 'PRESENT' ? 'ok' : 'warn'}
                      label={`AM: ${a.afternoonState}`}
                    />
                  </div>
                ),
              },
              {
                key: 'hoursAttended',
                header: 'Heures',
                render: (a: any) => (
                  <span className="font-mono text-xs text-ink">{Number(a.hoursAttended)}h</span>
                ),
              },
            ]}
          />
        </DataStateView>
      )}

      {/* 7. CERTIFICATES */}
      {tab === 'certificates' && (
        <DataStateView
          loading={certificatesQuery.isLoading}
          error={certificatesQuery.error as Error | null}
          empty={(certificatesQuery.data?.data || []).length === 0}
          emptyTitle="Aucun certificat delivre"
          emptyDescription="Delivrez les attestations et certificats numerotes depuis l onglet Participants."
          emptyActionLabel="Voir les Participants"
          onEmptyAction={() => switchTab('participants')}
        >
          <EnterpriseDataTable
            caption="Registre des certificats emis"
            rows={certificatesQuery.data?.data || []}
            columns={[
              {
                key: 'certificateNumber',
                header: 'N° Certificat',
                sortable: true,
                render: (cert: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {cert.certificateNumber}
                  </span>
                ),
              },
              {
                key: 'verificationCode',
                header: 'Code Verification',
                render: (cert: any) => (
                  <span className="font-mono text-xs text-brand">
                    {cert.verificationCode}
                  </span>
                ),
              },
              {
                key: 'participant',
                header: 'Laureat',
                render: (cert: any) => (
                  <span className="text-xs font-semibold text-ink">
                    {cert.participant?.firstName} {cert.participant?.lastName}
                  </span>
                ),
              },
              {
                key: 'programme',
                header: 'Programme Certifie',
                render: (cert: any) => (
                  <span className="text-xs text-ink">
                    {cert.session?.programme?.reference} - {cert.session?.programme?.title}
                  </span>
                ),
              },
              {
                key: 'issuedAt',
                header: 'Date Emission',
                sortable: true,
                render: (cert: any) => (
                  <span className="font-mono text-xs text-muted">
                    {cert.issuedAt
                      ? new Date(cert.issuedAt).toLocaleDateString('fr-MA')
                      : '-'}
                  </span>
                ),
              },
            ]}
          />
        </DataStateView>
      )}

      {tab === 'profitability' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiMetricCard
              label="Revenu Sessions HT"
              value={formatMad(profitabilityQuery.data?.data?.summary?.totalRevenueHtMad ?? 0)}
              subtext="Facture ou inscriptions validees"
              tone="brand"
            />
            <KpiMetricCard
              label="Couts Directs HT"
              value={formatMad(profitabilityQuery.data?.data?.summary?.totalDirectCostHtMad ?? 0)}
              subtext="Honoraires formateurs & logistique"
            />
            <KpiMetricCard
              label="Marge Brute Formation"
              value={formatMad(profitabilityQuery.data?.data?.summary?.totalGrossMarginMad ?? 0)}
              subtext={`Taux de marge: ${profitabilityQuery.data?.data?.summary?.overallMarginPercent ?? 0}%`}
              tone="ok"
            />
            <KpiMetricCard
              label="Satisfaction Participants"
              value={
                profitabilityQuery.data?.data?.summary?.averageOverallRating
                  ? `${profitabilityQuery.data.data.summary.averageOverallRating} / 5`
                  : 'Aucune evaluation'
              }
              subtext={`${profitabilityQuery.data?.data?.summary?.evaluationsCount ?? 0} evaluation(s)`}
            />
          </div>

          <DataStateView
            loading={profitabilityQuery.isLoading}
            error={profitabilityQuery.error as Error | null}
            empty={(profitabilityQuery.data?.data?.sessions || []).length === 0}
            emptyTitle="Aucune session analysee"
            emptyDescription="Planifiez une session pour suivre sa marge brute et ses evaluations."
          >
            <EnterpriseDataTable
              caption="Rentabilite et evaluations par session de formation"
              rows={(profitabilityQuery.data?.data?.sessions || []).map((s: any) => ({
                ...s,
                id: s.sessionId,
              }))}
              columns={[
                {
                  key: 'reference',
                  header: 'Session',
                  sortable: true,
                  render: (s: any) => (
                    <div className="text-xs">
                      <div className="font-mono font-semibold text-ink">{s.reference}</div>
                      <div className="text-muted">{s.programmeTitle}</div>
                    </div>
                  ),
                },
                {
                  key: 'recognizedRevenueHtMad',
                  header: 'CA HT',
                  sortable: true,
                  sortType: 'number',
                  render: (s: any) => (
                    <span className="font-mono text-xs text-ink">
                      {formatMad(s.recognizedRevenueHtMad)}
                    </span>
                  ),
                },
                {
                  key: 'totalDirectCostHtMad',
                  header: 'Couts Directs',
                  sortable: true,
                  sortType: 'number',
                  render: (s: any) => (
                    <span className="font-mono text-xs text-muted">
                      {formatMad(s.totalDirectCostHtMad)}
                    </span>
                  ),
                },
                {
                  key: 'grossMarginMad',
                  header: 'Marge Brute',
                  sortable: true,
                  sortType: 'number',
                  render: (s: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {formatMad(s.grossMarginMad)} ({s.marginPercent}%)
                    </span>
                  ),
                },
                {
                  key: 'averageSatisfactionRating',
                  header: 'Note / 5',
                  render: (s: any) =>
                    s.averageSatisfactionRating ? (
                      <StatusTag tone="ok" label={`${s.averageSatisfactionRating} / 5`} />
                    ) : (
                      <span className="text-xs text-muted">En attente</span>
                    ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {/* MODALS */}
      <ModalDialog
        open={createSessionOpen}
        onClose={() => setCreateSessionOpen(false)}
        title="Planifier une Session de Formation"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createSessionMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="ses-prog" className="text-xs font-medium text-ink">
              Programme du catalogue <span aria-hidden="true">*</span>
            </label>
            <select
              id="ses-prog"
              required
              value={sessionForm.programmeId}
              onChange={(e) => setSessionForm({ ...sessionForm, programmeId: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner un programme...</option>
              {(programmesQuery.data?.data || []).map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.reference} - {p.title}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="ses-start" className="text-xs font-medium text-ink">
                Date debut <span aria-hidden="true">*</span>
              </label>
              <input
                id="ses-start"
                type="date"
                required
                value={sessionForm.startDate}
                onChange={(e) => setSessionForm({ ...sessionForm, startDate: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ses-end" className="text-xs font-medium text-ink">
                Date fin <span aria-hidden="true">*</span>
              </label>
              <input
                id="ses-end"
                type="date"
                required
                value={sessionForm.endDate}
                onChange={(e) => setSessionForm({ ...sessionForm, endDate: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ses-tr" className="text-xs font-medium text-ink">
                Formateur assigne (anti-conflit actif)
              </label>
              <select
                id="ses-tr"
                value={sessionForm.trainerId}
                onChange={(e) => setSessionForm({ ...sessionForm, trainerId: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="">A confirmer ulterieurement</option>
                {(trainersQuery.data?.data || []).map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.firstName} {t.lastName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ses-cap" className="text-xs font-medium text-ink">
                Capacite maximale
              </label>
              <input
                id="ses-cap"
                type="number"
                min={1}
                value={sessionForm.capacity}
                onChange={(e) =>
                  setSessionForm({ ...sessionForm, capacity: Number(e.target.value) })
                }
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={createSessionMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Ouvrir la Session au Calendrier
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(registerModalSession)}
        onClose={() => setRegisterModalSession(null)}
        title={`Inscrire un Participant (${registerModalSession?.reference || ''})`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            registerMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="reg-fn" className="text-xs font-medium text-ink">
                Prenom <span aria-hidden="true">*</span>
              </label>
              <input
                id="reg-fn"
                required
                value={regForm.firstName}
                onChange={(e) => setRegForm({ ...regForm, firstName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="reg-ln" className="text-xs font-medium text-ink">
                Nom <span aria-hidden="true">*</span>
              </label>
              <input
                id="reg-ln"
                required
                value={regForm.lastName}
                onChange={(e) => setRegForm({ ...regForm, lastName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="reg-email" className="text-xs font-medium text-ink">
              Email professionnel <span aria-hidden="true">*</span>
            </label>
            <input
              id="reg-email"
              type="email"
              required
              value={regForm.email}
              onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={registerMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Valider l Inscription (Liste d attente auto si complet)
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={attendanceModalOpen}
        onClose={() => setAttendanceModalOpen(false)}
        title="Saisir l Emargement Participant"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordAttendanceMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="att-reg" className="text-xs font-medium text-ink">
              Inscription concernee <span aria-hidden="true">*</span>
            </label>
            <select
              id="att-reg"
              required
              value={attForm.registrationId}
              onChange={(e) => setAttForm({ ...attForm, registrationId: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner un participant inscrit...</option>
              {(registrationsQuery.data?.data || []).map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.reference} - {r.participant?.firstName} {r.participant?.lastName} (
                  {r.session?.reference})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="att-dt" className="text-xs font-medium text-ink">
                Date
              </label>
              <input
                id="att-dt"
                type="date"
                required
                value={attForm.attendanceDate}
                onChange={(e) => setAttForm({ ...attForm, attendanceDate: e.target.value })}
                className="rounded-control border border-control bg-surface px-2.5 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="att-m" className="text-xs font-medium text-ink">
                Matin
              </label>
              <select
                id="att-m"
                value={attForm.morningState}
                onChange={(e) => setAttForm({ ...attForm, morningState: e.target.value })}
                className="rounded-control border border-control bg-surface px-2.5 py-2 text-xs text-ink"
              >
                <option value="PRESENT">PRESENT</option>
                <option value="LATE">LATE</option>
                <option value="ABSENT">ABSENT</option>
                <option value="EXCUSED">EXCUSED</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="att-am" className="text-xs font-medium text-ink">
                Apres-midi
              </label>
              <select
                id="att-am"
                value={attForm.afternoonState}
                onChange={(e) => setAttForm({ ...attForm, afternoonState: e.target.value })}
                className="rounded-control border border-control bg-surface px-2.5 py-2 text-xs text-ink"
              >
                <option value="PRESENT">PRESENT</option>
                <option value="LATE">LATE</option>
                <option value="ABSENT">ABSENT</option>
                <option value="EXCUSED">EXCUSED</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={recordAttendanceMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Enregistrer la Presence
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={createTrainerOpen}
        onClose={() => setCreateTrainerOpen(false)}
        title="Nouveau Formateur / Consultant"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTrainerMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="tr-fn" className="text-xs font-medium text-ink">
                Prenom <span aria-hidden="true">*</span>
              </label>
              <input
                id="tr-fn"
                required
                value={trainerForm.firstName}
                onChange={(e) => setTrainerForm({ ...trainerForm, firstName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="tr-ln" className="text-xs font-medium text-ink">
                Nom <span aria-hidden="true">*</span>
              </label>
              <input
                id="tr-ln"
                required
                value={trainerForm.lastName}
                onChange={(e) => setTrainerForm({ ...trainerForm, lastName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="tr-em" className="text-xs font-medium text-ink">
                Email <span aria-hidden="true">*</span>
              </label>
              <input
                id="tr-em"
                type="email"
                required
                value={trainerForm.email}
                onChange={(e) => setTrainerForm({ ...trainerForm, email: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="tr-tjm" className="text-xs font-medium text-ink">
                TJM (MAD HT)
              </label>
              <input
                id="tr-tjm"
                type="number"
                min={0}
                value={trainerForm.dailyRateMad}
                onChange={(e) =>
                  setTrainerForm({ ...trainerForm, dailyRateMad: e.target.value })
                }
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={createTrainerMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Enregistrer l Intervenant
          </button>
        </form>
      </ModalDialog>
    </div>
  );
}
