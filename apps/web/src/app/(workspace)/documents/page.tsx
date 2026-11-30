'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, downloadAuthenticatedBlob } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  DataStateView,
  EnterpriseDataTable,
  KpiMetricCard,
  ModalDialog,
  PageHeader,
  StatusTag,
  formatMad,
} from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/overlays';

type DocsTab = 'documents' | 'contracts';

export default function DocumentsAndContractsEnterprisePage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasPermission } = useAuth();

  const canReadContracts = hasPermission('contracts:read');
  const canWriteContracts = hasPermission('contracts:write');
  const canWriteDocs = hasPermission('documents:write');
  const canReadCrm = hasPermission('crm:read');

  const paramTab = searchParams.get('tab') as DocsTab | null;
  const [tab, setTab] = useState<DocsTab>(
    paramTab === 'contracts' && canReadContracts ? 'contracts' : 'documents',
  );

  useEffect(() => {
    const next: DocsTab =
      paramTab === 'contracts' && canReadContracts ? 'contracts' : 'documents';
    if (next !== tab) setTab(next);
  }, [paramTab, tab, canReadContracts]);

  const switchTab = (next: DocsTab) => {
    setTab(next);
    router.replace(next === 'documents' ? '/documents' : `/documents?tab=${next}`, {
      scroll: false,
    });
  };

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [contractOpen, setContractOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('TRAINING_PROGRAMME');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<{ id: string; title: string } | null>(
    null,
  );

  const [contractForm, setContractForm] = useState({
    customerId: '',
    contractType: 'CORPORATE_TRAINING',
    title: '',
    valueHtMad: 35000,
    taxRatePercent: 20,
    endDate: '',
  });

  const docsQuery = useQuery({
    queryKey: ['documents-list'],
    queryFn: () => apiFetch<any[]>('/documents'),
  });

  const contractsQuery = useQuery({
    queryKey: ['contracts-list'],
    queryFn: () => apiFetch<any[]>('/documents/contracts'),
    enabled: canReadContracts,
  });

  const customersQuery = useQuery({
    queryKey: ['crm-customers-contracts-select'],
    queryFn: () => apiFetch<any[]>('/crm/customers?page=1&pageSize=100'),
    enabled: contractOpen && canReadCrm,
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error('Selectionnez un fichier valide');
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('title', title || selectedFile.name);
      fd.append('category', category);
      return apiFetch('/documents/upload', { method: 'POST', body: fd });
    },
    onSuccess: (res) => {
      setUploadOpen(false);
      setSelectedFile(null);
      setTitle('');
      setFeedback(`Document "${res.data.title}" archive avec empreinte SHA-256 verifiee.`);
      queryClient.invalidateQueries({ queryKey: ['documents-list'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createContractMutation = useMutation({
    mutationFn: () =>
      apiFetch('/documents/contracts', {
        method: 'POST',
        body: JSON.stringify({
          customerId: contractForm.customerId,
          contractType: contractForm.contractType,
          title: contractForm.title,
          valueHtMad: Number(contractForm.valueHtMad),
          taxRatePercent: Number(contractForm.taxRatePercent),
          endDate: contractForm.endDate || undefined,
        }),
      }),
    onSuccess: (res) => {
      setContractOpen(false);
      setContractForm({
        customerId: '',
        contractType: 'CORPORATE_TRAINING',
        title: '',
        valueHtMad: 35000,
        taxRatePercent: 20,
        endDate: '',
      });
      setFeedback(`Contrat ${res.data.reference} cree et rattache au dossier Client 360.`);
      queryClient.invalidateQueries({ queryKey: ['contracts-list'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const signContractMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/documents/contracts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ACTIVE', signedByName: 'Direction Cliente & INNOV MAROC' }),
      }),
    onSuccess: () => {
      setFeedback('Contrat marque comme SIGNE et ACTIF.');
      queryClient.invalidateQueries({ queryKey: ['contracts-list'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setFeedback('Document archive.');
      queryClient.invalidateQueries({ queryKey: ['documents-list'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const docs = docsQuery.data?.data || [];
  const contracts = contractsQuery.data?.data || [];
  const customers = customersQuery.data?.data || [];

  const filteredDocs = docs.filter((d: any) => {
    if (catFilter && d.category !== catFilter) return false;
    if (
      search &&
      !d.title.toLowerCase().includes(search.toLowerCase()) &&
      !d.filename.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Documents & Contracts"
        description="Coffre-fort documentaire SHA-256, versionnage, conventions tripartites CSF/OFPPT et contrats cadres B2B."
        actions={
          <div className="flex flex-wrap gap-2">
            {canWriteDocs && (
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
              >
                + Televerser un Document
              </button>
            )}
            {canWriteContracts && (
              <button
                type="button"
                onClick={() => setContractOpen(true)}
                className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
              >
                + Nouveau Contrat B2B / CSF
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiMetricCard
          label="Documents Archives"
          value={docs.length}
          subtext="Coffre-fort SHA-256 actif"
          onAction={() => switchTab('documents')}
        />
        {canReadContracts && (
          <KpiMetricCard
            label="Contrats & Conventions"
            value={contracts.length}
            subtext={`${contracts.filter((c: any) => c.status === 'ACTIVE').length} contrat(s) actif(s)`}
            tone="ok"
            onAction={() => switchTab('contracts')}
          />
        )}
        <KpiMetricCard
          label="Isolation RBAC"
          value="Stricte"
          subtext="Pieces financieres et internes cloisonnees"
          tone="brand"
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

      <div className="enterprise-tablist" role="tablist" aria-label="Documents et Contrats">
        {(
          [
            ['documents', `Coffre-Fort Documents (${docs.length})`],
            ...(canReadContracts
              ? ([['contracts', `Contrats & Conventions CSF (${contracts.length})`]] as const)
              : []),
          ] as ReadonlyArray<readonly [DocsTab, string]>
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

      {tab === 'documents' && (
        <>
          <div className="flex flex-wrap gap-2 rounded-panel border border-edge bg-surface p-3">
            <input
              type="search"
              aria-label="Rechercher un document"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher par titre ou nom de fichier..."
              className="flex-1 min-w-[220px] rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
            />
            <select
              aria-label="Filtrer par categorie"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="rounded-control border border-control bg-canvas px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="">Toutes categories</option>
              <option value="TRAINING_PROGRAMME">TRAINING_PROGRAMME</option>
              <option value="CUSTOMER_DOC">CUSTOMER_DOC</option>
              <option value="QUOTATION_PDF">QUOTATION_PDF</option>
              <option value="INVOICE_PDF">INVOICE_PDF</option>
              <option value="CERTIFICATE">CERTIFICATE</option>
              <option value="ATTENDANCE_SHEET">ATTENDANCE_SHEET</option>
              <option value="CONTRACT">CONTRACT</option>
              <option value="INTERNAL">INTERNAL</option>
            </select>
          </div>

          <DataStateView
            loading={docsQuery.isLoading}
            error={docsQuery.error as Error | null}
            empty={filteredDocs.length === 0}
            emptyTitle="Aucun document dans ce perimetre"
            emptyDescription="Televersez vos fiches programmes PDF, conventions CSF, feuilles d emargement ou contrats."
            emptyActionLabel="+ Televerser un Fichier"
            onEmptyAction={() => setUploadOpen(true)}
          >
            <EnterpriseDataTable
              caption="Documents archives"
              rows={filteredDocs}
              columns={[
                {
                  key: 'title',
                  header: 'Titre & Fichier',
                  sortable: true,
                  render: (doc: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">{doc.title}</div>
                      <div className="text-muted">{doc.filename}</div>
                    </div>
                  ),
                },
                {
                  key: 'category',
                  header: 'Categorie',
                  sortable: true,
                  render: (doc: any) => <StatusTag tone="brand" label={doc.category} />,
                },
                {
                  key: 'sizeBytes',
                  header: 'Version / Taille',
                  sortable: true,
                  sortType: 'number',
                  render: (doc: any) => (
                    <span className="font-mono text-xs text-ink">
                      v{doc.version} ({Math.ceil(doc.sizeBytes / 1024)} Ko)
                    </span>
                  ),
                },
                {
                  key: 'sha256Hash',
                  header: 'Empreinte SHA-256',
                  render: (doc: any) => (
                    <span className="font-mono text-xs text-muted">
                      {doc.sha256Hash.slice(0, 16)}...
                    </span>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  hideable: false,
                  render: (doc: any) => (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthenticatedBlob(`/documents/${doc.id}/download`, doc.filename).catch(
                            (err) => setFeedback((err as Error).message),
                          )
                        }
                        className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                      >
                        Telecharger
                      </button>
                      {canWriteDocs && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDoc({ id: doc.id, title: doc.title })}
                          className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                        >
                          Archiver
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
          </DataStateView>
        </>
      )}

      {tab === 'contracts' && (
        <DataStateView
          loading={contractsQuery.isLoading}
          error={contractsQuery.error as Error | null}
          empty={contracts.length === 0}
          emptyTitle="Aucun contrat ou convention enregistre"
          emptyDescription="Creez une convention Intra-entreprise, un contrat tripartite CSF/OFPPT ou un accord cadre."
          emptyActionLabel="+ Creer un Contrat"
          onEmptyAction={() => setContractOpen(true)}
        >
          <EnterpriseDataTable
            caption="Contrats clients et conventions CSF"
            rows={contracts}
            columns={[
              {
                key: 'reference',
                header: 'Reference',
                sortable: true,
                render: (c: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">{c.reference}</span>
                ),
              },
              {
                key: 'title',
                header: 'Client & Objet',
                sortable: true,
                render: (c: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{c.title}</div>
                    <div className="text-muted">
                      {c.customer?.displayName} ({c.contractType})
                    </div>
                  </div>
                ),
              },
              {
                key: 'totalTtcMad',
                header: 'Montant TTC',
                sortable: true,
                sortType: 'number',
                render: (c: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {formatMad(c.totalTtcMad)}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                render: (c: any) => (
                  <StatusTag
                    tone={c.status === 'ACTIVE' ? 'ok' : c.status === 'DRAFT' ? 'warn' : 'brand'}
                    label={c.status}
                  />
                ),
              },
              {
                key: 'actions',
                header: 'Action',
                hideable: false,
                render: (c: any) =>
                  c.status === 'DRAFT' || c.status === 'PENDING_SIGNATURE' ? (
                    <button
                      type="button"
                      onClick={() => signContractMutation.mutate(c.id)}
                      className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                    >
                      Valider Signature
                    </button>
                  ) : (
                    <span className="font-mono text-xs text-muted">
                      {c.signedAt ? new Date(c.signedAt).toISOString().slice(0, 10) : 'Signe'}
                    </span>
                  ),
              },
            ]}
          />
        </DataStateView>
      )}

      <ModalDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Televerser un Document Metier"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            uploadMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="doc-title" className="text-xs font-medium text-ink">
              Titre du document
            </label>
            <input
              id="doc-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Convention CSF Atlas Industrie"
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="doc-cat" className="text-xs font-medium text-ink">
              Categorie
            </label>
            <select
              id="doc-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="TRAINING_PROGRAMME">TRAINING_PROGRAMME</option>
              <option value="CUSTOMER_DOC">CUSTOMER_DOC</option>
              <option value="QUOTATION_PDF">QUOTATION_PDF</option>
              <option value="INVOICE_PDF">INVOICE_PDF</option>
              <option value="CERTIFICATE">CERTIFICATE</option>
              <option value="ATTENDANCE_SHEET">ATTENDANCE_SHEET</option>
              <option value="CONTRACT">CONTRACT</option>
              <option value="INTERNAL">INTERNAL</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="doc-file" className="text-xs font-medium text-ink">
              Fichier (PDF, CSV, TXT, PNG, JPG, DOCX, XLSX - max 15 Mo)
            </label>
            <input
              id="doc-file"
              type="file"
              required
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="rounded-control border border-control bg-surface p-2 text-xs text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={uploadMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Televerser et Verifier SHA-256
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={contractOpen}
        onClose={() => setContractOpen(false)}
        title="Nouveau Contrat Entreprise ou Convention CSF"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createContractMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="ctr-cust" className="text-xs font-medium text-ink">
              Client B2B
            </label>
            <select
              id="ctr-cust"
              required
              value={contractForm.customerId}
              onChange={(e) => setContractForm({ ...contractForm, customerId: e.target.value })}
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
            <label htmlFor="ctr-type" className="text-xs font-medium text-ink">
              Type de contrat
            </label>
            <select
              id="ctr-type"
              value={contractForm.contractType}
              onChange={(e) => setContractForm({ ...contractForm, contractType: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="CORPORATE_TRAINING">Convention Formation Intra-Entreprise</option>
              <option value="CSF_TRIPARTITE">Contrat Tripartite CSF / OFPPT</option>
              <option value="ANNUAL_FRAMEWORK">Contrat Cadre Annuel</option>
              <option value="CONSULTING">Mission de Conseil / GIAC</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="ctr-title" className="text-xs font-medium text-ink">
              Intitule du contrat
            </label>
            <input
              id="ctr-title"
              required
              value={contractForm.title}
              onChange={(e) => setContractForm({ ...contractForm, title: e.target.value })}
              placeholder="Ex: Convention Annuelle Formations Achats & Logistique 2026"
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="ctr-val" className="text-xs font-medium text-ink">
                Montant HT (MAD)
              </label>
              <input
                id="ctr-val"
                type="number"
                min={0}
                value={contractForm.valueHtMad}
                onChange={(e) =>
                  setContractForm({ ...contractForm, valueHtMad: Number(e.target.value) })
                }
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ctr-tva" className="text-xs font-medium text-ink">
                TVA (%)
              </label>
              <input
                id="ctr-tva"
                type="number"
                min={0}
                max={30}
                value={contractForm.taxRatePercent}
                onChange={(e) =>
                  setContractForm({ ...contractForm, taxRatePercent: Number(e.target.value) })
                }
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={createContractMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Creer le Contrat
          </button>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmDeleteDoc)}
        onClose={() => setConfirmDeleteDoc(null)}
        title="Archiver ce document ?"
        description={`Le document "${confirmDeleteDoc?.title || ''}" sera archive et retire des listes actives (journalise dans AuditLog).`}
        confirmLabel="Archiver definitivement"
        destructive
        busy={deleteMutation.isPending}
        onConfirm={() => {
          if (!confirmDeleteDoc) return;
          deleteMutation.mutate(confirmDeleteDoc.id);
          setConfirmDeleteDoc(null);
        }}
      />
    </div>
  );
}
