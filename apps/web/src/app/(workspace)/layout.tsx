import React, { Suspense } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import { SkeletonRows } from '@/components/ui/primitives';

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh p-6 bg-canvas">
          <SkeletonRows
            rows={6}
            label="Chargement du poste de commandement INNOV MAROC OS..."
          />
        </div>
      }
    >
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
