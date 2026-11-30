'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Bot,
  Check,
  Clock,
  Inbox,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Send,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  DataStateView,
  EmptyState,
  EnterpriseDataTable,
  PageHeader,
  SearchInput,
  SideDrawer,
  StatusBadge,
  UserAvatar,
} from '@/components/ui';

type InboxFolder =
  | 'inbox'
  | 'outlook'
  | 'whatsapp'
  | 'assigned_me'
  | 'unassigned'
  | 'unread'
  | 'waiting'
  | 'archived'
  | 'calls';

interface UnifiedConversation {
  key: string;
  id: string;
  channel: 'OUTLOOK' | 'WHATSAPP';
  customerName: string;
  customerId?: string | null;
  subject: string;
  preview: string;
  timestamp: string;
  unread: boolean;
  waiting: boolean;
  archived: boolean;
  assignedUserId?: string | null;
  assigneeName?: string | null;
  intent?: string | null;
  raw: any;
}

export default function CommunicationsWorkspacePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramChannel = searchParams.get('channel');
  const initialFolder: InboxFolder =
    paramChannel === 'outlook'
      ? 'outlook'
      : paramChannel === 'whatsapp'
        ? 'whatsapp'
        : paramChannel === 'calls'
          ? 'calls'
          : 'inbox';

  const [folder, setFolder] = useState<InboxFolder>(initialFolder);
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [editedDrafts, setEditedDrafts] = useState<Record<string, string>>({});
  const [replyText, setReplyText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const [ingestEmailOpen, setIngestEmailOpen] = useState(false);
  const [ingestWaOpen, setIngestWaOpen] = useState(false);
  const [logCallOpen, setLogCallOpen] = useState(false);

  const [emailFixture, setEmailFixture] = useState({
    fromEmail: '',
    fromName: '',
    subject: 'Demande de devis formation Management Operationnel des Achats',
    bodyText:
      'Bonjour, nous souhaitons organiser une session intra-entreprise a Casablanca pour 8 acheteurs avec prise en charge CSF OFPPT.',
  });

  const [waFixture, setWaFixture] = useState({
    waPhone: '+212661000111',
    profileName: '',
    content:
      'Salam afak bghit ma3loumat 3la formation Froid Industriel l charika dyalna f Casa',
  });

  const [callForm, setCallForm] = useState({
    activityType: 'CALL',
    customerId: '',
    summary: '',
    details: '',
    nextFollowUpDate: '',
  });

  useEffect(() => {
    if (paramChannel === 'outlook') setFolder('outlook');
    else if (paramChannel === 'whatsapp') setFolder('whatsapp');
    else if (paramChannel === 'calls') setFolder('calls');
    else if (!paramChannel && ['outlook', 'whatsapp', 'calls'].includes(folder)) {
      setFolder('inbox');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramChannel]);

  const selectFolder = (next: InboxFolder) => {
    setFolder(next);
    if (next === 'outlook' || next === 'whatsapp' || next === 'calls') {
      router.replace(`/communications?channel=${next}`, { scroll: false });
    } else if (paramChannel) {
      router.replace('/communications', { scroll: false });
    }
  };

  const inboxQuery = useQuery({
    queryKey: ['unified-inbox'],
    queryFn: () => apiFetch<any>('/communications/inbox'),
  });

  const callsQuery = useQuery({
    queryKey: ['crm-calls-log'],
    queryFn: () => apiFetch<any[]>('/crm/calls'),
  });

  const customersQuery = useQuery({
    queryKey: ['crm-customers-comms-select'],
    queryFn: () => apiFetch<any>('/crm/customers?page=1&pageSize=100'),
    enabled: logCallOpen,
  });

  const ingestEmailMutation = useMutation({
    mutationFn: () =>
      apiFetch('/communications/outlook/ingest', {
        method: 'POST',
        body: JSON.stringify({
          ...emailFixture,
          graphMessageId: `dev-msg-${Date.now()}`,
        }),
      }),
    onSuccess: (res) => {
      setIngestEmailOpen(false);
      setFeedback(
        `Email analyse par EmailAgent (intention: ${res.data.aiAnalysis.intent}), brouillon soumis a validation.`,
      );
      queryClient.invalidateQueries({ queryKey: ['unified-inbox'] });
    },
    onError: (err: Error) => setFeedback(`Erreur ingestion email: ${err.message}`),
  });

  const approveDraftMutation = useMutation({
    mutationFn: ({ id, bodyText }: { id: string; bodyText?: string }) =>
      apiFetch(`/communications/outlook/drafts/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ bodyText }),
      }),
    onSuccess: (res) => {
      setFeedback(res.data.dispatchNote || 'Brouillon approuve et enregistre.');
      queryClient.invalidateQueries({ queryKey: ['unified-inbox'] });
    },
    onError: (err: Error) => setFeedback(`Erreur approbation brouillon: ${err.message}`),
  });

  const ingestWaMutation = useMutation({
    mutationFn: () =>
      apiFetch('/communications/whatsapp/ingest', {
        method: 'POST',
        body: JSON.stringify({
          ...waFixture,
          waMessageId: `wamid.dev.${Date.now()}`,
        }),
      }),
    onSuccess: (res) => {
      setIngestWaOpen(false);
      setFeedback(
        `Message WhatsApp traite (langue: ${res.data.aiAnalysis.detectedLanguage}) avec brouillon IA.`,
      );
      queryClient.invalidateQueries({ queryKey: ['unified-inbox'] });
    },
    onError: (err: Error) => setFeedback(`Erreur ingestion WhatsApp: ${err.message}`),
  });

  const updateWaStateMutation = useMutation({
    mutationFn: ({
      id,
      state,
      humanTakeover,
    }: {
      id: string;
      state?: string;
      humanTakeover?: boolean;
    }) =>
      apiFetch(`/communications/whatsapp/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ state, humanTakeover }),
      }),
    onSuccess: () => {
      setFeedback('Conversation WhatsApp mise a jour.');
      queryClient.invalidateQueries({ queryKey: ['unified-inbox'] });
    },
    onError: (err: Error) => setFeedback(`Erreur WhatsApp: ${err.message}`),
  });

  const toggleTakeoverMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      apiFetch(`/communications/whatsapp/conversations/${id}/takeover`, {
        method: 'POST',
        body: JSON.stringify({ active }),
      }),
    onSuccess: (_res, vars) => {
      setFeedback(
        vars.active
          ? 'Reprise humaine activee (automatisation IA suspendue).'
          : 'Assistance IA reactivee sur cette conversation.',
      );
      queryClient.invalidateQueries({ queryKey: ['unified-inbox'] });
    },
    onError: (err: Error) => setFeedback(`Erreur reprise humaine: ${err.message}`),
  });

  const sendReplyMutation = useMutation({
    mutationFn: async ({
      conversation,
      content,
    }: {
      conversation: UnifiedConversation;
      content: string;
    }) => {
      if (conversation.channel === 'WHATSAPP') {
        return apiFetch(`/communications/whatsapp/conversations/${conversation.id}/send`, {
          method: 'POST',
          body: JSON.stringify({ content }),
        });
      }
      const raw = conversation.raw || {};
      const lastInbound =
        (raw.messages || []).find((m: any) => m.direction === 'INBOUND') ||
        (raw.messages || [])[0];
      const toEmail = raw.contact?.email || lastInbound?.fromEmail;
      if (!toEmail) {
        throw new Error('Adresse email destinataire introuvable sur ce fil Outlook.');
      }
      return apiFetch('/communications/outlook/compose', {
        method: 'POST',
        body: JSON.stringify({
          mailboxId: raw.emailAccountId || undefined,
          threadId: conversation.id,
          toEmail,
          subject: `Re: ${conversation.subject || 'INNOV MAROC'}`,
          bodyText: content,
        }),
      });
    },
    onSuccess: (res: any) => {
      setReplyText('');
      setFeedback(
        res?.data?.statusNote ||
          res?.data?.dispatchNote ||
          'Reponse enregistree et transmise au canal selectionne.',
      );
      queryClient.invalidateQueries({ queryKey: ['unified-inbox'] });
    },
    onError: (err: Error) => {
      setFeedback(`Echec envoi: ${err.message}`);
    },
  });

  const logCallMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/calls', {
        method: 'POST',
        body: JSON.stringify({
          activityType: callForm.activityType,
          customerId: callForm.customerId || undefined,
          summary: callForm.summary,
          details: callForm.details,
          nextFollowUpDate: callForm.nextFollowUpDate || undefined,
        }),
      }),
    onSuccess: () => {
      setLogCallOpen(false);
      setCallForm({
        activityType: 'CALL',
        customerId: '',
        summary: '',
        details: '',
        nextFollowUpDate: '',
      });
      setFeedback('Appel / reunion consigne dans l historique CRM.');
      queryClient.invalidateQueries({ queryKey: ['crm-calls-log'] });
    },
    onError: (err: Error) => setFeedback(`Erreur journal appel: ${err.message}`),
  });

  const inbox = inboxQuery.data?.data;
  const outlookThreads: any[] = inbox?.outlookThreads || [];
  const waConversations: any[] = inbox?.whatsappConversations || [];
  const callsList: any[] = callsQuery.data?.data || [];

  const conversations: UnifiedConversation[] = useMemo(() => {
    const mailItems: UnifiedConversation[] = outlookThreads.map((t: any) => {
      const lastMsg = (t.messages || [])[0];
      return {
        key: `outlook:${t.id}`,
        id: t.id,
        channel: 'OUTLOOK',
        customerName:
          t.contact?.fullName || lastMsg?.fromName || lastMsg?.fromEmail || 'Expediteur Outlook',
        customerId: t.customerId || t.contact?.customerId,
        subject: t.subject || '(Sans objet)',
        preview: lastMsg?.bodyText || t.aiSummary || 'Fil Microsoft Outlook',
        timestamp: lastMsg?.receivedAt || t.updatedAt || t.createdAt,
        unread: !t.isAnswered,
        waiting: !t.isAnswered,
        archived: t.folder === 'ARCHIVE',
        assignedUserId: t.assignedEmployeeId || t.assignedToId || t.lead?.ownerId,
        assigneeName: t.assignedTo
          ? `${t.assignedTo.firstName} ${t.assignedTo.lastName}`
          : null,
        intent: t.aiIntent || t.category,
        raw: t,
      };
    });

    const waItems: UnifiedConversation[] = waConversations.map((w: any) => {
      const lastMsg = (w.messages || [])[0];
      return {
        key: `whatsapp:${w.id}`,
        id: w.id,
        channel: 'WHATSAPP',
        customerName: w.profileName || w.contact?.fullName || w.waPhone,
        customerId: w.customerId || w.contact?.customerId,
        subject: w.waPhone,
        preview: lastMsg?.content || 'Conversation WhatsApp Business',
        timestamp: lastMsg?.sentAt || w.updatedAt || w.createdAt,
        unread: w.state === 'NEW',
        waiting: w.state === 'NEW' || w.state === 'WAITING_FOR_EMPLOYEE',
        archived: w.state === 'CLOSED' || w.state === 'ARCHIVE' || w.state === 'ARCHIVED',
        assignedUserId: w.assignedToId,
        assigneeName: w.assignedTo
          ? `${w.assignedTo.firstName} ${w.assignedTo.lastName}`
          : null,
        intent: w.state,
        raw: w,
      };
    });

    return [...mailItems, ...waItems].sort(
      (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime(),
    );
  }, [outlookThreads, waConversations]);

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (folder === 'outlook' && c.channel !== 'OUTLOOK') return false;
      if (folder === 'whatsapp' && c.channel !== 'WHATSAPP') return false;
      if (folder === 'assigned_me' && c.assignedUserId !== user?.id) return false;
      if (folder === 'unassigned' && c.assignedUserId) return false;
      if (folder === 'unread' && !c.unread) return false;
      if (folder === 'waiting' && !c.waiting) return false;
      if (folder === 'archived' && !c.archived) return false;
      if (folder === 'inbox' && c.archived) return false;
      if (!q) return true;
      return (
        c.customerName.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        c.preview.toLowerCase().includes(q)
      );
    });
  }, [conversations, folder, search, user?.id]);

  const activeConversation =
    filteredConversations.find((c) => c.key === selectedKey) ||
    filteredConversations[0] ||
    null;

  const folderNav: Array<{
    id: InboxFolder;
    label: string;
    icon: React.ReactNode;
    count: number;
  }> = [
    {
      id: 'inbox',
      label: 'Inbox',
      icon: <Inbox className="h-3.5 w-3.5" />,
      count: conversations.filter((c) => !c.archived).length,
    },
    {
      id: 'outlook',
      label: 'Outlook',
      icon: <Mail className="h-3.5 w-3.5" />,
      count: outlookThreads.length,
    },
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      icon: <MessageSquare className="h-3.5 w-3.5" />,
      count: waConversations.length,
    },
    {
      id: 'assigned_me',
      label: 'Assigned to me',
      icon: <UserCheck className="h-3.5 w-3.5" />,
      count: conversations.filter((c) => c.assignedUserId === user?.id).length,
    },
    {
      id: 'unassigned',
      label: 'Unassigned',
      icon: <UserMinus className="h-3.5 w-3.5" />,
      count: conversations.filter((c) => !c.assignedUserId).length,
    },
    {
      id: 'unread',
      label: 'Unread',
      icon: <Mail className="h-3.5 w-3.5" />,
      count: conversations.filter((c) => c.unread).length,
    },
    {
      id: 'waiting',
      label: 'Waiting for response',
      icon: <Clock className="h-3.5 w-3.5" />,
      count: conversations.filter((c) => c.waiting).length,
    },
    {
      id: 'archived',
      label: 'Archived',
      icon: <Archive className="h-3.5 w-3.5" />,
      count: conversations.filter((c) => c.archived).length,
    },
    {
      id: 'calls',
      label: 'Calls & Meetings',
      icon: <Phone className="h-3.5 w-3.5" />,
      count: callsList.length,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Communication Hub"
        description="Boite de reception unifiee Outlook, WhatsApp Business (+212 660 034 951) et journal d appels avec suggestions IA gouvernees."
        actions={
          <>
            <button
              type="button"
              onClick={() => setIngestEmailOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink"
            >
              Tester Outlook
            </button>
            <button
              type="button"
              onClick={() => setIngestWaOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink"
            >
              Tester WhatsApp
            </button>
            <button
              type="button"
              onClick={() => setLogCallOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3 py-1.5 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Consigner Appel / RDV</span>
            </button>
          </>
        }
      />

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-panel border border-status-ok-edge bg-status-ok-bg px-4 py-2.5 text-xs text-status-ok-ink"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline min-h-0"
          >
            Fermer
          </button>
        </div>
      )}

      <DataStateView
        loading={inboxQuery.isLoading}
        error={inboxQuery.error as Error | null}
        onRetry={() => inboxQuery.refetch()}
      >
        {folder === 'calls' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => selectFolder('inbox')}
                className="text-xs font-medium text-brand hover:underline min-h-0"
              >
                Retour a la boite unifiee
              </button>
            </div>
            {callsList.length === 0 ? (
              <EmptyState
                title="Aucun appel ou reunion enregistre"
                description="Consignez vos appels commerciaux et reunions clients pour alimenter le dossier 360."
                actionLabel="Consigner un appel"
                onAction={() => setLogCallOpen(true)}
              />
            ) : (
              <EnterpriseDataTable
                caption="Journal des appels et reunions"
                rows={callsList}
                columns={[
                  {
                    key: 'type',
                    header: 'Type',
                    render: (c) => <StatusBadge tone="info" label={c.type || 'CALL'} />,
                  },
                  {
                    key: 'summary',
                    header: 'Resume',
                    sortable: true,
                    render: (c) => (
                      <div>
                        <p className="font-medium text-ink">{c.summary}</p>
                        {c.details && (
                          <p className="text-xs text-muted truncate max-w-md">
                            {c.details}
                          </p>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'customer',
                    header: 'Client',
                    render: (c) =>
                      c.customer ? (
                        <Link
                          href={`/crm/customers/${c.customer.id}`}
                          className="text-brand hover:underline font-medium"
                        >
                          {c.customer.displayName}
                        </Link>
                      ) : (
                        <span className="text-muted">-</span>
                      ),
                  },
                  {
                    key: 'createdAt',
                    header: 'Date',
                    sortable: true,
                    render: (c) => (
                      <span className="text-xs text-muted tabular-nums">
                        {new Date(c.createdAt).toLocaleString('fr-MA')}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </div>
        ) : (
          /* MODERN 3-COLUMN UNIFIED INBOX */
          <div className="grid grid-cols-1 lg:grid-cols-12 rounded-panel border border-edge bg-surface overflow-hidden min-h-[640px]">
            {/* COLUMN 1: FOLDERS & VIEWS */}
            <aside
              aria-label="Vues de la boite de reception"
              className="lg:col-span-3 xl:col-span-2 border-b lg:border-b-0 lg:border-r border-edge bg-canvas/50 p-2.5 space-y-1"
            >
              <div className="flex lg:flex-col gap-1 overflow-x-auto">
                {folderNav.map((item) => {
                  const active = folder === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectFolder(item.id)}
                      className={`flex items-center justify-between gap-2 rounded-control px-2.5 py-1.5 min-h-[34px] text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-brand-subtle text-brand-subtle-ink font-semibold'
                          : 'text-muted hover:bg-surface hover:text-ink'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {item.icon}
                        <span>{item.label}</span>
                      </span>
                      <span className="text-[11px] tabular-nums opacity-80">
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* COLUMN 2: CONVERSATION LIST */}
            <section
              aria-label="Liste des conversations"
              className="lg:col-span-4 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-edge flex flex-col bg-surface"
            >
              <div className="p-3 border-b border-edge">
                <SearchInput
                  value={search}
                  onChange={setSearch}
                  placeholder="Filtrer conversations..."
                />
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-edge max-h-[640px]">
                {filteredConversations.length === 0 ? (
                  <div className="p-6 text-center space-y-2">
                    <p className="text-xs font-medium text-ink">
                      Aucune conversation dans cette vue
                    </p>
                    <p className="text-xs text-muted">
                      Connectez Outlook ou WhatsApp dans Settings, ou simulez un message entrant.
                    </p>
                  </div>
                ) : (
                  filteredConversations.map((conv) => {
                    const selected = activeConversation?.key === conv.key;
                    return (
                      <button
                        key={conv.key}
                        type="button"
                        onClick={() => setSelectedKey(conv.key)}
                        className={`w-full text-left p-3.5 space-y-1.5 transition-colors ${
                          selected
                            ? 'bg-brand-subtle/50'
                            : 'bg-surface hover:bg-canvas'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <UserAvatar name={conv.customerName} size="xs" />
                            <span className="text-[13px] font-semibold text-ink truncate">
                              {conv.customerName}
                            </span>
                            {conv.unread && (
                              <span
                                aria-label="Non lu"
                                className="h-2 w-2 rounded-full bg-brand shrink-0"
                              />
                            )}
                          </div>
                          <span className="text-[11px] text-subtle tabular-nums shrink-0">
                            {conv.timestamp
                              ? new Date(conv.timestamp).toLocaleDateString('fr-MA', {
                                  day: '2-digit',
                                  month: 'short',
                                })
                              : ''}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-ink truncate">
                          {conv.subject}
                        </p>
                        <p className="text-xs text-muted line-clamp-2">
                          {conv.preview}
                        </p>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                            {conv.channel === 'OUTLOOK' ? (
                              <Mail className="h-3 w-3 text-brand" aria-hidden="true" />
                            ) : (
                              <MessageSquare
                                className="h-3 w-3 text-status-ok"
                                aria-hidden="true"
                              />
                            )}
                            <span>{conv.channel === 'OUTLOOK' ? 'Outlook' : 'WhatsApp'}</span>
                          </span>
                          {conv.intent && (
                            <StatusBadge
                              tone={conv.waiting ? 'warning' : 'neutral'}
                              label={conv.intent}
                              dot={false}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* COLUMN 3: THREAD HISTORY, AI REPLY SUGGESTIONS & CUSTOMER CONTEXT */}
            <section
              aria-label="Detail de la conversation"
              className="lg:col-span-5 xl:col-span-6 flex flex-col bg-canvas/30"
            >
              {!activeConversation ? (
                <div className="flex-1 flex items-center justify-center p-8 text-center">
                  <EmptyState
                    title="Selectionnez une conversation"
                    description="Choisissez un fil Outlook ou WhatsApp dans la liste centrale pour lire l historique, valider les brouillons IA et acceder au contexte client."
                  />
                </div>
              ) : (
                <>
                  {/* Conversation Header + Customer Context Bar */}
                  <div className="p-4 border-b border-edge bg-surface flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar name={activeConversation.customerName} size="md" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[14.5px] font-semibold text-ink truncate">
                            {activeConversation.customerName}
                          </h2>
                          <StatusBadge
                            tone={
                              activeConversation.channel === 'OUTLOOK' ? 'brand' : 'success'
                            }
                            label={
                              activeConversation.channel === 'OUTLOOK'
                                ? 'Microsoft Outlook'
                                : 'WhatsApp Business'
                            }
                          />
                        </div>
                        <p className="text-xs text-muted truncate">
                          {activeConversation.subject}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeConversation.customerId && (
                        <Link
                          href={`/crm/customers/${activeConversation.customerId}`}
                          className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink"
                        >
                          Client 360
                        </Link>
                      )}
                      {activeConversation.channel === 'WHATSAPP' && (
                        <>
                          <button
                            type="button"
                            disabled={toggleTakeoverMutation.isPending}
                            onClick={() =>
                              toggleTakeoverMutation.mutate({
                                id: activeConversation.id,
                                active: !activeConversation.raw.humanTakeover,
                              })
                            }
                            className={`rounded-control border px-2.5 py-1.5 text-xs font-medium ${
                              activeConversation.raw.humanTakeover
                                ? 'border-amber-400 bg-amber-50 text-amber-900'
                                : 'border-control bg-surface hover:bg-canvas text-ink'
                            }`}
                          >
                            {activeConversation.raw.humanTakeover
                              ? 'Reprise humaine active'
                              : 'Prendre le relais humain'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateWaStateMutation.mutate({
                                id: activeConversation.id,
                                state:
                                  activeConversation.raw.state === 'RESOLVED'
                                    ? 'WAITING_FOR_EMPLOYEE'
                                    : 'RESOLVED',
                                humanTakeover: true,
                              })
                            }
                            className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink"
                          >
                            {activeConversation.raw.state === 'RESOLVED'
                              ? 'Rouvrir'
                              : 'Marquer resolu'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Message Stream (Email Layout vs WhatsApp Bubble Layout) */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[430px]">
                    {activeConversation.channel === 'OUTLOOK' ? (
                      [...(activeConversation.raw.messages || [])].reverse().map((msg: any) => {
                        const isDraft = msg.isDraft || msg.direction === 'DRAFT';
                        const draftValue =
                          editedDrafts[msg.id] !== undefined
                            ? editedDrafts[msg.id]
                            : msg.bodyText || '';
                        return (
                          <article
                            key={msg.id}
                            className={`rounded-panel border p-4 space-y-2.5 ${
                              isDraft
                                ? 'border-blue-200 bg-brand-subtle/40'
                                : 'border-edge bg-surface'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                {isDraft && (
                                  <Bot className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                                )}
                                <span className="font-semibold text-ink">
                                  {msg.fromName || msg.fromEmail || 'INNOV MAROC'}
                                </span>
                                <StatusBadge
                                  tone={isDraft ? 'brand' : 'neutral'}
                                  label={isDraft ? 'Brouillon IA' : msg.direction}
                                  dot={false}
                                />
                              </div>
                              <span className="text-[11px] text-subtle tabular-nums">
                                {msg.receivedAt || msg.createdAt
                                  ? new Date(
                                      msg.receivedAt || msg.createdAt,
                                    ).toLocaleString('fr-MA')
                                  : ''}
                              </span>
                            </div>

                            {isDraft ? (
                              <div className="space-y-2.5">
                                <textarea
                                  rows={4}
                                  value={draftValue}
                                  onChange={(e) =>
                                    setEditedDrafts((prev) => ({
                                      ...prev,
                                      [msg.id]: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-control border border-control bg-surface p-2.5 text-xs text-ink"
                                />
                                <div className="flex justify-end">
                                  <button
                                    type="button"
                                    disabled={approveDraftMutation.isPending}
                                    onClick={() =>
                                      approveDraftMutation.mutate({
                                        id: msg.id,
                                        bodyText: draftValue,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3 py-1.5 min-h-0 text-xs font-medium text-white"
                                  >
                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Valider et envoyer</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p className="text-[13px] text-ink whitespace-pre-wrap leading-relaxed">
                                {msg.bodyText}
                              </p>
                            )}
                          </article>
                        );
                      })
                    ) : (
                      /* WhatsApp Distinct Conversational Bubble Layout */
                      <div className="space-y-2.5">
                        {[...(activeConversation.raw.messages || [])].reverse().map((msg: any) => {
                          const outbound = msg.direction === 'OUTBOUND';
                          return (
                            <div
                              key={msg.id}
                              className={`flex ${outbound ? 'justify-end' : 'justify-start'}`}
                            >
                              <div
                                className={`max-w-[85%] rounded-panel border px-3.5 py-2.5 space-y-1 ${
                                  outbound
                                    ? 'border-blue-200 bg-brand-subtle text-ink'
                                    : 'border-edge bg-surface text-ink'
                                }`}
                              >
                                <p className="text-[13px] whitespace-pre-wrap leading-relaxed">
                                  {msg.content}
                                </p>
                                <div className="flex items-center justify-end gap-2 text-[10.5px] text-subtle tabular-nums">
                                  {(msg.aiGenerated || msg.isAiDraft) && (
                                    <span className="text-brand font-medium">Suggestion IA</span>
                                  )}
                                  <span>
                                    {msg.sentAt || msg.createdAt
                                      ? new Date(
                                          msg.sentAt || msg.createdAt,
                                        ).toLocaleTimeString('fr-MA', {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })
                                      : ''}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Quick Reply Composer */}
                  <div className="p-3.5 border-t border-edge bg-surface space-y-2">
                    <div className="flex gap-2">
                      <input
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={
                          activeConversation.channel === 'OUTLOOK'
                            ? 'Rediger une note ou reponse email...'
                            : 'Rediger une reponse WhatsApp (prise en charge humaine)...'
                        }
                        className="flex-1 rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                      />
                      <button
                        type="button"
                        disabled={!replyText.trim() || sendReplyMutation.isPending}
                        onClick={() => {
                          if (!activeConversation || !replyText.trim()) return;
                          sendReplyMutation.mutate({
                            conversation: activeConversation,
                            content: replyText.trim(),
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3.5 py-2 text-xs font-medium text-white disabled:opacity-45"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{sendReplyMutation.isPending ? 'Envoi...' : 'Envoyer'}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </DataStateView>

      {/* SideDrawer: Test Outlook Intake */}
      <SideDrawer
        open={ingestEmailOpen}
        onClose={() => setIngestEmailOpen(false)}
        title="Simuler un email entrant Microsoft Outlook"
        subtitle="Declenche le pipeline EmailAgent + matching identite + brouillon soumis a validation"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ingestEmailMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            type="email"
            placeholder="email@entreprise.ma"
            value={emailFixture.fromEmail}
            onChange={(e) =>
              setEmailFixture((p) => ({ ...p, fromEmail: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="Nom de l expediteur"
            value={emailFixture.fromName}
            onChange={(e) =>
              setEmailFixture((p) => ({ ...p, fromName: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="Objet"
            value={emailFixture.subject}
            onChange={(e) =>
              setEmailFixture((p) => ({ ...p, subject: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <textarea
            required
            rows={4}
            value={emailFixture.bodyText}
            onChange={(e) =>
              setEmailFixture((p) => ({ ...p, bodyText: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-edge">
            <button
              type="button"
              onClick={() => setIngestEmailOpen(false)}
              className="rounded-control border border-control px-3 py-1.5 text-xs font-medium"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={ingestEmailMutation.isPending}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
            >
              {ingestEmailMutation.isPending ? 'Analyse...' : 'Lancer ingestion'}
            </button>
          </div>
        </form>
      </SideDrawer>

      {/* SideDrawer: Test WhatsApp Intake */}
      <SideDrawer
        open={ingestWaOpen}
        onClose={() => setIngestWaOpen(false)}
        title="Simuler un message entrant WhatsApp Business"
        subtitle="Analyse multilingue (FR / AR / Darija / EN) et suggestion IA"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ingestWaMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            placeholder="+212661000111"
            value={waFixture.waPhone}
            onChange={(e) =>
              setWaFixture((p) => ({ ...p, waPhone: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="Nom du profil WhatsApp"
            value={waFixture.profileName}
            onChange={(e) =>
              setWaFixture((p) => ({ ...p, profileName: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <textarea
            required
            rows={4}
            value={waFixture.content}
            onChange={(e) =>
              setWaFixture((p) => ({ ...p, content: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-edge">
            <button
              type="button"
              onClick={() => setIngestWaOpen(false)}
              className="rounded-control border border-control px-3 py-1.5 text-xs font-medium"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={ingestWaMutation.isPending}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
            >
              {ingestWaMutation.isPending ? 'Traitement...' : 'Simuler message'}
            </button>
          </div>
        </form>
      </SideDrawer>

      {/* SideDrawer: Log Call / Meeting */}
      <SideDrawer
        open={logCallOpen}
        onClose={() => setLogCallOpen(false)}
        title="Consigner un appel ou une reunion"
        subtitle="Trace directement dans le CRM et le dossier client 360"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            logCallMutation.mutate();
          }}
          className="space-y-3"
        >
          <select
            value={callForm.activityType}
            onChange={(e) =>
              setCallForm((p) => ({ ...p, activityType: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          >
            <option value="CALL">Appel telephonique</option>
            <option value="MEETING">Reunion / Visio</option>
          </select>
          <select
            value={callForm.customerId}
            onChange={(e) =>
              setCallForm((p) => ({ ...p, customerId: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          >
            <option value="">-- Client associe (optionnel) --</option>
            {(customersQuery.data?.data || []).map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.displayName} ({c.customerCode})
              </option>
            ))}
          </select>
          <input
            required
            placeholder="Resume de l echange *"
            value={callForm.summary}
            onChange={(e) =>
              setCallForm((p) => ({ ...p, summary: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <textarea
            rows={4}
            placeholder="Compte-rendu detaille..."
            value={callForm.details}
            onChange={(e) =>
              setCallForm((p) => ({ ...p, details: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={callForm.nextFollowUpDate}
            onChange={(e) =>
              setCallForm((p) => ({ ...p, nextFollowUpDate: e.target.value }))
            }
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-edge">
            <button
              type="button"
              onClick={() => setLogCallOpen(false)}
              className="rounded-control border border-control px-3 py-1.5 text-xs font-medium"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={logCallMutation.isPending}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
            >
              {logCallMutation.isPending ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </SideDrawer>
    </div>
  );
}
