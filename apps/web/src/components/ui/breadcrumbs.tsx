'use client';

import React from 'react';
import Link from 'next/link';

export interface BreadcrumbItem {
  label: string;
  href: string;
}

export function Breadcrumbs({
  items,
  className = '',
}: {
  items: BreadcrumbItem[];
  className?: string;
}) {
  if (!items.length) return null;
  return (
    <nav
      aria-label="Breadcrumbs"
      className={`enterprise-breadcrumb min-w-0 ${className}`}
    >
      <ol>
        {items.map((item, idx) => {
          const isCurrent = idx === items.length - 1;
          return (
            <li key={`${item.href}-${idx}`} className="min-w-0">
              <Link
                href={item.href}
                aria-current={isCurrent ? 'page' : undefined}
                className={isCurrent ? 'whitespace-nowrap' : 'truncate max-w-[160px] sm:max-w-[220px]'}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
