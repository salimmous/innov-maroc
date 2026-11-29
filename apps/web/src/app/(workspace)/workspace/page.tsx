'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  DataStateView,
  KpiMetricCard,
  ModalDialog,
  PageHeader,
  ResponsiveTable,
  StatusTag,
} from '@/components/ui/primitives';

export default function MyWorkspacePage() {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState('HIGH');
  const [taskDueAt, setTaskDueAt] = useState('');

  const canReadDashboard = hasPermission('dashboard:read');

  const dashQuery = useQuery({
    queryKey: ['my-workspace-dash'],
    queryFn: () => apiFetch<any>('/reports/dashboard'),
    enabled: canReadDashboard,
  });

  const tasksQuery = useQuery({
    queryKey: ['my-workspace-tasks'],
    queryFn: () => apiFetch<any[]>('/tasks'),
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<any[]>('/team/notifications'),
  });

  const completeTaskMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/tasks/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'COMPLETED' }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-workspace-tasks'] });
      queryClient.invalidateQueries({ queryKey: ['my-workspace-dash'] });
    },
  });

  const createTaskMutation = useMutation({
    mutationFn: () =>
      apiFetch('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle,
          priority: taskPriority,
          dueAt: taskDueAt || undefined,
          taskType: 'FOLLOW_UP',
        }),
      }),
    onSuccess: () => {
      setNewTaskOpen(false);
      setTaskTitle('');
      setTaskDueAt('');
      queryClient.invalidateQueries({ queryKey: ['my-workspace-tasks'] });
      queryClient.invalidateQueries({ queryKey: ['my-workspace-dash'] });
    },
  });

  const allTasks = Array.isArray(tasksQuery.data?.data) ? tasksQuery.data!.data : [];
  const openTasks = allTasks.filter(
    (t: any) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
  );
  const overdueTasks = openTasks.filter(
    (t: any) => t.dueAt && new Date(t.dueAt) < new Date(),
  );
  const myLeads: any[] = dashQuery.data?.data?.myWorkspace?.myLeads || [];
  const notifs: any[] = notificationsQuery.data?.data || [];
  const unreadNotifs = notifs.filter((n) => !n.isRead);

  return (
    <div className="space-y-5">
      <PageHeader
        title={`My Workspace, ${user?.firstName || ''} ${user?.lastName || ''}`.trim()}
        description={`Roles actifs : ${user?.roles.join(', ')}. Vos taches assignees, relances du jour et notifications prioritaires.`}
        actions={
          <>
            <button
              type="button"
              onClick={() => setNewTaskOpen(true)}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              + Nouvelle Tache Personnelle
            </button>
            <Link
              href="/tasks?view=calendar"
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
            >
              Mon Calendrier
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiMetricCard
          label="Taches Actives"
          value={openTasks.length}
          subtext="A traiter"
          href="/tasks?view=list"
        />
        <KpiMetricCard
          label="Taches en Retard"
          value={overdueTasks.length}
          subtext="Echeance depassee"
          tone={overdueTasks.length > 0 ? 'err' : 'ok'}
          badgeLabel={overdueTasks.length > 0 ? 'Urgent' : 'A jour'}
        />
        <KpiMetricCard
          label="Prospects Assignes"
          value={myLeads.length}
          subtext="Portefeuille actif"
          href="/crm?tab=leads"
        />
        <KpiMetricCard
          label="Notifications Non Lues"
          value={unreadNotifs.length}
          subtext="Alertes & Escalades"
          tone={unreadNotifs.length > 0 ? 'warn' : 'neutral'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 space-y-2.5">
          <h2 className="text-sm font-semibold text-ink">
            Ma File d Actions & Taches Assignees
          </h2>
          <DataStateView
            loading={tasksQuery.isLoading}
            error={tasksQuery.error as Error | null}
            empty={openTasks.length === 0}
            emptyTitle="Aucune tache ouverte"
            emptyDescription="Toutes vos taches operationnelles sont terminees."
            emptyActionLabel="+ Ajouter une tache"
            onEmptyAction={() => setNewTaskOpen(true)}
          >
            <ResponsiveTable
              caption="Mes taches ouvertes"
              headers={['Intitule', 'Priorite', 'Echeance', 'Statut', 'Action']}
            >
              {openTasks.map((t: any) => (
                <tr key={t.id}>
                  <td data-label="Intitule" className="px-3.5 py-2.5 text-xs font-semibold text-ink">
                    <div>{t.title}</div>
                    {t.description && (
                      <div className="font-normal text-muted">{t.description}</div>
                    )}
                  </td>
                  <td data-label="Priorite" className="px-3.5 py-2.5">
                    <StatusTag
                      tone={t.priority === 'CRITICAL' || t.priority === 'HIGH' ? 'err' : 'warn'}
                      label={t.priority}
                    />
                  </td>
                  <td data-label="Echeance" className="px-3.5 py-2.5 font-mono text-xs text-muted">
                    {t.dueAt ? new Date(t.dueAt).toLocaleString('fr-MA') : 'Sans date'}
                  </td>
                  <td data-label="Statut" className="px-3.5 py-2.5">
                    <StatusTag tone="brand" label={t.status} />
                  </td>
                  <td data-label="Action" className="px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => completeTaskMutation.mutate(t.id)}
                      className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                    >
                      Terminer
                    </button>
                  </td>
                </tr>
              ))}
            </ResponsiveTable>
          </DataStateView>
        </section>

        <section className="lg:col-span-5 space-y-4">
          {hasPermission('crm:read') && (
            <div className="rounded-panel border border-edge bg-surface p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">
                  Mes Prospects & Relances Commerciales
                </h2>
                <Link href="/crm?tab=leads" className="text-xs font-semibold text-brand hover:underline">
                  Ouvrir CRM
                </Link>
              </div>
              {myLeads.length === 0 ? (
                <p className="text-xs text-muted">
                  Aucun prospect ouvert directement assigne a votre compte.
                </p>
              ) : (
                <ul className="divide-y divide-edge text-xs m-0 p-0 list-none">
                  {myLeads.map((l: any) => (
                    <li key={l.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">
                          {l.reference} - {l.fullName}
                        </p>
                        <p className="text-muted">{l.companyName || 'Individuel'}</p>
                      </div>
                      <StatusTag tone="brand" label={l.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="rounded-panel border border-edge bg-surface p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">
              Dernieres Notifications Recues
            </h2>
            {notifs.length === 0 ? (
              <p className="text-xs text-muted">Aucune notification recente.</p>
            ) : (
              <ul className="divide-y divide-edge text-xs m-0 p-0 list-none">
                {notifs.slice(0, 6).map((n: any) => (
                  <li key={n.id} className="py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{n.title}</span>
                      <StatusTag
                        tone={n.isRead ? 'neutral' : 'warn'}
                        label={n.isRead ? 'Lu' : 'Nouveau'}
                      />
                    </div>
                    <p className="text-muted">{n.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <ModalDialog
        open={newTaskOpen}
        onClose={() => setNewTaskOpen(false)}
        title="Creer une Tache dans Mon Espace"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTaskMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="mw-title" className="text-xs font-medium text-ink">
              Intitule de la tache <span aria-hidden="true">*</span>
            </label>
            <input
              id="mw-title"
              required
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Ex: Valider convention CSF avec DRH client"
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="mw-prio" className="text-xs font-medium text-ink">
                Priorite
              </label>
              <select
                id="mw-prio"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value)}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="mw-due" className="text-xs font-medium text-ink">
                Echeance
              </label>
              <input
                id="mw-due"
                type="datetime-local"
                value={taskDueAt}
                onChange={(e) => setTaskDueAt(e.target.value)}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={createTaskMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Enregistrer la tache
          </button>
        </form>
      </ModalDialog>
    </div>
  );
}
