'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  EnterpriseDataTable,
  KpiMetricCard,
  StatusTag,
  formatMad,
} from '@/components/ui/primitives';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  'http://localhost:4000/api/v1';

type PortalTab =
  | 'company'
  | 'finance'
  | 'training'
  | 'documents'
  | 'appointments'
  | 'support';

async function portalFetch(path: string, token: string, init?: RequestInit) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'x-portal-token': token,
      ...(init?.headers || {}),
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.success === false) {
    throw new Error(json?.error?.message || `Erreur Portail (${res.status})`);
  }
  return json.data;
}

async function portalDownload(path: string, token: string, filename: string) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'x-portal-token': token },
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    throw new Error(errJson?.error?.message || `Telechargement impossible (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function CustomerPortalInner() {
  const searchParams = useSearchParams();
  const queryToken = searchParams.get('token') || '';

  const [tokenInput, setTokenInput] = useState(queryToken);
  const [activeToken, setActiveToken] = useState(queryToken);
  const [portalData, setPortalData] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [tab, setTab] = useState<PortalTab>('company');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});

  const [profileForm, setProfileForm] = useState({
    billingPhone: '',
    billingAddress: '',
    billingEmail: '',
  });

  const [rdvForm, setRdvForm] = useState({
    requestedType: 'TRAINING',
    preferredDate: '',
    message: '',
  });

  const [ticketForm, setTicketForm] = useState({
    category: 'CERTIFICATE',
    subject: '',
    description: '',
  });

  const loadDashboard = async (tok: string) => {
    if (!tok.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const data = await portalFetch('/portal/me', tok.trim());
      setPortalData(data);
      setProfileForm({
        billingPhone: data.customer?.billingPhone || '',
        billingAddress: data.customer?.billingAddress || '',
        billingEmail: data.customer?.billingEmail || '',
      });
    } catch (err) {
      setPortalData(null);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let resolved = queryToken;
    if (typeof window !== 'undefined') {
      const hash = window.location.hash || '';
      if (hash.startsWith('#')) {
        const hashParams = new URLSearchParams(hash.slice(1));
        const hashToken = hashParams.get('token');
        if (hashToken) {
          resolved = hashToken;
        }
      }
      if (resolved) {
        window.history.replaceState(null, '', '/portal');
      }
    }
    if (resolved) {
      setTokenInput(resolved);
      setActiveToken(resolved);
      loadDashboard(resolved);
    }
  }, [queryToken]);

  const handleDownload = async (path: string, filename: string) => {
    try {
      await portalDownload(path, activeToken, filename);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleTicketReply = async (ticketId: string) => {
    const content = (ticketReplies[ticketId] || '').trim();
    if (!content) return;
    try {
      await portalFetch(`/portal/tickets/${ticketId}/messages`, activeToken, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      setTicketReplies((prev) => ({ ...prev, [ticketId]: '' }));
      setFeedback('Reponse ajoutee au ticket support.');
      await loadDashboard(activeToken);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await portalFetch('/portal/me', activeToken, {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      setFeedback('Coordonnees de facturation mises a jour.');
      await loadDashboard(activeToken);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleRdvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await portalFetch('/portal/appointments', activeToken, {
        method: 'POST',
        body: JSON.stringify(rdvForm),
      });
      setRdvForm({ requestedType: 'TRAINING', preferredDate: '', message: '' });
      setFeedback(
        `Demande de rendez-vous ${res.reference} transmise (statut: ${res.status}, en attente de confirmation conseiller).`,
      );
      await loadDashboard(activeToken);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  const handleTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await portalFetch('/portal/tickets', activeToken, {
        method: 'POST',
        body: JSON.stringify(ticketForm),
      });
      setTicketForm({ category: 'CERTIFICATE', subject: '', description: '' });
      setFeedback(`Ticket Support ${res.reference} enregistre.`);
      await loadDashboard(activeToken);
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-edge bg-surface px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-mono text-[11px] font-semibold tracking-wider text-brand uppercase">
            GROUPE INNOV MAROC | ESPACE CLIENT B2B SECURISE
          </div>
          <h1 className="text-lg font-bold text-ink">
            Portail Entreprise : Devis, Factures, Inscriptions, Certificats & Support
          </h1>
        </div>
        {portalData && (
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs text-muted">
              {portalData.customer.customerCode} | {portalData.customer.displayName}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveToken('');
                setPortalData(null);
              }}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink"
            >
              Deconnexion Portail
            </button>
          </div>
        )}
      </header>

      <main className="max-w-6xl mx-auto p-6 space-y-5">
        {!portalData ? (
          <section className="max-w-lg mx-auto rounded-panel border border-edge bg-surface p-6 space-y-4">
            <h2 className="text-base font-semibold text-ink">
              Connexion par Cle d Acces Portail Client
            </h2>
            <p className="text-xs text-muted leading-relaxed">
              Saisissez le jeton personnel transmis par votre conseiller INNOV MAROC (format{' '}
              <code className="font-mono text-ink">im_portal_...</code>). Cet espace est strictement isole par compte entreprise.
            </p>
            {error && (
              <div role="alert" className="rounded-control border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                {error}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setActiveToken(tokenInput.trim());
                loadDashboard(tokenInput.trim());
              }}
              className="space-y-3"
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="portal-token-field" className="text-xs font-medium text-ink">
                  Cle d acces Portail Client
                </label>
                <input
                  id="portal-token-field"
                  type="password"
                  required
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="im_portal_..."
                  className="rounded-control border border-control bg-canvas px-3 py-2 font-mono text-xs text-ink"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
              >
                {loading ? 'Verification en cours...' : 'Acceder a mon Espace Entreprise'}
              </button>
            </form>
          </section>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiMetricCard
                label="Devis & Propositions"
                value={portalData.quotations.length}
                subtext="Offres commerciales B2B"
                onAction={() => setTab('finance')}
              />
              <KpiMetricCard
                label="Factures Emises"
                value={portalData.invoices.length}
                subtext={`${portalData.payments.length} reglement(s) suivi(s)`}
                onAction={() => setTab('finance')}
              />
              <KpiMetricCard
                label="Participants Inscrits"
                value={portalData.registrations.length}
                subtext={`${portalData.certificates.length} certificat(s) delivre(s)`}
                tone="ok"
                onAction={() => setTab('training')}
              />
              <KpiMetricCard
                label="Tickets Support"
                value={portalData.supportTickets.length}
                subtext="Assistance dediee"
                onAction={() => setTab('support')}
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

            <div className="enterprise-tablist" role="tablist" aria-label="Sections Portail Client">
              {(
                [
                  ['company', 'Informations Entreprise'],
                  ['finance', 'Devis, Factures & Paiements'],
                  ['training', 'Inscriptions & Certificats'],
                  ['documents', `Documents (${portalData.documents.length})`],
                  ['appointments', 'Demander un Rendez-vous'],
                  ['support', `Support Client (${portalData.supportTickets.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className="enterprise-tab"
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'company' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <section className="rounded-panel border border-edge bg-surface p-5 space-y-2 text-xs">
                  <h2 className="text-sm font-semibold text-ink">Fiche Entreprise Enregistree</h2>
                  <div>
                    <span className="text-muted">Raison sociale : </span>
                    <strong className="text-ink">{portalData.customer.displayName}</strong>
                  </div>
                  <div>
                    <span className="text-muted">ICE : </span>
                    <span className="font-mono text-ink">
                      {portalData.customer.ice || portalData.company?.ice || 'Non renseigne'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted">Conditions de reglement : </span>
                    <span className="font-mono text-ink">
                      {portalData.customer.paymentTermsDays} jours
                    </span>
                  </div>
                </section>

                <form
                  onSubmit={handleProfileUpdate}
                  className="rounded-panel border border-edge bg-surface p-5 space-y-3"
                >
                  <h2 className="text-sm font-semibold text-ink">
                    Mettre a jour les coordonnees autorisees
                  </h2>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ptl-bemail" className="text-xs font-medium text-ink">
                      Email facturation
                    </label>
                    <input
                      id="ptl-bemail"
                      type="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={profileForm.billingEmail}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, billingEmail: e.target.value })
                      }
                      className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ptl-bphone" className="text-xs font-medium text-ink">
                      Telephone facturation
                    </label>
                    <input
                      id="ptl-bphone"
                      value={profileForm.billingPhone}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, billingPhone: e.target.value })
                      }
                      className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ptl-baddr" className="text-xs font-medium text-ink">
                      Adresse de facturation
                    </label>
                    <input
                      id="ptl-baddr"
                      value={profileForm.billingAddress}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, billingAddress: e.target.value })
                      }
                      className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
                  >
                    Enregistrer les modifications
                  </button>
                </form>
              </div>
            )}

            {tab === 'finance' && (
              <div className="space-y-4">
                <EnterpriseDataTable
                  caption="Vos devis et propositions commerciales"
                  rows={portalData.quotations}
                  columns={[
                    {
                      key: 'reference',
                      header: 'Reference Devis',
                      sortable: true,
                      render: (q: any) => (
                        <span className="font-mono text-xs font-semibold text-ink">
                          {q.reference}
                        </span>
                      ),
                    },
                    {
                      key: 'totalTtc',
                      header: 'Total TTC',
                      sortable: true,
                      sortType: 'number',
                      render: (q: any) => (
                        <span className="font-mono text-xs text-ink">{formatMad(q.totalTtc)}</span>
                      ),
                    },
                    {
                      key: 'status',
                      header: 'Statut',
                      render: (q: any) => <StatusTag tone="brand" label={q.status} />,
                    },
                    {
                      key: 'pdf',
                      header: 'Document',
                      render: (q: any) => (
                        <button
                          type="button"
                          onClick={() =>
                            handleDownload(`/portal/quotations/${q.id}/pdf`, `${q.reference || 'devis'}.pdf`)
                          }
                          className="rounded-control border border-control bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-elevated"
                        >
                          Devis PDF
                        </button>
                      ),
                    },
                  ]}
                />

                <EnterpriseDataTable
                  caption="Vos factures et soldes"
                  rows={portalData.invoices}
                  columns={[
                    {
                      key: 'reference',
                      header: 'Facture',
                      sortable: true,
                      render: (inv: any) => (
                        <span className="font-mono text-xs font-semibold text-ink">
                          {inv.reference}
                        </span>
                      ),
                    },
                    {
                      key: 'totalTtc',
                      header: 'Total TTC',
                      render: (inv: any) => (
                        <span className="font-mono text-xs text-ink">
                          {formatMad(inv.totalTtc)}
                        </span>
                      ),
                    },
                    {
                      key: 'balanceDueMad',
                      header: 'Reste a payer',
                      render: (inv: any) => (
                        <span className="font-mono text-xs font-semibold text-ink">
                          {formatMad(inv.balanceDueMad)}
                        </span>
                      ),
                    },
                    {
                      key: 'status',
                      header: 'Statut',
                      render: (inv: any) => (
                        <StatusTag
                          tone={inv.status === 'PAID' ? 'ok' : 'warn'}
                          label={inv.status}
                        />
                      ),
                    },
                    {
                      key: 'pdf',
                      header: 'Document',
                      render: (inv: any) => (
                        <button
                          type="button"
                          onClick={() =>
                            handleDownload(`/portal/invoices/${inv.id}/pdf`, `${inv.reference || 'facture'}.pdf`)
                          }
                          className="rounded-control border border-control bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-elevated"
                        >
                          Facture PDF
                        </button>
                      ),
                    },
                  ]}
                />

                <EnterpriseDataTable
                  caption="Vos reglements et recus"
                  rows={portalData.payments || []}
                  columns={[
                    {
                      key: 'reference',
                      header: 'Reglement',
                      render: (p: any) => (
                        <span className="font-mono text-xs font-semibold text-ink">
                          {p.reference}
                        </span>
                      ),
                    },
                    {
                      key: 'amountMad',
                      header: 'Montant',
                      render: (p: any) => (
                        <span className="font-mono text-xs text-ink">
                          {formatMad(p.amountMad)}
                        </span>
                      ),
                    },
                    {
                      key: 'verificationStatus',
                      header: 'Statut',
                      render: (p: any) => (
                        <StatusTag
                          tone={p.verificationStatus === 'VERIFIED' ? 'ok' : 'warn'}
                          label={p.verificationStatus || p.paymentMethod || 'ENREGISTRE'}
                        />
                      ),
                    },
                    {
                      key: 'receipt',
                      header: 'Recu',
                      render: (p: any) => (
                        <button
                          type="button"
                          onClick={() =>
                            handleDownload(
                              `/portal/payments/${p.id}/receipt-pdf`,
                              `${p.reference || 'recu'}.pdf`,
                            )
                          }
                          className="rounded-control border border-control bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-elevated"
                        >
                          Recu PDF
                        </button>
                      ),
                    },
                  ]}
                />
              </div>
            )}

            {tab === 'training' && (
              <EnterpriseDataTable
                caption="Collaborateurs inscrits et certificats"
                rows={portalData.registrations}
                columns={[
                  {
                    key: 'reference',
                    header: 'Inscription',
                    render: (r: any) => (
                      <span className="font-mono text-xs font-semibold text-ink">
                        {r.reference}
                      </span>
                    ),
                  },
                  {
                    key: 'participant',
                    header: 'Collaborateur',
                    render: (r: any) => (
                      <span className="text-xs text-ink">
                        {r.participant?.firstName} {r.participant?.lastName}
                      </span>
                    ),
                  },
                  {
                    key: 'programme',
                    header: 'Formation',
                    render: (r: any) => (
                      <span className="text-xs text-ink">
                        {r.session?.programme?.title} ({r.session?.reference})
                      </span>
                    ),
                  },
                  {
                    key: 'certificate',
                    header: 'Certificat',
                    render: (r: any) =>
                      r.certificate ? (
                        <div className="flex items-center gap-2">
                          <StatusTag tone="ok" label={r.certificate.certificateNumber} />
                          <button
                            type="button"
                            onClick={() =>
                              handleDownload(
                                `/portal/certificates/${r.certificate.id}/pdf`,
                                `${r.certificate.certificateNumber || 'certificat'}.pdf`,
                              )
                            }
                            className="rounded-control border border-control bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-elevated"
                          >
                            PDF
                          </button>
                        </div>
                      ) : (
                        <StatusTag tone="neutral" label={r.status} />
                      ),
                  },
                ]}
              />
            )}

            {tab === 'documents' && (
              <EnterpriseDataTable
                caption="Documents contractuels et pedagogiques partages"
                rows={portalData.documents}
                columns={[
                  {
                    key: 'title',
                    header: 'Document',
                    render: (d: any) => (
                      <span className="text-xs font-semibold text-ink">{d.title}</span>
                    ),
                  },
                  {
                    key: 'category',
                    header: 'Categorie',
                    render: (d: any) => <StatusTag tone="brand" label={d.category} />,
                  },
                  {
                    key: 'filename',
                    header: 'Fichier',
                    render: (d: any) => <span className="font-mono text-xs text-muted">{d.filename}</span>,
                  },
                  {
                    key: 'download',
                    header: 'Action',
                    render: (d: any) => (
                      <button
                        type="button"
                        onClick={() =>
                          handleDownload(
                            `/portal/documents/${d.id}/download`,
                            d.filename || d.title || 'document',
                          )
                        }
                        className="rounded-control border border-control bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-elevated"
                      >
                        Telecharger
                      </button>
                    ),
                  },
                ]}
              />
            )}

            {tab === 'appointments' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form
                  onSubmit={handleRdvSubmit}
                  className="rounded-panel border border-edge bg-surface p-5 space-y-3"
                >
                  <h2 className="text-sm font-semibold text-ink">
                    Demander un Rendez-vous Pedagogique ou Conseil
                  </h2>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="prdv-type" className="text-xs font-medium text-ink">
                      Objet
                    </label>
                    <select
                      id="prdv-type"
                      value={rdvForm.requestedType}
                      onChange={(e) => setRdvForm({ ...rdvForm, requestedType: e.target.value })}
                      className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                    >
                      <option value="TRAINING">Formation Intra / Inter / CSF</option>
                      <option value="CONSULTING">Conseil & Accompagnement GIAC</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="prdv-date" className="text-xs font-medium text-ink">
                      Date souhaitee
                    </label>
                    <input
                      id="prdv-date"
                      type="date"
                      value={rdvForm.preferredDate}
                      onChange={(e) => setRdvForm({ ...rdvForm, preferredDate: e.target.value })}
                      className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="prdv-msg" className="text-xs font-medium text-ink">
                      Votre besoin
                    </label>
                    <textarea
                      id="prdv-msg"
                      rows={3}
                      required
                      value={rdvForm.message}
                      onChange={(e) => setRdvForm({ ...rdvForm, message: e.target.value })}
                      className="rounded-control border border-control bg-canvas p-2 text-xs text-ink"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
                  >
                    Envoyer la demande de RDV
                  </button>
                </form>

                <EnterpriseDataTable
                  caption="Historique de vos demandes de rendez-vous"
                  rows={portalData.appointments}
                  columns={[
                    {
                      key: 'reference',
                      header: 'Reference',
                      render: (a: any) => (
                        <span className="font-mono text-xs font-semibold text-ink">
                          {a.reference}
                        </span>
                      ),
                    },
                    {
                      key: 'requestedType',
                      header: 'Type',
                      render: (a: any) => <span className="text-xs text-ink">{a.requestedType}</span>,
                    },
                    {
                      key: 'status',
                      header: 'Statut',
                      render: (a: any) => <StatusTag tone="brand" label={a.status} />,
                    },
                  ]}
                />
              </div>
            )}

            {tab === 'support' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form
                  onSubmit={handleTicketSubmit}
                  className="rounded-panel border border-edge bg-surface p-5 space-y-3"
                >
                  <h2 className="text-sm font-semibold text-ink">Soumettre un Ticket Support</h2>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ptkt-cat" className="text-xs font-medium text-ink">
                      Categorie
                    </label>
                    <select
                      id="ptkt-cat"
                      value={ticketForm.category}
                      onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}
                      className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                    >
                      <option value="CERTIFICATE">Attestations & Certificats</option>
                      <option value="TRAINING_ACCESS">Convocation & Acces Session</option>
                      <option value="BILLING_CSF">Facturation & Dossier CSF/OFPPT</option>
                      <option value="GENERAL">Autre demande</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ptkt-subj" className="text-xs font-medium text-ink">
                      Sujet
                    </label>
                    <input
                      id="ptkt-subj"
                      required
                      value={ticketForm.subject}
                      onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                      className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="ptkt-desc" className="text-xs font-medium text-ink">
                      Message
                    </label>
                    <textarea
                      id="ptkt-desc"
                      rows={3}
                      required
                      value={ticketForm.description}
                      onChange={(e) =>
                        setTicketForm({ ...ticketForm, description: e.target.value })
                      }
                      className="rounded-control border border-control bg-canvas p-2 text-xs text-ink"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
                  >
                    Envoyer au Support Client
                  </button>
                </form>

                <EnterpriseDataTable
                  caption="Vos tickets support"
                  rows={portalData.supportTickets}
                  columns={[
                    {
                      key: 'reference',
                      header: 'Ticket',
                      render: (t: any) => (
                        <span className="font-mono text-xs font-semibold text-ink">
                          {t.reference}
                        </span>
                      ),
                    },
                    {
                      key: 'subject',
                      header: 'Sujet & messages',
                      render: (t: any) => (
                        <div className="space-y-1.5">
                          <span className="text-xs font-medium text-ink block">{t.subject}</span>
                          {t.description && (
                            <p className="text-[11px] text-muted m-0">{t.description}</p>
                          )}
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={ticketReplies[t.id] || ''}
                              onChange={(e) =>
                                setTicketReplies((prev) => ({ ...prev, [t.id]: e.target.value }))
                              }
                              placeholder="Repondre sur ce ticket..."
                              className="flex-1 rounded-control border border-control bg-canvas px-2 py-1 text-[11px] text-ink"
                            />
                            <button
                              type="button"
                              onClick={() => handleTicketReply(t.id)}
                              disabled={!(ticketReplies[t.id] || '').trim()}
                              className="rounded-control border border-control bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-elevated disabled:opacity-50"
                            >
                              Envoyer
                            </button>
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: 'status',
                      header: 'Statut',
                      render: (t: any) => <StatusTag tone="brand" label={t.status} />,
                    },
                  ]}
                />
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function CustomerPortalPage() {
  return (
    <Suspense fallback={<progress className="w-full" />}>
      <CustomerPortalInner />
    </Suspense>
  );
}
