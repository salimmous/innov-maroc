'use client';

import React, { useId } from 'react';
import Link from 'next/link';
import {
  Bell,
  Bot,
  HelpCircle,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Shield,
  User,
} from 'lucide-react';
import { BreadcrumbItem, Breadcrumbs } from '@/components/ui/breadcrumbs';
import { UserAvatar } from '@/components/ui/user-avatar';
import { GlobalSearch } from './command-palette';
import { QUICK_CREATE_ACTIONS } from './nav-config';

export function AppHeader({
  breadcrumbs,
  sidebarCollapsed,
  onToggleSidebar,
  onOpenMobileDrawer,
  onOpenPalette,
  onOpenNotifications,
  onOpenAiDrawer,
  unreadNotifs,
  user,
  hasPermission,
  onLogout,
}: {
  breadcrumbs: BreadcrumbItem[];
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenMobileDrawer: () => void;
  onOpenPalette: () => void;
  onOpenNotifications: () => void;
  onOpenAiDrawer: () => void;
  unreadNotifs: number;
  user: { firstName: string; lastName: string; email: string; roles: string[] };
  hasPermission: (perm: string) => boolean;
  onLogout: () => void;
}) {
  const createPopoverId = `create-${useId().replace(/:/g, '')}`;
  const profilePopoverId = `profile-${useId().replace(/:/g, '')}`;
  const visibleQuickActions = QUICK_CREATE_ACTIONS.filter(
    (action) => !action.permission || hasPermission(action.permission),
  );

  return (
    <header className="sticky top-0 z-20 h-14 border-b border-edge bg-surface/95 backdrop-blur-sm px-3 sm:px-5 flex items-center justify-between gap-3">
      {/* Left: Sidebar toggle + Breadcrumbs */}
      <div className="flex items-center gap-2 min-w-0 flex-1 lg:flex-initial">
        <button
          type="button"
          onClick={onOpenMobileDrawer}
          aria-label="Ouvrir le menu de navigation"
          className="lg:hidden inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge bg-surface text-muted hover:bg-canvas hover:text-ink shrink-0"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={
            sidebarCollapsed
              ? 'Developper la barre laterale'
              : 'Reduire la barre laterale'
          }
          title={sidebarCollapsed ? 'Developper le menu' : 'Reduire le menu'}
          className="hidden lg:inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control text-muted hover:bg-canvas hover:text-ink transition-colors shrink-0"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <Breadcrumbs items={breadcrumbs} className="truncate" />
      </div>

      {/* Center: Global Search */}
      <div className="hidden md:flex flex-1 justify-center px-2">
        <GlobalSearch onOpenPalette={onOpenPalette} />
      </div>

      {/* Right: Quick Create, Notifications, AI Assistant, Help, User Avatar */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Recherche globale"
          className="md:hidden inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge text-muted hover:bg-canvas hover:text-ink"
        >
          <span className="sr-only">Rechercher</span>
          <span className="font-mono text-[11px]">⌘K</span>
        </button>

        {/* Quick Create Popover */}
        {visibleQuickActions.length > 0 && (
          <div>
            <button
              type="button"
              popoverTarget={createPopoverId}
              className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-2.5 sm:px-3 py-1.5 min-h-[34px] text-xs font-medium text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Creer</span>
            </button>
            <div
              id={createPopoverId}
              {...({ popover: 'auto' } as any)}
              className="anchored-panel space-y-0.5"
            >
              <p className="px-2.5 py-1 text-[11px] font-semibold text-subtle border-b border-edge mb-1">
                Creation rapide
              </p>
              {visibleQuickActions.map((action) => (
                <Link
                  key={action.label}
                  href={action.href}
                  className="flex items-center justify-between gap-3 rounded-tag px-2.5 py-1.5 text-xs text-ink hover:bg-canvas transition-colors"
                >
                  <span className="font-medium">{action.label}</span>
                  <span className="text-[10.5px] text-subtle">{action.category}</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Notifications */}
        <button
          type="button"
          onClick={onOpenNotifications}
          aria-label={`Notifications (${unreadNotifs} non lues)`}
          title="Notifications"
          className="relative inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge bg-surface text-muted hover:bg-canvas hover:text-ink transition-colors"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadNotifs > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white tabular-nums"
            >
              {unreadNotifs > 9 ? '9+' : unreadNotifs}
            </span>
          )}
        </button>

        {/* AI Assistant Quick Access */}
        <button
          type="button"
          onClick={onOpenAiDrawer}
          aria-label="Assistant IA INNOV MAROC"
          title="Assistant IA"
          className="inline-flex items-center gap-1.5 rounded-control border border-edge bg-surface px-2.5 py-1.5 min-h-[34px] text-xs font-medium text-ink hover:bg-canvas transition-colors"
        >
          <Bot className="h-4 w-4 text-brand" aria-hidden="true" />
          <span className="hidden xl:inline">Assistant IA</span>
        </button>

        {/* Help */}
        <Link
          href="/support?tab=tickets"
          aria-label="Aide et Support"
          title="Aide & Support"
          className="hidden sm:inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control border border-edge bg-surface text-muted hover:bg-canvas hover:text-ink transition-colors"
        >
          <HelpCircle className="h-4 w-4" aria-hidden="true" />
        </Link>

        {/* User Profile Popover */}
        <div>
          <button
            type="button"
            popoverTarget={profilePopoverId}
            aria-label={`Menu profil ${user.firstName} ${user.lastName}`}
            className="inline-flex items-center gap-2 rounded-control p-0.5 min-h-0 hover:bg-canvas transition-colors"
          >
            <UserAvatar name={`${user.firstName} ${user.lastName}`} size="sm" />
          </button>
          <div
            id={profilePopoverId}
            {...({ popover: 'auto' } as any)}
            className="anchored-panel space-y-1"
          >
            <div className="px-2.5 py-2 border-b border-edge">
              <p className="text-xs font-semibold text-ink">
                {user.firstName} {user.lastName}
              </p>
              <p className="text-[11px] text-muted truncate">{user.email}</p>
            </div>
            <Link
              href="/workspace"
              className="flex items-center gap-2 rounded-tag px-2.5 py-1.5 text-xs text-ink hover:bg-canvas"
            >
              <User className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>Mon Espace</span>
            </Link>
            <Link
              href="/settings?tab=security"
              className="flex items-center gap-2 rounded-tag px-2.5 py-1.5 text-xs text-ink hover:bg-canvas"
            >
              <Settings className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>Parametres & Securite</span>
            </Link>
            <Link
              href="/settings?tab=privacy"
              className="flex items-center gap-2 rounded-tag px-2.5 py-1.5 text-xs text-ink hover:bg-canvas"
            >
              <Shield className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>Loi 09-08 & Confidentialite</span>
            </Link>
            <div className="pt-1 border-t border-edge">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 rounded-tag px-2.5 py-1.5 min-h-0 text-xs font-medium text-status-err-ink hover:bg-status-err-bg"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Deconnexion</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
