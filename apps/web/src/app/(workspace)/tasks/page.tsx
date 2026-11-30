'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Kanban,
  List,
  Plus,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  DataStateView,
  EnterpriseDataTable,
  FilterBar,
  KPIWidget,
  PageHeader,
  SearchInput,
  SideDrawer,
  StatusBadge,
} from '@/components/ui';

type TaskView = 'list' | 'kanban' | 'calendar';
type TaskScope = 'all' | 'mine' | 'overdue';

const KANBAN_COLUMNS = [
  { id: 'TODO', label: 'A faire', tone: 'neutral' as const },
  { id: 'IN_PROGRESS', label: 'En cours', tone: 'brand' as const },
  { id: 'OVERDUE', label: 'En retard', tone: 'danger' as const },
  { id: 'COMPLETED', label: 'Terminees', tone: 'success' as const },
];

export default function TasksCalendarEnterprisePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramView = searchParams.get('view') as TaskView | null;
  const [view, setView] = useState<TaskView>(
    paramView && ['list', 'kanban', 'calendar'].includes(paramView)
      ? paramView
      : 'list',
  );
  const [scope, setScope] = useState<TaskScope>('all');

  useEffect(() => {
    if (
      paramView &&
      ['list', 'kanban', 'calendar'].includes(paramView) &&
      paramView !== view
    ) {
      setView(paramView);
    }
  }, [paramView, view]);

  const switchView = (next: TaskView) => {
    setView(next);
    router.replace(`/tasks?view=${next}`, { scroll: false });
  };

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [taskFeedback, setTaskFeedback] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    taskType: 'FOLLOW_UP',
    priority: 'HIGH',
    dueAt: '',
    recurrenceRule: '',
    description: '',
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks-list'],
    queryFn: () => apiFetch<any[]>('/tasks'),
  });

  const calendarQuery = useQuery({
    queryKey: ['tasks-calendar'],
    queryFn: () => apiFetch<any>('/tasks/calendar'),
    enabled: view === 'calendar',
  });

  const createTaskMutation = useMutation({
    mutationFn: () =>
      apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          dueAt: form.dueAt || undefined,
          recurrenceRule: form.recurrenceRule || undefined,
        }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setTaskFeedback(null);
      setForm({
        title: '',
        taskType: 'FOLLOW_UP',
        priority: 'HIGH',
        dueAt: '',
        recurrenceRule: '',
        description: '',
      });
      queryClient.invalidateQueries({ queryKey: ['tasks-list'] });
      queryClient.invalidateQueries({ queryKey: ['tasks-calendar'] });
    },
    onError: (err) => setTaskFeedback((err as Error).message),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/tasks/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setTaskFeedback(null);
      queryClient.invalidateQueries({ queryKey: ['tasks-list'] });
      queryClient.invalidateQueries({ queryKey: ['tasks-calendar'] });
    },
    onError: (err) => setTaskFeedback((err as Error).message),
  });

  const allTasks: any[] = tasksQuery.data?.data || [];

  const isTaskOverdue = (t: any) =>
    t.status !== 'COMPLETED' &&
    (t.status === 'OVERDUE' || (t.dueAt && new Date(t.dueAt) < new Date()));

  const filteredTasks = useMemo(() => {
    return allTasks.filter((t: any) => {
      if (
        scope === 'mine' &&
        t.assigneeId !== user?.id &&
        t.creatorId !== user?.id &&
        t.createdById !== user?.id
      ) {
        return false;
      }
      if (scope === 'overdue' && !isTaskOverdue(t)) return false;
      if (statusFilter && t.status !== statusFilter) return false;
      if (
        search &&
        !t.title.toLowerCase().includes(search.toLowerCase()) &&
        !(t.description || '').toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [allTasks, scope, statusFilter, search, user?.id]);

  const openCount = allTasks.filter((t: any) => t.status !== 'COMPLETED').length;
  const overdueCount = allTasks.filter(isTaskOverdue).length;
  const myTasksCount = allTasks.filter(
    (t: any) =>
      t.assigneeId === user?.id ||
      t.creatorId === user?.id ||
      t.createdById === user?.id,
  ).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tasks & Calendar"
        description="Pilotage des taches d equipe, relances commerciales, preparation de sessions et echeances en vue Tableau, Kanban et Calendrier."
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nouvelle Tache</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KPIWidget
          label="Team Tasks (Ouvertes)"
          value={openCount}
          subtext={`Sur ${allTasks.length} taches`}
          onAction={() => setScope('all')}
          actionLabel="Toutes"
        />
        <KPIWidget
          label="My Tasks"
          value={myTasksCount}
          subtext="Assignees ou creees par moi"
          onAction={() => setScope('mine')}
          actionLabel="Filtrer"
        />
        <KPIWidget
          label="Overdue Tasks"
          value={overdueCount}
          subtext="Echeance depassee"
          tone={overdueCount > 0 ? 'danger' : 'success'}
          onAction={() => setScope('overdue')}
          actionLabel="Voir retards"
        />
        <KPIWidget
          label="Terminees"
          value={allTasks.filter((t: any) => t.status === 'COMPLETED').length}
          subtext="Actions validees"
          tone="success"
        />
      </div>

      {taskFeedback && (
        <div
          role="alert"
          className="rounded-panel border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-900 flex justify-between items-center"
        >
          <span>{taskFeedback}</span>
          <button
            type="button"
            onClick={() => setTaskFeedback(null)}
            className="underline min-h-0 py-0.5"
          >
            Fermer
          </button>
        </div>
      )}

      {/* View Switcher & Scope Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center rounded-control border border-edge bg-surface p-0.5 text-xs"
          role="tablist"
          aria-label="Mode d affichage des taches"
        >
          {(
            [
              ['list', 'Table', List],
              ['kanban', 'Kanban', Kanban],
              ['calendar', 'Calendar', Calendar],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              onClick={() => switchView(id)}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 min-h-0 font-medium transition-colors ${
                view === id
                  ? 'bg-brand-subtle text-brand-subtle-ink font-semibold'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="inline-flex items-center rounded-control border border-edge bg-surface p-0.5 text-xs">
          {(
            [
              ['all', 'Team Tasks'],
              ['mine', 'My Tasks'],
              ['overdue', 'Overdue'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScope(id)}
              className={`rounded px-2.5 py-1 min-h-0 font-medium transition-colors ${
                scope === id
                  ? 'bg-canvas text-ink font-semibold'
                  : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {view !== 'calendar' && (
        <FilterBar
          activeCount={(search ? 1 : 0) + (statusFilter ? 1 : 0)}
          onReset={() => {
            setSearch('');
            setStatusFilter('');
            setScope('all');
          }}
        >
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Filtrer par titre ou description..."
            className="flex-1 min-w-[220px]"
          />
          <select
            aria-label="Statut tache"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs text-ink"
          >
            <option value="">Tous les statuts</option>
            <option value="TODO">A faire (TODO)</option>
            <option value="IN_PROGRESS">En cours</option>
            <option value="OVERDUE">En retard</option>
            <option value="COMPLETED">Terminees</option>
          </select>
        </FilterBar>
      )}

      {view === 'list' && (
        <DataStateView
          loading={tasksQuery.isLoading}
          error={tasksQuery.error as Error | null}
          empty={filteredTasks.length === 0}
          emptyTitle="Aucune tache trouvee"
          emptyDescription="Creez une tache de relance, preparation de session ou suivi financier."
          emptyActionLabel="+ Creer une Tache"
          onEmptyAction={() => setCreateOpen(true)}
        >
          <EnterpriseDataTable
            caption="Liste des taches operationnelles"
            rows={filteredTasks}
            columns={[
              {
                key: 'title',
                header: 'Tache & Contexte',
                sortable: true,
                render: (t: any) => (
                  <div>
                    <p className="font-medium text-ink">{t.title}</p>
                    {t.description && (
                      <p className="text-xs text-muted truncate max-w-md">
                        {t.description}
                      </p>
                    )}
                  </div>
                ),
              },
              {
                key: 'taskType',
                header: 'Type',
                sortable: true,
                render: (t: any) => (
                  <span className="text-xs text-muted">{t.taskType}</span>
                ),
              },
              {
                key: 'priority',
                header: 'Priorite',
                sortable: true,
                render: (t: any) => (
                  <StatusBadge
                    tone={
                      t.priority === 'CRITICAL'
                        ? 'danger'
                        : t.priority === 'HIGH'
                          ? 'warning'
                          : 'neutral'
                    }
                    label={t.priority}
                  />
                ),
              },
              {
                key: 'dueAt',
                header: 'Echeance',
                sortable: true,
                render: (t: any) => (
                  <span className="text-xs text-ink tabular-nums">
                    {t.dueAt ? new Date(t.dueAt).toLocaleDateString('fr-MA') : '-'}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                sortable: true,
                render: (t: any) => (
                  <StatusBadge
                    tone={
                      t.status === 'COMPLETED'
                        ? 'success'
                        : isTaskOverdue(t)
                          ? 'danger'
                          : t.status === 'IN_PROGRESS'
                            ? 'brand'
                            : 'neutral'
                    }
                    label={t.status}
                  />
                ),
              },
              {
                key: 'actions',
                header: 'Transition',
                hideable: false,
                render: (t: any) => (
                  <div className="flex items-center gap-1.5">
                    {t.status !== 'IN_PROGRESS' && t.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() =>
                          statusMutation.mutate({ id: t.id, status: 'IN_PROGRESS' })
                        }
                        className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                      >
                        Demarrer
                      </button>
                    )}
                    {t.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() =>
                          statusMutation.mutate({ id: t.id, status: 'COMPLETED' })
                        }
                        className="inline-flex items-center gap-1 rounded-control bg-brand hover:bg-brand-hover px-2.5 py-1 min-h-0 text-xs font-medium text-white"
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>Terminer</span>
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </DataStateView>
      )}

      {view === 'kanban' && (
        <DataStateView
          loading={tasksQuery.isLoading}
          error={tasksQuery.error as Error | null}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
            {KANBAN_COLUMNS.map((col) => {
              const colTasks = filteredTasks.filter((t) =>
                col.id === 'OVERDUE'
                  ? isTaskOverdue(t) && t.status !== 'COMPLETED'
                  : t.status === col.id && !(col.id !== 'COMPLETED' && isTaskOverdue(t)),
              );
              return (
                <section
                  key={col.id}
                  className="rounded-panel border border-edge bg-surface p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-edge">
                    <StatusBadge tone={col.tone} label={col.label} />
                    <span className="text-xs font-semibold text-muted tabular-nums">
                      {colTasks.length}
                    </span>
                  </div>
                  {colTasks.length === 0 ? (
                    <p className="text-xs text-subtle py-4 text-center">
                      Aucune tache
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {colTasks.map((t: any) => (
                        <article
                          key={t.id}
                          className="rounded-control border border-edge bg-canvas/50 p-3 space-y-2 hover:border-control transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-ink leading-snug">
                              {t.title}
                            </p>
                            <StatusBadge
                              tone={
                                t.priority === 'CRITICAL'
                                  ? 'danger'
                                  : t.priority === 'HIGH'
                                    ? 'warning'
                                    : 'neutral'
                              }
                              label={t.priority}
                              dot={false}
                            />
                          </div>
                          {t.description && (
                            <p className="text-[11.5px] text-muted line-clamp-2">
                              {t.description}
                            </p>
                          )}
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-edge/60 text-[11px]">
                            <span className="inline-flex items-center gap-1 text-muted tabular-nums">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {t.dueAt
                                ? new Date(t.dueAt).toLocaleDateString('fr-MA')
                                : 'Sans date'}
                            </span>
                            {t.status !== 'COMPLETED' && (
                              <button
                                type="button"
                                onClick={() =>
                                  statusMutation.mutate({
                                    id: t.id,
                                    status:
                                      t.status === 'TODO' ? 'IN_PROGRESS' : 'COMPLETED',
                                  })
                                }
                                className="font-medium text-brand hover:underline min-h-0"
                              >
                                {t.status === 'TODO' ? 'Demarrer' : 'Terminer'}
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </DataStateView>
      )}

      {view === 'calendar' && (
        <DataStateView
          loading={calendarQuery.isLoading}
          error={calendarQuery.error as Error | null}
        >
          {(() => {
            const calEvents: any[] = calendarQuery.data?.data?.events || [];
            const calTasks = calEvents.filter((e) => e.kind === 'TASK');
            const calSessions = calEvents.filter((e) => e.kind === 'TRAINING_SESSION');
            const calAppointments = calEvents.filter((e) => e.kind === 'APPOINTMENT');
            return (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
                  <h2 className="text-[14.5px] font-semibold text-ink border-b border-edge pb-2">
                    Echeances taches ({calTasks.length})
                  </h2>
                  {calTasks.length === 0 ? (
                    <p className="text-xs text-muted py-2">
                      Aucune tache datee sur le calendrier.
                    </p>
                  ) : (
                    <ul className="space-y-2 m-0 p-0 list-none">
                      {calTasks.map((t: any) => (
                        <li
                          key={t.id}
                          className="rounded-control border border-edge bg-canvas/50 p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-ink truncate">{t.title}</p>
                            <p className="text-muted tabular-nums">
                              {t.start ? new Date(t.start).toLocaleString('fr-MA') : '-'}
                              {t.owner ? ` | ${t.owner}` : ''}
                            </p>
                          </div>
                          <StatusBadge tone="brand" label={t.status || 'OPEN'} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
                  <h2 className="text-[14.5px] font-semibold text-ink border-b border-edge pb-2">
                    Sessions de formation ({calSessions.length})
                  </h2>
                  {calSessions.length === 0 ? (
                    <p className="text-xs text-muted py-2">
                      Aucune session de formation planifiee.
                    </p>
                  ) : (
                    <ul className="space-y-2 m-0 p-0 list-none">
                      {calSessions.map((s: any) => (
                        <li
                          key={s.id}
                          className="rounded-control border border-edge bg-canvas/50 p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-ink truncate">{s.title}</p>
                            <p className="text-muted tabular-nums">
                              {s.start ? new Date(s.start).toLocaleDateString('fr-MA') : '-'} -{' '}
                              {s.end ? new Date(s.end).toLocaleDateString('fr-MA') : '-'}
                              {s.location ? ` | ${s.location}` : ''}
                            </p>
                          </div>
                          <StatusBadge tone="info" label={s.status || 'SESSION'} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
                  <h2 className="text-[14.5px] font-semibold text-ink border-b border-edge pb-2">
                    Rendez-vous B2B ({calAppointments.length})
                  </h2>
                  {calAppointments.length === 0 ? (
                    <p className="text-xs text-muted py-2">
                      Aucun rendez-vous planifie sur cette periode.
                    </p>
                  ) : (
                    <ul className="space-y-2 m-0 p-0 list-none">
                      {calAppointments.map((a: any) => (
                        <li
                          key={a.id}
                          className="rounded-control border border-edge bg-canvas/50 p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-ink truncate">{a.title}</p>
                            <p className="text-muted tabular-nums">
                              {a.start ? new Date(a.start).toLocaleString('fr-MA') : '-'}
                              {a.owner ? ` | ${a.owner}` : ''}
                            </p>
                          </div>
                          <StatusBadge tone="success" label={a.status || 'CONFIRMED'} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            );
          })()}
        </DataStateView>
      )}

      {/* SideDrawer: Create Task */}
      <SideDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Creer une nouvelle tache"
        subtitle="Attribution, priorite, echeance et recurrence"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTaskMutation.mutate();
          }}
          className="space-y-3.5"
        >
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Titre *</label>
            <input
              required
              placeholder="Ex: Relancer convention CSF / OFPPT"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink">Categorie</label>
              <select
                value={form.taskType}
                onChange={(e) => setForm({ ...form, taskType: e.target.value })}
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="FOLLOW_UP">Relance Client</option>
                <option value="TRAINING_PREP">Preparation Formation</option>
                <option value="FINANCE">Finance / Recouvrement</option>
                <option value="INTERNAL">Operation Interne</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink">Priorite</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="LOW">Basse</option>
                <option value="MEDIUM">Normale</option>
                <option value="HIGH">Haute</option>
                <option value="CRITICAL">Critique</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Echeance</label>
            <input
              type="datetime-local"
              value={form.dueAt}
              onChange={(e) => setForm({ ...form, dueAt: e.target.value })}
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Description</label>
            <textarea
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Contexte, livrables attendus..."
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-edge">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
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
