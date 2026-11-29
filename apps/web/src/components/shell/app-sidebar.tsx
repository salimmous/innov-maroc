'use client';

import React, { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Clock,
  HelpCircle,
  LogOut,
  Search,
  Settings,
  Star,
} from 'lucide-react';
import { EnterpriseIcon } from '@/components/ui/primitives';
import { UserAvatar } from '@/components/ui/user-avatar';
import { NavCategorySpec, NavItemSpec } from './nav-config';

export function AppSidebar({
  categories,
  collapsed,
  activeCategoryId,
  isItemActive,
  favorites,
  recents,
  onToggleFavorite,
  unreadNotifs,
  onOpenNotifications,
  user,
  onLogout,
}: {
  categories: NavCategorySpec[];
  collapsed: boolean;
  activeCategoryId: string | null;
  isItemActive: (item: NavItemSpec) => boolean;
  favorites: string[];
  recents: string[];
  onToggleFavorite: (href: string) => void;
  unreadNotifs: number;
  onOpenNotifications: () => void;
  user: { firstName: string; lastName: string; email: string; roles: string[] };
  onLogout: () => void;
}) {
  const workspacePopoverId = `ws-${useId().replace(/:/g, '')}`;
  const [navSearch, setNavSearch] = useState('');
  const [openCategoryId, setOpenCategoryId] = useState<string | null>(
    activeCategoryId || 'overview',
  );

  // Sync expanded category when user navigates to another parent section
  React.useEffect(() => {
    if (activeCategoryId) {
      setOpenCategoryId(activeCategoryId);
    }
  }, [activeCategoryId]);

  const allItems = useMemo(
    () => categories.flatMap((c) => c.items),
    [categories],
  );

  const favoriteItems = useMemo(
    () =>
      favorites
        .map((href) => allItems.find((i) => i.href === href))
        .filter(Boolean) as NavItemSpec[],
    [favorites, allItems],
  );

  const recentItems = useMemo(
    () =>
      recents
        .map((href) => allItems.find((i) => i.href === href))
        .filter(Boolean)
        .slice(0, 3) as NavItemSpec[],
    [recents, allItems],
  );

  const searchLower = navSearch.trim().toLowerCase();
  const filteredCategories = useMemo(() => {
    if (!searchLower) return categories;
    return categories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter(
          (item) =>
            item.label.toLowerCase().includes(searchLower) ||
            cat.label.toLowerCase().includes(searchLower),
        ),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, searchLower]);

  return (
    <aside
      aria-label="Navigation principale INNOV MAROC OS"
      className={`hidden lg:flex lg:flex-col lg:shrink-0 border-r border-edge bg-surface select-none transition-[width] duration-200 ${
        collapsed ? 'lg:w-[68px]' : 'lg:w-[248px]'
      }`}
    >
      {/* Top: Brand + Workspace Selector */}
      <div className="h-14 px-3 border-b border-edge flex items-center justify-between gap-2 shrink-0">
        {collapsed ? (
          <Link
            href="/overview"
            title="INNOV MAROC OS"
            className="mx-auto inline-flex h-8 w-8 min-h-0 items-center justify-center rounded-control bg-brand text-xs font-bold text-white tracking-tight"
          >
            IM
          </Link>
        ) : (
          <div className="w-full">
            <button
              type="button"
              popoverTarget={workspacePopoverId}
              className="w-full flex items-center justify-between gap-2 rounded-control px-1.5 py-1 min-h-0 hover:bg-canvas transition-colors text-left"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-control bg-brand text-[11px] font-bold text-white tracking-tight shrink-0">
                  IM
                </span>
                <span className="min-w-0">
                  <span className="text-[13px] font-semibold tracking-tight text-ink block truncate">
                    INNOV MAROC
                  </span>
                  <span className="text-[11px] text-muted block truncate">
                    Casablanca HQ
                  </span>
                </span>
              </span>
              <ChevronsUpDown className="h-3.5 w-3.5 text-subtle shrink-0" aria-hidden="true" />
            </button>
            <div
              id={workspacePopoverId}
              {...({ popover: 'auto' } as any)}
              className="anchored-panel space-y-1"
            >
              <p className="px-2 py-1 text-[11px] font-semibold text-subtle">
                Espaces de travail
              </p>
              <Link
                href="/overview"
                className="flex items-center justify-between rounded-tag px-2.5 py-1.5 text-xs font-medium text-ink bg-brand-subtle text-brand-subtle-ink"
              >
                <span>Groupe INNOV MAROC</span>
                <span className="text-[10px]">Actif</span>
              </Link>
              <Link
                href="/portal"
                className="flex items-center justify-between rounded-tag px-2.5 py-1.5 text-xs text-ink hover:bg-canvas"
              >
                <span>Portail Client B2B</span>
                <span className="text-[10px] text-muted">Externe</span>
              </Link>
              <Link
                href="/settings?tab=security"
                className="flex items-center justify-between rounded-tag px-2.5 py-1.5 text-xs text-ink hover:bg-canvas"
              >
                <span>Parametres Organisation</span>
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Searchable Navigation Filter (Expanded only) */}
      {!collapsed && (
        <div className="px-3 pt-2.5 pb-1.5 shrink-0">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-subtle"
              aria-hidden="true"
            />
            <input
              type="search"
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder="Filtrer le menu..."
              aria-label="Filtrer la navigation"
              className="w-full rounded-control border border-edge bg-canvas pl-8 pr-2.5 py-1 min-h-[30px] text-xs text-ink placeholder:text-subtle"
            />
          </div>
        </div>
      )}

      {/* Main Scrollable Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-3">
        {/* Favorites (Expanded only, when present) */}
        {!collapsed && !searchLower && favoriteItems.length > 0 && (
          <div className="space-y-0.5 pb-2 border-b border-edge/70">
            <p className="px-2 py-1 text-[11px] font-medium text-subtle inline-flex items-center gap-1.5">
              <Star className="h-3 w-3 text-status-warn" aria-hidden="true" />
              <span>Favoris</span>
            </p>
            <ul className="space-y-0.5 m-0 p-0 list-none">
              {favoriteItems.map((item) => (
                <li key={`fav-${item.href}`}>
                  <Link
                    href={item.href}
                    aria-current={isItemActive(item) ? 'page' : undefined}
                    className="sidebar-nav-link"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <EnterpriseIcon name={item.icon} className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Primary 9 Parent Categories (Accordion: never show all nested items simultaneously) */}
        <div className="space-y-1">
          {filteredCategories.map((cat) => {
            const isCategoryActive = cat.items.some((item) => isItemActive(item));
            const isExpanded = searchLower
              ? true
              : openCategoryId === cat.id;

            if (collapsed) {
              return (
                <Link
                  key={cat.id}
                  href={cat.defaultHref}
                  title={cat.label}
                  aria-label={cat.label}
                  aria-current={isCategoryActive ? 'page' : undefined}
                  className={`mx-auto flex h-9 w-10 min-h-0 items-center justify-center rounded-control transition-colors ${
                    isCategoryActive
                      ? 'bg-brand-subtle text-brand'
                      : 'text-muted hover:bg-canvas hover:text-ink'
                  }`}
                >
                  <EnterpriseIcon name={cat.icon} className="h-[18px] w-[18px]" />
                </Link>
              );
            }

            const panelId = `nav-cat-${cat.id}`;
            return (
              <div key={cat.id} className="space-y-0.5">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  onClick={() =>
                    setOpenCategoryId((prev) => (prev === cat.id ? null : cat.id))
                  }
                  className={`w-full flex items-center justify-between gap-2 rounded-control px-2 py-1.5 min-h-[34px] text-[13px] font-medium transition-colors ${
                    isCategoryActive
                      ? 'text-ink bg-canvas'
                      : 'text-muted hover:bg-canvas hover:text-ink'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <EnterpriseIcon
                      name={cat.icon}
                      className={`h-4 w-4 shrink-0 ${
                        isCategoryActive ? 'text-brand' : 'text-subtle'
                      }`}
                    />
                    <span className="truncate">{cat.label}</span>
                  </span>
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 text-subtle shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-subtle shrink-0" aria-hidden="true" />
                  )}
                </button>

                <ul
                  id={panelId}
                  hidden={!isExpanded}
                  className="space-y-0.5 pl-4 ml-3 border-l border-edge m-0 list-none py-0.5"
                >
                  {cat.items.map((item) => {
                    const active = isItemActive(item);
                    const isFav = favorites.includes(item.href);
                    return (
                      <li key={item.href} className="group flex items-center gap-0.5">
                        <Link
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          className="sidebar-nav-link flex-1 min-w-0"
                        >
                          <span className="truncate">{item.label}</span>
                        </Link>
                        <button
                          type="button"
                          aria-label={
                            isFav
                              ? `Retirer ${item.label} des favoris`
                              : `Ajouter ${item.label} aux favoris`
                          }
                          onClick={() => onToggleFavorite(item.href)}
                          className={`inline-flex h-6 w-6 min-h-0 items-center justify-center rounded text-subtle hover:text-status-warn transition-opacity ${
                            isFav ? 'opacity-100 text-status-warn' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                          }`}
                        >
                          <Star
                            className="h-3 w-3"
                            fill={isFav ? 'currentColor' : 'none'}
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Recently Visited (Expanded only) */}
        {!collapsed && !searchLower && recentItems.length > 0 && (
          <div className="space-y-0.5 pt-2 border-t border-edge/70">
            <p className="px-2 py-1 text-[11px] font-medium text-subtle inline-flex items-center gap-1.5">
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>Recemment visites</span>
            </p>
            <ul className="space-y-0.5 m-0 p-0 list-none">
              {recentItems.map((item) => (
                <li key={`rec-${item.href}`}>
                  <Link
                    href={item.href}
                    className="flex items-center gap-2 rounded-control px-2 py-1 min-h-[28px] text-xs text-muted hover:bg-canvas hover:text-ink transition-colors"
                  >
                    <EnterpriseIcon name={item.icon} className="h-3.5 w-3.5 text-subtle shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>

      {/* Bottom Utility Navigation + Profile */}
      <div className="border-t border-edge p-2 space-y-1 shrink-0 bg-surface">
        <button
          type="button"
          onClick={onOpenNotifications}
          title="Notifications"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          } rounded-control px-2.5 py-1.5 min-h-[34px] text-[13px] font-medium text-muted hover:bg-canvas hover:text-ink transition-colors`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Bell className="h-4 w-4 text-subtle shrink-0" aria-hidden="true" />
            {!collapsed && <span>Notifications</span>}
          </span>
          {!collapsed && unreadNotifs > 0 && (
            <span className="rounded-tag bg-brand-subtle text-brand-subtle-ink px-1.5 py-0.5 text-[11px] font-semibold tabular-nums">
              {unreadNotifs}
            </span>
          )}
        </button>

        <Link
          href="/support?tab=tickets"
          title="Help & Support"
          className={`flex items-center ${
            collapsed ? 'justify-center' : 'gap-2.5'
          } rounded-control px-2.5 py-1.5 min-h-[34px] text-[13px] font-medium text-muted hover:bg-canvas hover:text-ink transition-colors`}
        >
          <HelpCircle className="h-4 w-4 text-subtle shrink-0" aria-hidden="true" />
          {!collapsed && <span>Help & Support</span>}
        </Link>

        <Link
          href="/settings?tab=security"
          title="Settings"
          className={`flex items-center ${
            collapsed ? 'justify-center' : 'gap-2.5'
          } rounded-control px-2.5 py-1.5 min-h-[34px] text-[13px] font-medium text-muted hover:bg-canvas hover:text-ink transition-colors`}
        >
          <Settings className="h-4 w-4 text-subtle shrink-0" aria-hidden="true" />
          {!collapsed && <span>Settings</span>}
        </Link>

        <div
          className={`pt-1.5 mt-1 border-t border-edge flex items-center ${
            collapsed ? 'justify-center' : 'justify-between gap-2 px-1.5 py-1'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <UserAvatar name={`${user.firstName} ${user.lastName}`} size="sm" />
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink truncate">
                  {user.firstName} {user.lastName}
                </p>
                <p className="text-[11px] text-muted truncate">
                  {user.roles[0] || 'Collaborateur'}
                </p>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={onLogout}
              title="Se deconnecter"
              aria-label="Se deconnecter"
              className="inline-flex h-7 w-7 min-h-0 items-center justify-center rounded-control text-subtle hover:bg-canvas hover:text-ink transition-colors shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
