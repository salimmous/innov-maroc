'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { SideDrawer } from '@/components/ui/overlays';
import { StatusBadge } from '@/components/ui/status-badge';

export function NotificationCenter({
  open,
  onClose,
  notifications,
  unreadCount,
  onMarkAllRead,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  notifications: any[];
  unreadCount: number;
  onMarkAllRead: () => void;
  busy?: boolean;
}) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const visible =
    filter === 'unread'
      ? notifications.filter((n) => !n.isRead)
      : notifications;

  return (
    <SideDrawer
      open={open}
      onClose={onClose}
      title="Notifications & Alertes"
      subtitle={`${unreadCount} notification(s) non lue(s)`}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="rounded-control border border-control bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-canvas"
        >
          Fermer
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-edge">
          <div className="inline-flex rounded-control border border-edge bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded px-2.5 py-1 min-h-0 font-medium transition-colors ${
                filter === 'all'
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Toutes ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`rounded px-2.5 py-1 min-h-0 font-medium transition-colors ${
                filter === 'unread'
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              Non lues ({unreadCount})
            </button>
          </div>
          <button
            type="button"
            disabled={busy || unreadCount === 0}
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-1.5 rounded-control border border-control bg-surface px-2.5 py-1 min-h-0 text-xs font-medium text-ink hover:bg-canvas disabled:opacity-45"
          >
            <CheckCheck className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>Tout marquer lu</span>
          </button>
        </div>

        {visible.length === 0 ? (
          <div className="rounded-panel border border-edge bg-canvas/60 px-5 py-8 text-center space-y-2">
            <Bell className="h-5 w-5 text-subtle mx-auto" aria-hidden="true" />
            <p className="text-xs font-medium text-ink">
              {filter === 'unread'
                ? 'Toutes vos notifications sont a jour'
                : 'Aucune notification enregistree'}
            </p>
            <p className="text-xs text-muted">
              Les alertes SLA, approbations IA et escalades apparaitront ici.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5 m-0 p-0 list-none">
            {visible.map((n: any) => (
              <li
                key={n.id}
                className={`rounded-panel border p-3.5 space-y-1.5 transition-colors ${
                  n.isRead
                    ? 'border-edge bg-surface'
                    : 'border-blue-200 bg-brand-subtle/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ink leading-snug">
                    {n.title}
                  </span>
                  <StatusBadge
                    tone={n.isRead ? 'neutral' : 'brand'}
                    label={n.isRead ? 'Lu' : 'Nouveau'}
                  />
                </div>
                {n.body && (
                  <p className="text-xs text-muted leading-relaxed">{n.body}</p>
                )}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-subtle tabular-nums">
                    {n.createdAt
                      ? new Date(n.createdAt).toLocaleString('fr-MA', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''}
                  </span>
                  {n.linkUrl && (
                    <Link
                      href={n.linkUrl}
                      onClick={onClose}
                      className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:text-brand-hover hover:underline min-h-0"
                    >
                      <span>Ouvrir</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SideDrawer>
  );
}
