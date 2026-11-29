'use client';

import React, { useState } from 'react';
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

const KNOWLEDGE_SECTIONS = [
  'COMPANY_INFO',
  'BUSINESS_RULES',
  'COMMUNICATION_STYLE',
  'TRAINING_KNOWLEDGE',
  'SALES_INSTRUCTIONS',
  'EMAIL_INSTRUCTIONS',
  'WHATSAPP_INSTRUCTIONS',
  'ESCALATION_RULES',
] as const;

export default function KnowledgeBaseWorkspacePage() {
  const queryClient = useQueryClient();
  const [sectionFilter, setSectionFilter] = useState('');
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [docForm, setDocForm] = useState({
    slug: '',
    section: 'BUSINESS_RULES',
    title: '',
    content: '',
    tagsText: 'csf, ofppt, b2b',
    isVerified: true,
    isActive: true,
  });

  const knowledgeQuery = useQuery({
    queryKey: ['ai-knowledge-docs', sectionFilter],
    queryFn: () =>
      apiFetch<any[]>(
        `/ai/knowledge${sectionFilter ? `?section=${encodeURIComponent(sectionFilter)}` : ''}`,
      ),
  });

  const upsertMutation = useMutation({
    mutationFn: () =>
      apiFetch('/ai/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          slug: docForm.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          section: docForm.section,
          title: docForm.title,
          content: docForm.content,
          tags: docForm.tagsText
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          isVerified: docForm.isVerified,
          isActive: docForm.isActive,
        }),
      }),
    onSuccess: (res) => {
      setEditorOpen(false);
      setFeedback(`Article "${res.data.title}" (v${res.data.version}) publie dans la Base de Connaissances IA.`);
      queryClient.invalidateQueries({ queryKey: ['ai-knowledge-docs'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const docs = knowledgeQuery.data?.data || [];
  const filtered = docs.filter((d: any) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      d.title.toLowerCase().includes(q) ||
      d.content.toLowerCase().includes(q) ||
      d.slug.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Knowledge Base"
        description="Bibliotheque documentaire verifiee INNOV MAROC partagee par les agents IA : identifiants legaux, regles CSF/OFPPT, ton editorial et escalades."
        actions={
          <button
            type="button"
            onClick={() => {
              setDocForm({
                slug: '',
                section: 'BUSINESS_RULES',
                title: '',
                content: '',
                tagsText: 'csf, ofppt',
                isVerified: true,
                isActive: true,
              });
              setEditorOpen(true);
            }}
            className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
          >
            + Ajouter / Mettre a jour une Regle
          </button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiMetricCard
          label="Articles Verifies"
          value={docs.filter((d: any) => d.isVerified).length}
          subtext={`Sur ${docs.length} documents`}
          tone="ok"
        />
        <KpiMetricCard
          label="Sections Couvertes"
          value={`${KNOWLEDGE_SECTIONS.length} domaines`}
          subtext="Ventes, Formation, Email, WhatsApp"
          tone="brand"
        />
        <KpiMetricCard
          label="Zero Hallucination"
          value="Ancrage Strict"
          subtext="Seuls les articles verifies alimentent l IA"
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
            className="text-muted underline"
          >
            Fermer
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 rounded-panel border border-edge bg-surface p-3">
        <input
          type="search"
          aria-label="Rechercher dans la base de connaissances"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher une politique CSF, regle tarifaire, consigne..."
          className="flex-1 min-w-[220px] rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
        />
        <select
          aria-label="Filtrer par section"
          value={sectionFilter}
          onChange={(e) => setSectionFilter(e.target.value)}
          className="rounded-control border border-control bg-canvas px-2.5 py-1.5 text-xs text-ink"
        >
          <option value="">Toutes les sections (8)</option>
          {KNOWLEDGE_SECTIONS.map((sec) => (
            <option key={sec} value={sec}>
              {sec}
            </option>
          ))}
        </select>
      </div>

      <DataStateView
        loading={knowledgeQuery.isLoading}
        error={knowledgeQuery.error as Error | null}
        empty={filtered.length === 0}
        emptyTitle="Aucun document dans cette section"
        emptyDescription="Ajoutez une politique ou consigne verifiee pour guider les agents IA."
        emptyActionLabel="+ Nouvel Article"
        onEmptyAction={() => setEditorOpen(true)}
      >
        <EnterpriseDataTable
          caption="Documents de la base de connaissances INNOV MAROC"
          rows={filtered}
          columns={[
            {
              key: 'section',
              header: 'Section',
              sortable: true,
              render: (d: any) => <StatusTag tone="brand" label={d.section} />,
            },
            {
              key: 'title',
              header: 'Intitule & Extrait',
              sortable: true,
              render: (d: any) => (
                <div className="text-xs max-w-xl">
                  <div className="font-semibold text-ink">{d.title}</div>
                  <div className="text-muted line-clamp-2">{d.content}</div>
                </div>
              ),
            },
            {
              key: 'version',
              header: 'Version',
              render: (d: any) => (
                <span className="font-mono text-xs text-ink">v{d.version}</span>
              ),
            },
            {
              key: 'status',
              header: 'Statut',
              render: (d: any) => (
                <StatusTag
                  tone={d.isVerified && d.isActive ? 'ok' : 'warn'}
                  label={d.isVerified && d.isActive ? 'VERIFIE' : 'BROUILLON'}
                />
              ),
            },
            {
              key: 'edit',
              header: 'Action',
              hideable: false,
              render: (d: any) => (
                <button
                  type="button"
                  onClick={() => {
                    setDocForm({
                      slug: d.slug,
                      section: d.section,
                      title: d.title,
                      content: d.content,
                      tagsText: Array.isArray(d.tagsJson) ? d.tagsJson.join(', ') : '',
                      isVerified: d.isVerified,
                      isActive: d.isActive,
                    });
                    setEditorOpen(true);
                  }}
                  className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                >
                  Editer
                </button>
              ),
            },
          ]}
        />
      </DataStateView>

      <ModalDialog
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title="Editer un Document de Connaissance Verifie"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            upsertMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="kb-slug" className="text-xs font-medium text-ink">
                Identifiant Slug
              </label>
              <input
                id="kb-slug"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={docForm.slug}
                onChange={(e) => setDocForm({ ...docForm, slug: e.target.value })}
                placeholder="politique-csf-ofppt-2026"
                className="rounded-control border border-control bg-surface px-3 py-1.5 font-mono text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="kb-sec" className="text-xs font-medium text-ink">
                Section
              </label>
              <select
                id="kb-sec"
                value={docForm.section}
                onChange={(e) => setDocForm({ ...docForm, section: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs text-ink"
              >
                {KNOWLEDGE_SECTIONS.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="kb-title" className="text-xs font-medium text-ink">
              Titre officiel
            </label>
            <input
              id="kb-title"
              required
              value={docForm.title}
              onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="kb-content" className="text-xs font-medium text-ink">
              Contenu de reference
            </label>
            <textarea
              id="kb-content"
              rows={5}
              required
              value={docForm.content}
              onChange={(e) => setDocForm({ ...docForm, content: e.target.value })}
              className="rounded-control border border-control bg-surface p-2 text-xs text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={upsertMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Enregistrer et Versionner
          </button>
        </form>
      </ModalDialog>
    </div>
  );
}
