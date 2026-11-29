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
  formatMad,
} from '@/components/ui/primitives';

type TeamTab =
  | 'employees'
  | 'projects'
  | 'attendance'
  | 'approvals'
  | 'departments'
  | 'permissions';

const VALID_TEAM_TABS: TeamTab[] = [
  'employees',
  'projects',
  'attendance',
  'approvals',
  'departments',
  'permissions',
];

export default function TeamRbacEnterprisePage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTab = searchParams.get('tab') as TeamTab | null;
  const [tab, setTab] = useState<TeamTab>(
    paramTab && VALID_TEAM_TABS.includes(paramTab) ? paramTab : 'employees',
  );

  useEffect(() => {
    if (paramTab && VALID_TEAM_TABS.includes(paramTab) && paramTab !== tab) {
      setTab(paramTab);
    }
  }, [paramTab, tab]);

  const switchTab = (next: TeamTab) => {
    setTab(next);
    router.replace(`/team?tab=${next}`, { scroll: false });
  };

  const [createOpen, setCreateOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [empForm, setEmpForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    jobPosition: 'Conseiller Formation B2B',
    roleCode: 'COMMERCIAL',
    departmentId: '',
  });

  const [projectForm, setProjectForm] = useState({
    name: '',
    departmentId: '',
    priority: 'HIGH',
    dueDate: '2026-12-31',
    budgetMad: 50000,
  });

  const [attForm, setAttForm] = useState({
    employeeId: '',
    workDate: new Date().toISOString().slice(0, 10),
    status: 'PRESENT',
    hoursWorked: 8,
    notes: '',
  });

  const [aprForm, setAprForm] = useState({
    category: 'EXPENSE',
    title: '',
    description: '',
    amountMad: 2500,
  });

  const employeesQuery = useQuery({
    queryKey: ['team-employees'],
    queryFn: () => apiFetch<any[]>('/team/employees'),
  });

  const departmentsQuery = useQuery({
    queryKey: ['team-departments'],
    queryFn: () => apiFetch<any[]>('/team/departments'),
  });

  const rolesQuery = useQuery({
    queryKey: ['team-roles'],
    queryFn: () => apiFetch<any>('/team/roles'),
  });

  const projectsQuery = useQuery({
    queryKey: ['team-projects'],
    queryFn: () => apiFetch<any[]>('/team/projects'),
  });

  const attendanceQuery = useQuery({
    queryKey: ['team-attendance'],
    queryFn: () => apiFetch<any[]>('/team/attendance'),
    enabled: tab === 'attendance',
  });

  const approvalsQuery = useQuery({
    queryKey: ['team-approvals'],
    queryFn: () => apiFetch<any[]>('/team/approvals'),
  });

  const createEmployeeMutation = useMutation({
    mutationFn: () =>
      apiFetch('/team/employees', {
        method: 'POST',
        body: JSON.stringify({
          ...empForm,
          password: empForm.password || undefined,
          departmentId: empForm.departmentId || undefined,
        }),
      }),
    onSuccess: (res) => {
      setCreateOpen(false);
      setFeedback(`Collaborateur ${res.data.employeeCode} provisionne avec succes.`);
      queryClient.invalidateQueries({ queryKey: ['team-employees'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createProjectMutation = useMutation({
    mutationFn: () =>
      apiFetch('/team/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: projectForm.name,
          departmentId: projectForm.departmentId || undefined,
          priority: projectForm.priority,
          dueDate: projectForm.dueDate || undefined,
          budgetMad: Number(projectForm.budgetMad),
        }),
      }),
    onSuccess: (res) => {
      setProjectOpen(false);
      setProjectForm({
        name: '',
        departmentId: '',
        priority: 'HIGH',
        dueDate: '2026-12-31',
        budgetMad: 50000,
      });
      setFeedback(`Projet interne ${res.data.code} cree.`);
      queryClient.invalidateQueries({ queryKey: ['team-projects'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const recordAttendanceMutation = useMutation({
    mutationFn: () =>
      apiFetch('/team/attendance', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: attForm.employeeId,
          workDate: attForm.workDate,
          status: attForm.status,
          hoursWorked: Number(attForm.hoursWorked),
          notes: attForm.notes,
        }),
      }),
    onSuccess: () => {
      setAttendanceOpen(false);
      setFeedback('Pointage RH enregistre.');
      queryClient.invalidateQueries({ queryKey: ['team-attendance'] });
      queryClient.invalidateQueries({ queryKey: ['team-employees'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createApprovalMutation = useMutation({
    mutationFn: () =>
      apiFetch('/team/approvals', {
        method: 'POST',
        body: JSON.stringify({
          category: aprForm.category,
          title: aprForm.title,
          description: aprForm.description,
          amountMad: Number(aprForm.amountMad),
        }),
      }),
    onSuccess: (res) => {
      setApprovalOpen(false);
      setAprForm({ category: 'EXPENSE', title: '', description: '', amountMad: 2500 });
      setFeedback(`Demande d approbation ${res.data.reference} soumise.`);
      queryClient.invalidateQueries({ queryKey: ['team-approvals'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const decideApprovalMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'REJECTED' }) =>
      apiFetch(`/team/approvals/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setFeedback('Decision d approbation enregistree et notifiee.');
      queryClient.invalidateQueries({ queryKey: ['team-approvals'] });
    },
  });

  const employees = employeesQuery.data?.data || [];
  const departments = departmentsQuery.data?.data || [];
  const roles = rolesQuery.data?.data?.roles || [];
  const projects = projectsQuery.data?.data || [];
  const attendanceList = attendanceQuery.data?.data || [];
  const approvals = approvalsQuery.data?.data || [];
  const pendingApprovals = approvals.filter((a: any) => a.status === 'PENDING').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Team & Operations"
        description="Collaborateurs, departements, projets internes, pointage RH, demandes d approbation interne et matrice de permissions RBAC."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              + Collaborateur
            </button>
            <button
              type="button"
              onClick={() => setProjectOpen(true)}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
            >
              + Projet
            </button>
            <button
              type="button"
              onClick={() => setAttendanceOpen(true)}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
            >
              + Pointage RH
            </button>
            <button
              type="button"
              onClick={() => setApprovalOpen(true)}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
            >
              + Approbation Interne
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiMetricCard
          label="Effectif Actif"
          value={employees.length}
          subtext="Collaborateurs habilites"
          onAction={() => switchTab('employees')}
        />
        <KpiMetricCard
          label="Projets Actifs"
          value={projects.filter((p: any) => p.status === 'ACTIVE').length}
          subtext={`Sur ${projects.length} projets`}
          tone="brand"
          onAction={() => switchTab('projects')}
        />
        <KpiMetricCard
          label="Approbations en Attente"
          value={pendingApprovals}
          subtext="Conges, notes de frais, remises"
          tone={pendingApprovals > 0 ? 'warn' : 'ok'}
          onAction={() => switchTab('approvals')}
        />
        <KpiMetricCard
          label="Roles & Permissions"
          value={`${roles.length} roles`}
          subtext="Matrice RBAC granulaire"
          onAction={() => switchTab('permissions')}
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

      <div className="enterprise-tablist" role="tablist" aria-label="Sections Equipe et RH">
        {(
          [
            ['employees', 'Collaborateurs & Charge'],
            ['projects', `Projets (${projects.length})`],
            ['attendance', 'Pointage & Presence RH'],
            ['approvals', `Approbations (${pendingApprovals})`],
            ['departments', 'Departements'],
            ['permissions', 'Permissions RBAC'],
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

      {tab === 'employees' && (
        <DataStateView
          loading={employeesQuery.isLoading}
          error={employeesQuery.error as Error | null}
          empty={employees.length === 0}
        >
          <EnterpriseDataTable
            caption="Collaborateurs INNOV MAROC"
            rows={employees}
            columns={[
              {
                key: 'employeeCode',
                header: 'Matricule',
                sortable: true,
                render: (emp: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {emp.employeeCode}
                  </span>
                ),
              },
              {
                key: 'name',
                header: 'Collaborateur',
                sortable: true,
                getSortValue: (emp: any) => emp.user?.lastName || '',
                render: (emp: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">
                      {emp.user?.firstName} {emp.user?.lastName}
                    </div>
                    <div className="text-muted">{emp.user?.email}</div>
                  </div>
                ),
              },
              {
                key: 'department',
                header: 'Departement / Poste',
                render: (emp: any) => (
                  <span className="text-xs text-ink">
                    {emp.department?.name || 'Direction'} / {emp.jobPosition}
                  </span>
                ),
              },
              {
                key: 'role',
                header: 'Role RBAC',
                render: (emp: any) => (
                  <StatusTag tone="brand" label={emp.primaryRole?.code || 'EMPLOYEE'} />
                ),
              },
              {
                key: 'workload',
                header: 'Charge & Echeances',
                sortable: true,
                sortType: 'number',
                getSortValue: (emp: any) => emp.metrics?.openTasks ?? 0,
                render: (emp: any) => {
                  const overdue = emp.metrics?.overdueTasks ?? 0;
                  return (
                    <div className="flex items-center gap-2 font-mono text-xs text-ink">
                      <span>
                        Leads: {emp.metrics?.assignedLeads ?? 0} | Taches:{' '}
                        {emp.metrics?.openTasks ?? 0} ({emp.metrics?.utilizationPercent ?? 0}%)
                      </span>
                      {overdue > 0 && <StatusTag tone="err" label={`${overdue} retard`} />}
                    </div>
                  );
                },
              },
              {
                key: 'status',
                header: 'Compte',
                render: (emp: any) => (
                  <StatusTag
                    tone={emp.user?.isActive ? 'ok' : 'err'}
                    label={emp.user?.isActive ? 'Actif' : 'Suspendu'}
                  />
                ),
              },
            ]}
          />
        </DataStateView>
      )}

      {tab === 'projects' && (
        <DataStateView
          loading={projectsQuery.isLoading}
          error={projectsQuery.error as Error | null}
          empty={projects.length === 0}
          emptyTitle="Aucun projet interne ou client"
          emptyDescription="Creez un projet pour coordonner l ingenierie pedagogique, les missions GIAC ou les operations internes."
          emptyActionLabel="+ Creer un Projet"
          onEmptyAction={() => setProjectOpen(true)}
        >
          <EnterpriseDataTable
            caption="Projets d entreprise et missions"
            rows={projects}
            columns={[
              {
                key: 'code',
                header: 'Code',
                sortable: true,
                render: (p: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">{p.code}</span>
                ),
              },
              {
                key: 'name',
                header: 'Projet & Departement',
                sortable: true,
                render: (p: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{p.name}</div>
                    <div className="text-muted">
                      {p.department?.name || 'Transverse'} | Taches: {p._count?.tasks ?? 0}
                    </div>
                  </div>
                ),
              },
              {
                key: 'budgetMad',
                header: 'Budget',
                render: (p: any) => (
                  <span className="font-mono text-xs text-ink">{formatMad(p.budgetMad)}</span>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                render: (p: any) => <StatusTag tone="brand" label={p.status} />,
              },
            ]}
          />
        </DataStateView>
      )}

      {tab === 'attendance' && (
        <DataStateView
          loading={attendanceQuery.isLoading}
          error={attendanceQuery.error as Error | null}
          empty={attendanceList.length === 0}
          emptyTitle="Aucun pointage RH sur la periode"
          emptyDescription="Enregistrez la presence, le teletravail, les missions ou les conges des collaborateurs."
          emptyActionLabel="+ Enregistrer un Pointage"
          onEmptyAction={() => setAttendanceOpen(true)}
        >
          <EnterpriseDataTable
            caption="Registre de presence RH"
            rows={attendanceList}
            columns={[
              {
                key: 'workDate',
                header: 'Date',
                render: (a: any) => (
                  <span className="font-mono text-xs text-ink">
                    {new Date(a.workDate).toISOString().slice(0, 10)}
                  </span>
                ),
              },
              {
                key: 'employee',
                header: 'Collaborateur',
                render: (a: any) => (
                  <span className="text-xs font-semibold text-ink">
                    {a.employee?.user?.firstName} {a.employee?.user?.lastName}
                  </span>
                ),
              },
              {
                key: 'hoursWorked',
                header: 'Heures',
                render: (a: any) => (
                  <span className="font-mono text-xs text-ink">{Number(a.hoursWorked)}h</span>
                ),
              },
              {
                key: 'status',
                header: 'Etat',
                render: (a: any) => (
                  <StatusTag
                    tone={a.status === 'PRESENT' || a.status === 'REMOTE' ? 'ok' : 'warn'}
                    label={a.status}
                  />
                ),
              },
            ]}
          />
        </DataStateView>
      )}

      {tab === 'approvals' && (
        <DataStateView
          loading={approvalsQuery.isLoading}
          error={approvalsQuery.error as Error | null}
          empty={approvals.length === 0}
          emptyTitle="Aucune demande d approbation interne"
          emptyDescription="Soumettez une demande de conges, frais de deplacement formateur, remise commerciale ou achat."
          emptyActionLabel="+ Nouvelle Demande"
          onEmptyAction={() => setApprovalOpen(true)}
        >
          <EnterpriseDataTable
            caption="Demandes d approbation interne"
            rows={approvals}
            columns={[
              {
                key: 'reference',
                header: 'Reference',
                render: (a: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">{a.reference}</span>
                ),
              },
              {
                key: 'title',
                header: 'Demande & Demandeur',
                render: (a: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">
                      [{a.category}] {a.title}
                    </div>
                    <div className="text-muted">
                      Par {a.requester?.firstName} {a.requester?.lastName}
                    </div>
                  </div>
                ),
              },
              {
                key: 'amountMad',
                header: 'Montant',
                render: (a: any) => (
                  <span className="font-mono text-xs text-ink">
                    {a.amountMad ? formatMad(a.amountMad) : '-'}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                render: (a: any) => (
                  <StatusTag
                    tone={
                      a.status === 'APPROVED'
                        ? 'ok'
                        : a.status === 'REJECTED'
                          ? 'err'
                          : 'warn'
                    }
                    label={a.status}
                  />
                ),
              },
              {
                key: 'actions',
                header: 'Decision',
                hideable: false,
                render: (a: any) =>
                  a.status === 'PENDING' ? (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          decideApprovalMutation.mutate({ id: a.id, status: 'APPROVED' })
                        }
                        className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                      >
                        Approuver
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          decideApprovalMutation.mutate({ id: a.id, status: 'REJECTED' })
                        }
                        className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink"
                      >
                        Refuser
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-muted">Traite</span>
                  ),
              },
            ]}
          />
        </DataStateView>
      )}

      {tab === 'departments' && (
        <EnterpriseDataTable
          caption="Departements de l entreprise"
          rows={departments}
          columns={[
            {
              key: 'code',
              header: 'Code',
              sortable: true,
              render: (d: any) => (
                <span className="font-mono text-xs font-semibold text-ink">{d.code}</span>
              ),
            },
            {
              key: 'name',
              header: 'Intitule du Departement',
              sortable: true,
              render: (d: any) => (
                <span className="text-xs font-semibold text-ink">{d.name}</span>
              ),
            },
            {
              key: 'description',
              header: 'Perimetre Operationnel',
              render: (d: any) => (
                <span className="text-xs text-muted">
                  {d.description || 'Pole operationnel INNOV MAROC'}
                </span>
              ),
            },
          ]}
        />
      )}

      {tab === 'permissions' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {roles.map((role: any) => (
            <article
              key={role.id}
              className="rounded-panel border border-edge bg-surface p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between border-b border-edge pb-2">
                <span className="font-mono text-xs font-bold text-ink">{role.code}</span>
                <StatusTag
                  tone="brand"
                  label={`${role.rolePermissions?.length || 0} permissions`}
                />
              </div>
              <p className="text-xs text-muted">{role.description}</p>
              <div className="flex flex-wrap gap-1 pt-1">
                {(role.rolePermissions || []).map((rp: any) => (
                  <span
                    key={rp.permissionId}
                    className="rounded-tag border border-edge bg-canvas px-1.5 py-0.5 font-mono text-[10.5px] text-ink"
                  >
                    {rp.permission.code}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}

      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Provisionner un Compte Collaborateur"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createEmployeeMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="emp-fn" className="text-xs font-medium text-ink">
                Prenom
              </label>
              <input
                id="emp-fn"
                required
                value={empForm.firstName}
                onChange={(e) => setEmpForm({ ...empForm, firstName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="emp-ln" className="text-xs font-medium text-ink">
                Nom
              </label>
              <input
                id="emp-ln"
                required
                value={empForm.lastName}
                onChange={(e) => setEmpForm({ ...empForm, lastName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="emp-em" className="text-xs font-medium text-ink">
              Email professionnel
            </label>
            <input
              id="emp-em"
              type="email"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={empForm.email}
              onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
              placeholder="collaborateur@innov-maroc.com"
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="emp-role" className="text-xs font-medium text-ink">
                Role RBAC
              </label>
              <select
                id="emp-role"
                value={empForm.roleCode}
                onChange={(e) => setEmpForm({ ...empForm, roleCode: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                {roles.map((r: any) => (
                  <option key={r.id} value={r.code}>
                    {r.code} ({r.name})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="emp-dept" className="text-xs font-medium text-ink">
                Departement
              </label>
              <select
                id="emp-dept"
                value={empForm.departmentId}
                onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="">Selectionner...</option>
                {departments.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={createEmployeeMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Creer le Compte Collaborateur
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={projectOpen}
        onClose={() => setProjectOpen(false)}
        title="Creer un Projet Interne ou Mission"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createProjectMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="prj-name" className="text-xs font-medium text-ink">
              Intitule du projet
            </label>
            <input
              id="prj-name"
              required
              value={projectForm.name}
              onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
              placeholder="Ex: Deploiement Catalogue Digital 2026"
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="prj-dept" className="text-xs font-medium text-ink">
                Departement
              </label>
              <select
                id="prj-dept"
                value={projectForm.departmentId}
                onChange={(e) => setProjectForm({ ...projectForm, departmentId: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="">Transverse</option>
                {departments.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="prj-bud" className="text-xs font-medium text-ink">
                Budget alloue (MAD)
              </label>
              <input
                id="prj-bud"
                type="number"
                min={0}
                value={projectForm.budgetMad}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, budgetMad: Number(e.target.value) })
                }
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={createProjectMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Creer le Projet
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={attendanceOpen}
        onClose={() => setAttendanceOpen(false)}
        title="Enregistrer un Pointage RH"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordAttendanceMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="att-emp" className="text-xs font-medium text-ink">
              Collaborateur
            </label>
            <select
              id="att-emp"
              required
              value={attForm.employeeId}
              onChange={(e) => setAttForm({ ...attForm, employeeId: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner...</option>
              {employees.map((emp: any) => (
                <option key={emp.id} value={emp.id}>
                  {emp.employeeCode} - {emp.user?.firstName} {emp.user?.lastName}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="att-date" className="text-xs font-medium text-ink">
                Date
              </label>
              <input
                id="att-date"
                type="date"
                required
                value={attForm.workDate}
                onChange={(e) => setAttForm({ ...attForm, workDate: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="att-st" className="text-xs font-medium text-ink">
                Statut
              </label>
              <select
                id="att-st"
                value={attForm.status}
                onChange={(e) => setAttForm({ ...attForm, status: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="PRESENT">PRESENT</option>
                <option value="REMOTE">REMOTE</option>
                <option value="MISSION">MISSION</option>
                <option value="LEAVE">LEAVE</option>
                <option value="ABSENT">ABSENT</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={recordAttendanceMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Valider le Pointage
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={approvalOpen}
        onClose={() => setApprovalOpen(false)}
        title="Nouvelle Demande d Approbation Interne"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createApprovalMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="apr-cat" className="text-xs font-medium text-ink">
                Categorie
              </label>
              <select
                id="apr-cat"
                value={aprForm.category}
                onChange={(e) => setAprForm({ ...aprForm, category: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="EXPENSE">Note de frais / Logistique</option>
                <option value="LEAVE">Conges / Absence</option>
                <option value="DISCOUNT">Remise Commerciale Exceptionnelle</option>
                <option value="PROCUREMENT">Achat Materiel Pedagogique</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="apr-amt" className="text-xs font-medium text-ink">
                Montant (MAD)
              </label>
              <input
                id="apr-amt"
                type="number"
                min={0}
                value={aprForm.amountMad}
                onChange={(e) => setAprForm({ ...aprForm, amountMad: Number(e.target.value) })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="apr-title" className="text-xs font-medium text-ink">
              Objet de la demande
            </label>
            <input
              id="apr-title"
              required
              value={aprForm.title}
              onChange={(e) => setAprForm({ ...aprForm, title: e.target.value })}
              placeholder="Ex: Deplacement formateur session Intra Tanger"
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={createApprovalMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Soumettre pour Approbation
          </button>
        </form>
      </ModalDialog>
    </div>
  );
}
