'use client';

import React, { useState } from 'react';
import { ModalDialog, formatMad } from '@/components/ui/primitives';

export interface DraftLineItem {
  programmeId: string;
  description: string;
  quantity: number;
  unitPriceMad: number;
  discountPercent: number;
}

function computeDraftSummary(
  items: DraftLineItem[],
  taxRatePercent: number,
  globalDiscountMad: number,
) {
  const subtotalHt = items.reduce((sum, it) => {
    const line =
      Number(it.quantity || 0) *
      Number(it.unitPriceMad || 0) *
      (1 - Number(it.discountPercent || 0) / 100);
    return sum + line;
  }, 0);
  const netHt = Math.max(0, subtotalHt - Number(globalDiscountMad || 0));
  const taxAmount = (netHt * taxRatePercent) / 100;
  const totalTtc = netHt + taxAmount;
  return { subtotalHt, netHt, taxAmount, totalTtc };
}

export function QuotationComposerModal({
  open,
  onClose,
  customers,
  employees,
  programmes,
  taxes,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  customers: any[];
  employees: any[];
  programmes: any[];
  taxes: any[];
  busy: boolean;
  onSubmit: (payload: any) => void;
}) {
  const [customerId, setCustomerId] = useState('');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [taxConfigId, setTaxConfigId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [csfMention, setCsfMention] = useState(true);
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DraftLineItem[]>([
    {
      programmeId: '',
      description: 'Session de formation Intra-Entreprise (3 jours)',
      quantity: 1,
      unitPriceMad: 18000,
      discountPercent: 0,
    },
  ]);

  const selectedTax =
    taxes.find((t) => t.id === taxConfigId) ||
    taxes.find((t) => t.isDefault) ||
    { ratePercent: 20 };
  const summary = computeDraftSummary(
    items,
    Number(selectedTax.ratePercent ?? 20),
    Number(discountAmount || 0),
  );

  const handleSelectProgramme = (idx: number, progId: string) => {
    const prog = programmes.find((p) => p.id === progId);
    setItems((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              programmeId: progId,
              description: prog
                ? `${prog.reference} - ${prog.title} (${prog.durationDays}j)`
                : row.description,
              unitPriceMad: prog?.priceIntraMad
                ? Number(prog.priceIntraMad)
                : prog?.priceInterMad
                  ? Number(prog.priceInterMad)
                  : row.unitPriceMad,
            }
          : row,
      ),
    );
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      wide
      title="Creer un Devis Commercial / Proposition (MAD)"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({
            customerId,
            assignedEmployeeId: assignedEmployeeId || undefined,
            taxConfigId: taxConfigId || undefined,
            validUntil: validUntil || undefined,
            discountAmount: Number(discountAmount || 0),
            csfMention,
            saveAsDraft,
            notes,
            relatedProgrammeId: items[0]?.programmeId || undefined,
            items: items.map((it) => ({
              programmeId: it.programmeId || undefined,
              description: it.description,
              quantity: Number(it.quantity),
              unitPriceMad: Number(it.unitPriceMad),
              discountPercent: Number(it.discountPercent || 0),
            })),
          });
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="q-cust" className="text-xs font-medium text-ink">
              Client CRM <span aria-hidden="true">*</span>
            </label>
            <select
              id="q-cust"
              required
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner un compte client...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customerCode} - {c.displayName} {c.company?.name ? `(${c.company.name})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="q-emp" className="text-xs font-medium text-ink">
              Collaborateur assigne
            </label>
            <select
              id="q-emp"
              value={assignedEmployeeId}
              onChange={(e) => setAssignedEmployeeId(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Utilisateur courant</option>
              {employees.map((emp) => (
                <option key={emp.userId} value={emp.userId}>
                  {emp.user?.firstName} {emp.user?.lastName} ({emp.employeeCode})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="q-tax" className="text-xs font-medium text-ink">
              Regime TVA Maroc
            </label>
            <select
              id="q-tax"
              value={taxConfigId}
              onChange={(e) => setTaxConfigId(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Regime par defaut (20%)</option>
              {taxes.map((tx) => (
                <option key={tx.id} value={tx.id}>
                  {tx.name} ({Number(tx.ratePercent)}%)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="q-exp" className="text-xs font-medium text-ink">
              Date d&apos;expiration
            </label>
            <input
              id="q-exp"
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="q-disc" className="text-xs font-medium text-ink">
              Remise globale (MAD HT)
            </label>
            <input
              id="q-disc"
              type="number"
              min={0}
              step="0.01"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </div>

          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="inline-flex items-center gap-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={csfMention}
                onChange={(e) => setCsfMention(e.target.checked)}
              />
              Mention eligibilite CSF / OFPPT
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={saveAsDraft}
                onChange={(e) => setSaveAsDraft(e.target.checked)}
              />
              Enregistrer en Brouillon (DRAFT)
            </label>
          </div>
        </div>

        <fieldset className="rounded-panel border border-edge bg-canvas p-3.5 space-y-2.5">
          <legend className="text-xs font-semibold text-ink px-1">
            Lignes de prestations / formations ({items.length})
          </legend>
          {items.map((item, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end border-b border-edge pb-2.5 last:border-b-0"
            >
              <div className="sm:col-span-4 flex flex-col gap-1">
                <label className="text-[11px] text-muted">Programme catalogue (optionnel)</label>
                <select
                  value={item.programmeId}
                  onChange={(e) => handleSelectProgramme(idx, e.target.value)}
                  className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs text-ink"
                >
                  <option value="">Saisie libre / Conseil</option>
                  {programmes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.reference} - {p.title.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-4 flex flex-col gap-1">
                <label className="text-[11px] text-muted">Designation *</label>
                <input
                  required
                  value={item.description}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, description: e.target.value } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs text-ink"
                />
              </div>
              <div className="sm:col-span-1 flex flex-col gap-1">
                <label className="text-[11px] text-muted">Qte</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={item.quantity}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, quantity: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2 py-1.5 font-mono text-xs text-ink"
                />
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-[11px] text-muted">PU HT (MAD)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={item.unitPriceMad}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, unitPriceMad: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2 py-1.5 font-mono text-xs text-ink"
                />
              </div>
              <div className="sm:col-span-1 flex flex-col gap-1">
                <label className="text-[11px] text-muted">Rem.%</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={item.discountPercent}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, discountPercent: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2 py-1.5 font-mono text-xs text-ink"
                />
              </div>
              {items.length > 1 && (
                <div className="sm:col-span-12 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-xs text-muted underline min-h-0 py-0.5"
                  >
                    Supprimer cette ligne
                  </button>
                </div>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setItems((prev) => [
                ...prev,
                {
                  programmeId: '',
                  description: 'Prestation complementaire',
                  quantity: 1,
                  unitPriceMad: 5000,
                  discountPercent: 0,
                },
              ])
            }
            className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink"
          >
            + Ajouter une ligne
          </button>
        </fieldset>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-panel border border-edge bg-elevated p-3.5 text-xs">
          <div className="space-y-0.5 font-mono">
            <div>Sous-total HT : {formatMad(summary.subtotalHt)}</div>
            <div>TVA ({Number(selectedTax.ratePercent ?? 20)}%) : {formatMad(summary.taxAmount)}</div>
          </div>
          <div className="font-mono text-base font-semibold text-ink">
            Total TTC : {formatMad(summary.totalTtc)}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="q-notes" className="text-xs font-medium text-ink">
            Notes commerciales / Conditions particulieres
          </label>
          <textarea
            id="q-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Modalites intra-entreprise, lieu, calendrier previsionnel..."
            className="rounded-control border border-control bg-surface p-2.5 text-xs text-ink"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
        >
          {busy
            ? 'Enregistrement...'
            : saveAsDraft
              ? 'Enregistrer le Devis en Brouillon (DRAFT)'
              : 'Creer le Devis et Soumettre a Approbation'}
        </button>
      </form>
    </ModalDialog>
  );
}

export function InvoiceComposerModal({
  open,
  onClose,
  customers,
  employees,
  programmes,
  sessions,
  taxes,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  customers: any[];
  employees: any[];
  programmes: any[];
  sessions: any[];
  taxes: any[];
  busy: boolean;
  onSubmit: (payload: any) => void;
}) {
  const [customerId, setCustomerId] = useState('');
  const [relatedProgrammeId, setRelatedProgrammeId] = useState('');
  const [relatedSessionId, setRelatedSessionId] = useState('');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState('');
  const [taxConfigId, setTaxConfigId] = useState('');
  const [paymentTermsDays, setPaymentTermsDays] = useState(30);
  const [paymentTerms, setPaymentTerms] = useState('30 jours date de facture');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DraftLineItem[]>([
    {
      programmeId: '',
      description: 'Action de formation professionnelle INNOV MAROC',
      quantity: 1,
      unitPriceMad: 18000,
      discountPercent: 0,
    },
  ]);

  const selectedTax =
    taxes.find((t) => t.id === taxConfigId) ||
    taxes.find((t) => t.isDefault) ||
    { ratePercent: 20 };
  const summary = computeDraftSummary(
    items,
    Number(selectedTax.ratePercent ?? 20),
    Number(discountAmount || 0),
  );

  const handleTermsPreset = (val: string) => {
    const map: Record<string, { days: number; label: string }> = {
      '0': { days: 0, label: 'Comptant a reception de facture' },
      '15': { days: 15, label: '15 jours date de facture' },
      '30': { days: 30, label: '30 jours date de facture' },
      '60': { days: 60, label: '60 jours fin de mois' },
      '90': { days: 90, label: '90 jours - Dossier CSF / OFPPT' },
    };
    const preset = map[val] || map['30'];
    setPaymentTermsDays(preset.days);
    setPaymentTerms(preset.label);
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      wide
      title="Emettre une Facture Commerciale Numerotee (MAD)"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({
            customerId,
            relatedProgrammeId: relatedProgrammeId || items[0]?.programmeId || undefined,
            relatedSessionId: relatedSessionId || undefined,
            assignedEmployeeId: assignedEmployeeId || undefined,
            taxConfigId: taxConfigId || undefined,
            paymentTermsDays,
            paymentTerms,
            discountAmount: Number(discountAmount || 0),
            saveAsDraft,
            notes,
            items: items.map((it) => ({
              programmeId: it.programmeId || relatedProgrammeId || undefined,
              description: it.description,
              quantity: Number(it.quantity),
              unitPriceMad: Number(it.unitPriceMad),
              discountPercent: Number(it.discountPercent || 0),
            })),
          });
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="inv-cust" className="text-xs font-medium text-ink">
              Client CRM <span aria-hidden="true">*</span>
            </label>
            <select
              id="inv-cust"
              required
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner un client...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customerCode} - {c.displayName}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="inv-prog" className="text-xs font-medium text-ink">
              Formation / Service associe
            </label>
            <select
              id="inv-prog"
              value={relatedProgrammeId}
              onChange={(e) => {
                const pid = e.target.value;
                setRelatedProgrammeId(pid);
                const prog = programmes.find((p) => p.id === pid);
                if (prog && items.length === 1) {
                  setItems([
                    {
                      ...items[0],
                      programmeId: pid,
                      description: `${prog.reference} - ${prog.title}`,
                    },
                  ]);
                }
              }}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Prestation de conseil / Sur-mesure</option>
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.reference} - {p.title.slice(0, 46)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="inv-ses" className="text-xs font-medium text-ink">
              Session planifiee (optionnel)
            </label>
            <select
              id="inv-ses"
              value={relatedSessionId}
              onChange={(e) => setRelatedSessionId(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Aucune session specifique</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.reference} ({new Date(s.startDate).toLocaleDateString('fr-MA')})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="inv-terms" className="text-xs font-medium text-ink">
              Conditions de reglement
            </label>
            <select
              id="inv-terms"
              value={String(paymentTermsDays)}
              onChange={(e) => handleTermsPreset(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="0">Comptant a reception (0j)</option>
              <option value="15">15 jours date de facture</option>
              <option value="30">30 jours date de facture</option>
              <option value="60">60 jours fin de mois</option>
              <option value="90">90 jours - Dossier CSF / OFPPT</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="inv-tax" className="text-xs font-medium text-ink">
              Regime TVA Maroc
            </label>
            <select
              id="inv-tax"
              value={taxConfigId}
              onChange={(e) => setTaxConfigId(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">TVA Standard Maroc (20%)</option>
              {taxes.map((tx) => (
                <option key={tx.id} value={tx.id}>
                  {tx.name} ({Number(tx.ratePercent)}%)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="inv-disc" className="text-xs font-medium text-ink">
              Remise globale (MAD HT)
            </label>
            <input
              id="inv-disc"
              type="number"
              min={0}
              step="0.01"
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </div>
        </div>

        <fieldset className="rounded-panel border border-edge bg-canvas p-3.5 space-y-2.5">
          <legend className="text-xs font-semibold text-ink px-1">
            Lignes de facturation ({items.length})
          </legend>
          {items.map((item, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end border-b border-edge pb-2 last:border-b-0"
            >
              <div className="sm:col-span-6 flex flex-col gap-1">
                <label className="text-[11px] text-muted">Designation *</label>
                <input
                  required
                  value={item.description}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, description: e.target.value } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs text-ink"
                />
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-[11px] text-muted">Quantite</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={item.quantity}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, quantity: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-[11px] text-muted">PU HT (MAD)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={item.unitPriceMad}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, unitPriceMad: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-[11px] text-muted">Remise %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={item.discountPercent}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, discountPercent: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="rounded-control border border-control bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setItems((prev) => [
                ...prev,
                {
                  programmeId: '',
                  description: 'Frais pedagogiques / supports',
                  quantity: 1,
                  unitPriceMad: 2500,
                  discountPercent: 0,
                },
              ])
            }
            className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink"
          >
            + Ajouter une ligne
          </button>
        </fieldset>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-edge bg-elevated p-3.5 text-xs">
          <div className="space-y-0.5 font-mono">
            <div>Sous-total HT : {formatMad(summary.subtotalHt)}</div>
            <div>TVA ({Number(selectedTax.ratePercent ?? 20)}%) : {formatMad(summary.taxAmount)}</div>
          </div>
          <div className="font-mono text-base font-semibold text-ink">
            Total Facture TTC : {formatMad(summary.totalTtc)}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={saveAsDraft}
              onChange={(e) => setSaveAsDraft(e.target.checked)}
            />
            Conserver en brouillon non emis (DRAFT)
          </label>
          <select
            aria-label="Collaborateur responsable"
            value={assignedEmployeeId}
            onChange={(e) => setAssignedEmployeeId(e.target.value)}
            className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs text-ink"
          >
            <option value="">Responsable: Utilisateur courant</option>
            {employees.map((emp) => (
              <option key={emp.userId} value={emp.userId}>
                {emp.user?.firstName} {emp.user?.lastName}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
        >
          {busy
            ? 'Emission en cours...'
            : saveAsDraft
              ? 'Enregistrer Brouillon Facture'
              : 'Emettre la Facture Officielle'}
        </button>
      </form>
    </ModalDialog>
  );
}

export function PaymentRecordModal({
  open,
  onClose,
  invoices,
  preselectedInvoice,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  invoices: any[];
  preselectedInvoice: any | null;
  busy: boolean;
  onSubmit: (payload: any) => void;
}) {
  const [invoiceId, setInvoiceId] = useState(preselectedInvoice?.id || '');
  const [amountMad, setAmountMad] = useState(
    preselectedInvoice ? String(preselectedInvoice.balanceDueMad) : '',
  );
  const [paymentMethod, setPaymentMethod] = useState('BANK_TRANSFER');
  const [transactionRef, setTransactionRef] = useState('');
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');

  React.useEffect(() => {
    if (preselectedInvoice) {
      setInvoiceId(preselectedInvoice.id);
      setAmountMad(String(preselectedInvoice.balanceDueMad));
    }
  }, [preselectedInvoice]);

  const openInvoices = invoices.filter(
    (i) => i.invoiceType === 'INVOICE' && Number(i.balanceDueMad) > 0,
  );
  const activeInv =
    preselectedInvoice || openInvoices.find((i) => i.id === invoiceId) || null;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Enregistrer un Reglement Client (File de Verification)"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({
            invoiceId,
            amountMad: Number(amountMad),
            paymentMethod,
            transactionRef: transactionRef || undefined,
            paidAt,
            notes,
          });
        }}
        className="space-y-3.5"
      >
        <p className="rounded-control border border-edge bg-canvas p-2.5 text-xs text-muted">
          Regle de gouvernance : ce reglement sera cree en statut{' '}
          <strong className="text-ink">PENDING_VERIFICATION</strong>. Le solde de la facture ne sera deduit qu&apos;apres verification par un responsable habilite.
        </p>

        <div className="flex flex-col gap-1">
          <label htmlFor="pm-inv" className="text-xs font-medium text-ink">
            Facture concernee <span aria-hidden="true">*</span>
          </label>
          <select
            id="pm-inv"
            required
            value={invoiceId}
            onChange={(e) => {
              const id = e.target.value;
              setInvoiceId(id);
              const found = openInvoices.find((x) => x.id === id);
              if (found) setAmountMad(String(found.balanceDueMad));
            }}
            className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
          >
            <option value="">Selectionner une facture ouverte...</option>
            {openInvoices.map((inv) => (
              <option key={inv.id} value={inv.id}>
                {inv.reference} - {inv.customer?.displayName} (Reste: {formatMad(inv.balanceDueMad)})
              </option>
            ))}
          </select>
        </div>

        {activeInv && (
          <div className="rounded-control border border-edge bg-elevated px-3 py-2 text-xs font-mono flex flex-wrap justify-between gap-2">
            <span>Total TTC: {formatMad(activeInv.totalTtc)}</span>
            <span>Deja verifie: {formatMad(activeInv.paidAmountMad)}</span>
            <span className="font-semibold">Reste du: {formatMad(activeInv.balanceDueMad)}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="pm-amt" className="text-xs font-medium text-ink">
              Montant recu (MAD) <span aria-hidden="true">*</span>
            </label>
            <input
              id="pm-amt"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={amountMad}
              onChange={(e) => setAmountMad(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="pm-method" className="text-xs font-medium text-ink">
              Mode de paiement
            </label>
            <select
              id="pm-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="BANK_TRANSFER">Virement bancaire</option>
              <option value="CHECK">Cheque</option>
              <option value="CARD">Carte bancaire</option>
              <option value="CASH">Especes</option>
              <option value="GATEWAY">Passerelle en ligne</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="pm-ref" className="text-xs font-medium text-ink">
              Reference transaction / N° Cheque
            </label>
            <input
              id="pm-ref"
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder="Ex: VIR-ATTIJARI-88412"
              className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="pm-date" className="text-xs font-medium text-ink">
              Date d&apos;operation
            </label>
            <input
              id="pm-date"
              type="date"
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="pm-notes" className="text-xs font-medium text-ink">
            Observations tresorerie
          </label>
          <input
            id="pm-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Acompte 50% commande intra-entreprise..."
            className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
        >
          {busy ? 'Enregistrement...' : 'Placer en File de Verification'}
        </button>
      </form>
    </ModalDialog>
  );
}

export function ExpenseComposerModal({
  open,
  onClose,
  programmes,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  programmes: any[];
  busy: boolean;
  onSubmit: (payload: any) => void;
}) {
  const [category, setCategory] = useState('TRAINER_FEES');
  const [vendorName, setVendorName] = useState('');
  const [description, setDescription] = useState('');
  const [amountHt, setAmountHt] = useState('');
  const [taxRatePercent, setTaxRatePercent] = useState('20');
  const [status, setStatus] = useState('PAID');
  const [relatedProgrammeId, setRelatedProgrammeId] = useState('');

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Enregistrer une Charge / Depense d'Exploitation (MAD)"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit({
            category,
            vendorName,
            description,
            amountHt: Number(amountHt),
            taxRatePercent: Number(taxRatePercent),
            status,
            relatedProgrammeId: relatedProgrammeId || undefined,
          });
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="exp-cat" className="text-xs font-medium text-ink">
              Categorie de charge
            </label>
            <select
              id="exp-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="TRAINER_FEES">Honoraires Formateurs / Consultants</option>
              <option value="VENUE_CATERING">Location Salles & Pauses Cafe</option>
              <option value="COURSE_MATERIALS">Supports Pedagogiques & Certificats</option>
              <option value="TRAVEL_LOGISTICS">Deplacements & Hebergement</option>
              <option value="MARKETING_ADS">Acquisition & Campagnes</option>
              <option value="SOFTWARE_LICENSES">Licences & Cloud</option>
              <option value="OFFICE_OPERATIONS">Frais Generaux Siege Casablanca</option>
              <option value="TAXES_FEES">Impots & Taxes</option>
              <option value="OTHER">Autre charge</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="exp-vendor" className="text-xs font-medium text-ink">
              Fournisseur / Intervenant <span aria-hidden="true">*</span>
            </label>
            <input
              id="exp-vendor"
              required
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Nom du cabinet formateur ou prestataire"
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="exp-desc" className="text-xs font-medium text-ink">
            Libelle de la depense <span aria-hidden="true">*</span>
          </label>
          <input
            id="exp-desc"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex: Animation session Intra 3 jours Casablanca"
            className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="exp-ht" className="text-xs font-medium text-ink">
              Montant HT (MAD) <span aria-hidden="true">*</span>
            </label>
            <input
              id="exp-ht"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={amountHt}
              onChange={(e) => setAmountHt(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="exp-tva" className="text-xs font-medium text-ink">
              TVA (%)
            </label>
            <input
              id="exp-tva"
              type="number"
              min={0}
              max={100}
              value={taxRatePercent}
              onChange={(e) => setTaxRatePercent(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="exp-st" className="text-xs font-medium text-ink">
              Statut
            </label>
            <select
              id="exp-st"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="PAID">Decaissee (PAID)</option>
              <option value="APPROVED">Approuvee a payer (APPROVED)</option>
              <option value="DRAFT">Brouillon (DRAFT)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="exp-prog" className="text-xs font-medium text-ink">
            Programme rattache (analytique rentabilite)
          </label>
          <select
            id="exp-prog"
            value={relatedProgrammeId}
            onChange={(e) => setRelatedProgrammeId(e.target.value)}
            className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
          >
            <option value="">Charge transverse</option>
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.reference} - {p.title.slice(0, 48)}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
        >
          {busy ? 'Enregistrement...' : 'Enregistrer la Charge'}
        </button>
      </form>
    </ModalDialog>
  );
}
