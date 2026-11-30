'use client';

import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

function useDialogLightDismiss(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !enabled) return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };
    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [dialogRef, enabled]);
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  wide = false,
  lightDismiss = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  wide?: boolean;
  lightDismiss?: boolean;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useDialogLightDismiss(dialogRef, lightDismiss);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...(lightDismiss ? ({ closedby: 'any' } as any) : {})}
      style={wide ? { maxWidth: 'min(58rem, calc(100vw - 2rem))' } : undefined}
    >
      <div className="border-b border-edge px-5 py-4 flex items-start justify-between gap-4 bg-surface">
        <div className="min-w-0 space-y-0.5">
          <h2 id={titleId} className="text-[16px] font-semibold text-ink m-0 leading-snug">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-muted m-0">{subtitle}</p>}
        </div>
        <button
          type="button"
          aria-label="Fermer la fenetre"
          onClick={() => dialogRef.current?.close()}
          className="inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge bg-surface text-muted hover:bg-canvas hover:text-ink transition-colors shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="p-5 max-h-[82dvh] overflow-y-auto bg-surface">{children}</div>
    </dialog>
  );
}

export function SideDrawer({
  open,
  onClose,
  title,
  subtitle,
  wide = false,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  wide?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useDialogLightDismiss(dialogRef, true);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as any)}
      className={`enterprise-side-drawer ${wide ? 'drawer-wide' : ''}`}
    >
      <div className="border-b border-edge px-5 py-4 flex items-start justify-between gap-4 bg-surface shrink-0">
        <div className="min-w-0 space-y-0.5">
          <h2 id={titleId} className="text-[16px] font-semibold text-ink m-0 leading-snug">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-muted m-0">{subtitle}</p>}
        </div>
        <button
          type="button"
          aria-label="Fermer le panneau"
          onClick={() => dialogRef.current?.close()}
          className="inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge bg-surface text-muted hover:bg-canvas hover:text-ink transition-colors shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4 bg-surface">{children}</div>
      {footer && (
        <div className="border-t border-edge px-5 py-3.5 bg-canvas shrink-0 flex items-center justify-end gap-2">
          {footer}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmationDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirmer',
  destructive = false,
  inputLabel,
  inputPlaceholder,
  inputValue,
  onInputChange,
  inputRequired = false,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
  inputValue?: string;
  onInputChange?: (val: string) => void;
  inputRequired?: boolean;
  busy?: boolean;
}) {
  const inputId = useId();
  return (
    <ModalDialog open={open} onClose={onClose} title={title} lightDismiss={false}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm();
        }}
        className="space-y-4"
      >
        <p className="text-[13.5px] text-muted leading-relaxed">{description}</p>
        {inputLabel && onInputChange && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-xs font-medium text-ink">
              {inputLabel} {inputRequired && <span aria-hidden="true">*</span>}
            </label>
            <input
              id={inputId}
              required={inputRequired}
              value={inputValue || ''}
              onChange={(e) => onInputChange(e.target.value)}
              placeholder={inputPlaceholder}
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
        )}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-edge">
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="rounded-control border border-control bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-canvas transition-colors"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`rounded-control px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-60 ${
              destructive
                ? 'bg-status-err hover:bg-red-700'
                : 'bg-brand hover:bg-brand-hover'
            }`}
          >
            {busy ? 'Traitement...' : confirmLabel}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

export const ConfirmDialog = ConfirmationDialog;
