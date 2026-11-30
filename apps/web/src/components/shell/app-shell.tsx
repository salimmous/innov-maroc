'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Send, X } from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '@/lib/auth-context';
import { API_BASE_URL, apiFetch, getStoredAccessToken } from '@/lib/api';
import { BreadcrumbItem } from '@/components/ui/breadcrumbs';
import { EnterpriseIcon, SideDrawer, StatusBadge } from '@/components/ui/primitives';
import { AppHeader } from './app-header';
import { AppSidebar } from './app-sidebar';
import { CommandPalette } from './command-palette';
import {
  ENTERPRISE_NAV_CATEGORIES,
  NavCategorySpec,
  NavItemSpec,
} from './nav-config';
import { NotificationCenter } from './notification-center';

const SIDEBAR_STORAGE_KEY = 'innov_os_sidebar_collapsed';
const FAVS_STORAGE_KEY = 'innov_os_nav_favorites';
const RECENTS_STORAGE_KEY = 'innov_os_nav_recents';

export { ENTERPRISE_NAV_CATEGORIES };

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, hasPermission } = useAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(['/overview', '/crm?tab=customers']);
  const [recents, setRecents] = useState<string[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiResult, setAiResult] = useState<any>(null);

  const mobileDrawerRef = useRef<HTMLDialogElement>(null);
  const mobileScrollerRef = useRef<HTMLDivElement>(null);
  const mobileSheetRef = useRef<HTMLElement>(null);

  // Hydrate persisted sidebar preferences
  useEffect(() => {
    try {
      const savedCollapsed = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (savedCollapsed === 'true') setSidebarCollapsed(true);
      const savedFavs = window.localStorage.getItem(FAVS_STORAGE_KEY);
      if (savedFavs) setFavorites(JSON.parse(savedFavs));
      const savedRecents = window.localStorage.getItem(RECENTS_STORAGE_KEY);
      if (savedRecents) setRecents(JSON.parse(savedRecents));
    } catch {
      // Ignore storage access errors
    }
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  // Global Ctrl/Cmd + K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Mobile swipeable navigation drawer lifecycle (modern-web-guidance: navigation-drawer)
  useEffect(() => {
    const drawer = mobileDrawerRef.current;
    const scroller = mobileScrollerRef.current;
    const sheet = mobileSheetRef.current;
    if (!drawer || !scroller || !sheet) return;

    const openDrawer = async () => {
      if (!drawer.open) drawer.showModal();
      if (
        typeof CSS !== 'undefined' &&
        !CSS.supports('scroll-initial-target', 'nearest')
      ) {
        scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' as ScrollBehavior });
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
      }
      scroller.scrollTo({ left: 0, behavior: 'auto' });
    };

    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const closeDrawer = () => {
      if (!drawer.open) return;
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' });
      // Fallback close if IntersectionObserver doesn't run in reduced/jsdom environments
      closeTimer = setTimeout(() => {
        if (drawer.open) drawer.close();
      }, 280);
    };

    if (mobileMenuOpen) {
      void openDrawer();
    } else if (drawer.open) {
      closeDrawer();
    }
    return () => {
      if (closeTimer) clearTimeout(closeTimer);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const drawer = mobileDrawerRef.current;
    const scroller = mobileScrollerRef.current;
    const sheet = mobileSheetRef.current;
    if (!drawer || !scroller || !sheet) return;

    const onScrollFallback = () => {
      if (typeof CSS !== 'undefined' && CSS.supports('animation-timeline: scroll()')) return;
      const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / Math.max(1, sheet.offsetWidth)));
      drawer.style.setProperty('--drawer-backdrop', String(ratio));
    };

    scroller.addEventListener('scroll', onScrollFallback, { passive: true });

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      const visibleThreshold = 1 / Math.max(320, window.innerWidth);
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (entry && entry.intersectionRatio < visibleThreshold && drawer.open) {
            drawer.close();
            setMobileMenuOpen(false);
          }
        },
        { root: drawer, threshold: [visibleThreshold, 1] },
      );
      observer.observe(sheet);
    }

    const onCancel = (e: Event) => {
      if (e.cancelable) {
        e.preventDefault();
        setMobileMenuOpen(false);
      }
    };
    const onClose = () => setMobileMenuOpen(false);

    drawer.addEventListener('cancel', onCancel);
    drawer.addEventListener('close', onClose);
    return () => {
      scroller.removeEventListener('scroll', onScrollFallback);
      observer?.disconnect();
      drawer.removeEventListener('cancel', onCancel);
      drawer.removeEventListener('close', onClose);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    const token = getStoredAccessToken();
    if (!token) return;
    const wsBase = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    let socket: Socket | null = null;
    try {
      socket = io(`${wsBase}/events`, {
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnectionAttempts: 3,
      });
      socket.onAny(() => {
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['approvals'] });
      });
    } catch {
      // Realtime optional fallback to polling
    }
    return () => {
      socket?.disconnect();
    };
  }, [user, queryClient]);

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<any[]>('/team/notifications'),
    enabled: Boolean(user),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => apiFetch('/team/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const quickAiMutation = useMutation({
    mutationFn: (text: string) =>
      apiFetch<any>('/ai/orchestrate', {
        method: 'POST',
        body: JSON.stringify({
          task: text,
          payload: {
            source: 'executive_drawer',
            taskType: 'EXECUTIVE_QUERY',
            inputText: text,
          },
        }),
      }),
    onSuccess: (res) => {
      setAiResult(res.data);
    },
  });

  const visibleCategories: NavCategorySpec[] = useMemo(() => {
    if (!user) return [];
    return ENTERPRISE_NAV_CATEGORIES.map((cat) => ({
      ...cat,
      items: cat.items.filter(
        (it) => !it.permission || hasPermission(it.permission),
      ),
    })).filter((cat) => cat.items.length > 0);
  }, [user, hasPermission]);

  const flatVisibleItems = useMemo(
    () =>
      visibleCategories.flatMap((c) =>
        c.items.map((item) => ({
          ...item,
          categoryId: c.id,
          categoryLabel: c.label,
          categoryHref: c.defaultHref,
        })),
      ),
    [visibleCategories],
  );

  const isItemActive = (item: NavItemSpec): boolean => {
    if (pathname !== item.path && !pathname.startsWith(`${item.path}/`)) {
      return false;
    }
    if (!item.queryKey) {
      if (item.path === '/communications') {
        return !searchParams.get('channel');
      }
      return pathname === item.path;
    }
    const currentParam = searchParams.get(item.queryKey);
    if (!currentParam) {
      if (item.path === '/crm' && item.queryVal === 'customers') return true;
      if (item.path === '/training' && item.queryVal === 'catalogue') return true;
      if (item.path === '/sales' && item.queryVal === 'overview') return true;
      if (item.path === '/marketing' && item.queryVal === 'campaigns') return true;
      if (item.path === '/tasks' && item.queryVal === 'list') return true;
      if (item.path === '/team' && item.queryVal === 'employees') return true;
      if (item.path === '/ai-agents' && item.queryVal === 'agents') return true;
      if (item.path === '/settings' && item.queryVal === 'security') return true;
      if (item.path === '/support' && item.queryVal === 'tickets') return true;
      if (item.path === '/lifecycle' && item.queryVal === 'identities') return true;
      return false;
    }
    return currentParam === item.queryVal;
  };

  const activeItem = useMemo(
    () =>
      flatVisibleItems.find((i) => isItemActive(i)) ||
      flatVisibleItems.find((i) => pathname.startsWith(i.path)) ||
      null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flatVisibleItems, pathname, searchParams],
  );

  // Track recently visited navigation items
  useEffect(() => {
    if (!activeItem?.href) return;
    setRecents((prev) => {
      const next = [activeItem.href, ...prev.filter((h) => h !== activeItem.href)].slice(0, 5);
      try {
        window.localStorage.setItem(RECENTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, [activeItem?.href]);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const toggleFavorite = (href: string) => {
    setFavorites((prev) => {
      const next = prev.includes(href)
        ? prev.filter((h) => h !== href)
        : [href, ...prev].slice(0, 6);
      try {
        window.localStorage.setItem(FAVS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  if (loading || !user) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-dvh flex items-center justify-center bg-canvas text-sm text-muted"
      >
        Initialisation de votre espace INNOV MAROC OS...
      </div>
    );
  }

  const breadcrumbs: BreadcrumbItem[] = (() => {
    if (pathname.startsWith('/crm/customers/')) {
      return [
        { label: 'Customers', href: '/crm?tab=customers' },
        { label: 'Profil Client 360', href: pathname },
      ];
    }
    if (pathname.startsWith('/support')) {
      return [
        { label: 'Support & Portail', href: '/support?tab=tickets' },
        {
          label:
            searchParams.get('tab') === 'portal-access'
              ? 'Customer Portal'
              : 'Help & Support',
          href: `${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`,
        },
      ];
    }
    if (pathname.startsWith('/settings')) {
      return [
        { label: 'Settings', href: '/settings?tab=security' },
        { label: activeItem?.label || 'Configuration', href: pathname },
      ];
    }
    if (activeItem) {
      return [
        { label: activeItem.categoryLabel, href: activeItem.categoryHref },
        { label: activeItem.label, href: activeItem.href },
      ];
    }
    return [{ label: 'Overview', href: '/overview' }];
  })();

  const notifications = notificationsQuery.data?.data || [];
  const unreadNotifs = notifications.filter((n: any) => !n.isRead).length;
  const mobileBarItems = flatVisibleItems.filter((i) => i.mobilePrimary).slice(0, 4);

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row bg-canvas text-ink">
      <AppSidebar
        categories={visibleCategories}
        collapsed={sidebarCollapsed}
        activeCategoryId={activeItem?.categoryId || 'overview'}
        isItemActive={isItemActive}
        favorites={favorites}
        recents={recents}
        onToggleFavorite={toggleFavorite}
        unreadNotifs={unreadNotifs}
        onOpenNotifications={() => setNotifOpen(true)}
        user={user}
        onLogout={handleLogout}
      />

      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        <AppHeader
          breadcrumbs={breadcrumbs}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          onOpenMobileDrawer={() => setMobileMenuOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenNotifications={() => setNotifOpen(true)}
          onOpenAiDrawer={() => setAiDrawerOpen(true)}
          unreadNotifs={unreadNotifs}
          user={user}
          hasPermission={hasPermission}
          onLogout={handleLogout}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 max-w-[1440px] w-full mx-auto space-y-6">
          {(() => {
            const matchedNav = ENTERPRISE_NAV_CATEGORIES.flatMap((c) => c.items).find(
              (item) => pathname === item.path || pathname.startsWith(`${item.path}/`),
            );
            const routeBlocked = Boolean(
              matchedNav?.permission && !hasPermission(matchedNav.permission),
            );
            if (routeBlocked) {
              const fallbackHref = flatVisibleItems[0]?.href || '/tasks';
              return (
                <section
                  role="alert"
                  className="rounded-panel border border-edge bg-surface p-8 max-w-lg mx-auto text-center space-y-3 my-8"
                >
                  <h1 className="text-base font-semibold text-ink">
                    Acces restreint par gouvernance RBAC
                  </h1>
                  <p className="text-xs text-muted leading-relaxed">
                    Votre profil ({user.roles.join(', ')}) ne dispose pas de la permission requise (
                    <code className="font-mono">{matchedNav?.permission}</code>) pour consulter ce module.
                  </p>
                  <Link
                    href={fallbackHref}
                    className="inline-flex items-center justify-center rounded-control bg-brand hover:bg-brand-hover px-4 py-2 text-xs font-medium text-white"
                  >
                    Revenir a mon espace autorise
                  </Link>
                </section>
              );
            }
            return children;
          })()}
        </main>
      </div>

      {/* Mobile Compact Bottom Navigation Bar */}
      <nav
        aria-label="Navigation mobile rapide"
        className="mobile-bottom-bar lg:hidden fixed bottom-0 left-0 right-0 z-20 border-t border-edge bg-surface/95 backdrop-blur-sm flex items-center justify-around gap-1 pt-1.5"
      >
        {mobileBarItems.map((item) => {
          const active = pathname === item.path || pathname.startsWith(`${item.path}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-control px-1.5 py-1 min-h-[42px] text-[10.5px] font-medium ${
                active ? 'text-brand bg-brand-subtle' : 'text-muted'
              }`}
            >
              <EnterpriseIcon name={item.icon} className="h-4 w-4" />
              <span className="truncate max-w-[70px]">{item.label.split(' ')[0]}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex-1 flex flex-col items-center justify-center gap-0.5 rounded-control px-1.5 py-1 min-h-[42px] text-[10.5px] font-medium text-ink"
        >
          <EnterpriseIcon name="columns" className="h-4 w-4" />
          <span>Menu</span>
        </button>
      </nav>

      {/* Mobile Native Swipeable Navigation Drawer */}
      <dialog
        ref={mobileDrawerRef}
        aria-label="Navigation mobile INNOV MAROC OS"
        className="mobile-nav-drawer"
        onClick={(e) => {
          if (mobileSheetRef.current && !mobileSheetRef.current.contains(e.target as Node)) {
            setMobileMenuOpen(false);
          }
        }}
      >
        <div ref={mobileScrollerRef} className="mobile-nav-scroller">
          <nav ref={mobileSheetRef} className="mobile-nav-sheet">
            <div className="h-14 px-4 border-b border-edge flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-control bg-brand text-[11px] font-bold text-white">
                  IM
                </span>
                <span className="text-sm font-semibold text-ink">INNOV MAROC OS</span>
              </div>
              <button
                type="button"
                autoFocus
                aria-label="Fermer le menu"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge text-muted"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {visibleCategories.map((cat) => (
                <div key={cat.id} className="space-y-1">
                  <p className="px-2 text-[11px] font-semibold text-subtle">
                    {cat.label}
                  </p>
                  <ul className="space-y-0.5 m-0 p-0 list-none">
                    {cat.items.map((item) => (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          aria-current={isItemActive(item) ? 'page' : undefined}
                          className="sidebar-nav-link"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <EnterpriseIcon name={item.icon} className="h-4 w-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="p-3 border-t border-edge bg-canvas flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs text-muted truncate">{user.email}</span>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleLogout();
                }}
                className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink shrink-0"
              >
                Sortir
              </button>
            </div>
          </nav>
        </div>
      </dialog>

      {/* Command Palette (Ctrl/Cmd + K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navItems={flatVisibleItems}
      />

      {/* Slide-Over Notification Center */}
      <NotificationCenter
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={notifications}
        unreadCount={unreadNotifs}
        onMarkAllRead={() => markAllReadMutation.mutate()}
        busy={markAllReadMutation.isPending}
      />

      {/* Quick AI Executive Assistant Drawer */}
      <SideDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        title="Assistant IA INNOV MAROC"
        subtitle="Interrogez l orchestrateur IA gouverne (RBAC + journaux d audit)"
        footer={
          <Link
            href="/ai-agents?tab=agents"
            onClick={() => setAiDrawerOpen(false)}
            className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-canvas"
          >
            Ouvrir le Centre de Controle IA
          </Link>
        }
      >
        <div className="space-y-4">
          <div className="rounded-panel border border-edge bg-canvas/70 p-3.5 text-xs text-muted space-y-1.5">
            <div className="flex items-center gap-2 text-ink font-medium">
              <Bot className="h-4 w-4 text-brand" aria-hidden="true" />
              <span>Orchestrateur IA multi-agents actif</span>
            </div>
            <p>
              Posez une question operationnelle ou demandez une synthese. Toute execution est tracee et soumise aux niveaux d autonomie de votre organisation.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!aiPrompt.trim()) return;
              quickAiMutation.mutate(aiPrompt.trim());
            }}
            className="space-y-2.5"
          >
            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Ex: Resumer les priorites commerciales et factures en retard cette semaine..."
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-[13px] text-ink"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Priorites commerciales du jour',
                  'Factures echues a relancer',
                  'Sessions formation a confirmer',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAiPrompt(preset)}
                    className="rounded-tag border border-edge bg-canvas px-2 py-1 min-h-0 text-[11px] text-muted hover:text-ink hover:bg-elevated"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={quickAiMutation.isPending || !aiPrompt.trim()}
                className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50 shrink-0"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{quickAiMutation.isPending ? 'Analyse...' : 'Executer'}</span>
              </button>
            </div>
          </form>

          {quickAiMutation.error && (
            <div className="rounded-panel border border-status-err-edge bg-status-err-bg p-3 text-xs text-status-err-ink">
              {(quickAiMutation.error as Error).message}
            </div>
          )}

          {aiResult && (
            <div className="rounded-panel border border-edge bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  Reponse IA ({aiResult.routedToAgent || aiResult.execution?.agent?.slug || aiResult.agentKey || 'orchestrator'})
                </span>
                <StatusBadge
                  tone={
                    (aiResult.execution?.status || aiResult.status) === 'COMPLETED'
                      ? 'success'
                      : 'warning'
                  }
                  label={aiResult.execution?.status || aiResult.status || 'TRACE'}
                />
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-ink leading-relaxed m-0">
                {(() => {
                  const exec = aiResult.execution || aiResult;
                  const out = exec.outputJson ?? exec.output ?? exec.verifiedResult;
                  if (typeof out === 'string') return out;
                  if (out && typeof out === 'object') {
                    return (
                      out.summary ||
                      out.recommendation ||
                      out.draftResponse ||
                      out.message ||
                      JSON.stringify(out, null, 2)
                    );
                  }
                  return exec.summary || JSON.stringify(aiResult, null, 2);
                })()}
              </pre>
            </div>
          )}
        </div>
      </SideDrawer>
    </div>
  );
}
