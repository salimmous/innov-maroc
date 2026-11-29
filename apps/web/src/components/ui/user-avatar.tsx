'use client';

import React from 'react';

const AVATAR_TONES = [
  'bg-blue-50 text-blue-700 border-blue-200/80',
  'bg-slate-100 text-slate-700 border-slate-200',
  'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  'bg-amber-50 text-amber-800 border-amber-200/80',
  'bg-sky-50 text-sky-700 border-sky-200/80',
  'bg-indigo-50 text-indigo-700 border-indigo-200/80',
];

function computeInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'IM';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function hashTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % AVATAR_TONES.length;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export function UserAvatar({
  name,
  size = 'sm',
  className = '',
}: {
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const sizes: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
    xs: 'h-6 w-6 text-[10px]',
    sm: 'h-7 w-7 text-[11px]',
    md: 'h-9 w-9 text-xs',
    lg: 'h-11 w-11 text-sm',
  };
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-full border font-semibold shrink-0 select-none ${sizes[size]} ${hashTone(name || 'IM')} ${className}`}
    >
      {computeInitials(name || 'IM')}
    </span>
  );
}
