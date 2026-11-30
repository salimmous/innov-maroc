'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

const LANDING_ROUTE_PRIORITY: Array<{ perm: string; href: string }> = [
  { perm: 'dashboard:read', href: '/overview' },
  { perm: 'crm:read', href: '/crm?tab=customers' },
  { perm: 'finance:read', href: '/sales' },
  { perm: 'training:read', href: '/training' },
  { perm: 'communications:read', href: '/communications' },
  { perm: 'tasks:read', href: '/tasks' },
  { perm: 'support:read', href: '/support?tab=tickets' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaStep, setMfaStep] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await login(email, password, mfaStep ? totpCode : undefined);
      if (res.mfaRequired) {
        setMfaStep(true);
      } else {
        const loggedUser = res.user;
        const isSuper =
          loggedUser?.roles.includes('SUPER_ADMIN') ||
          loggedUser?.roles.includes('COMPANY_OWNER');
        const firstPermitted =
          isSuper || !loggedUser
            ? '/overview'
            : LANDING_ROUTE_PRIORITY.find((r) => loggedUser.permissions.includes(r.perm))?.href ||
              '/tasks';
        router.push(firstPermitted);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-dvh grid grid-cols-1 lg:grid-cols-12 bg-canvas text-ink">
      <section className="hidden lg:flex lg:col-span-5 border-r border-edge bg-surface p-10 flex-col justify-between">
        <div className="space-y-8">
          <div className="inline-flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-control bg-brand text-xs font-bold text-white tracking-tight">
              IM
            </span>
            <div>
              <p className="text-sm font-semibold text-ink tracking-tight">
                INNOV MAROC OS
              </p>
              <p className="text-xs text-muted">Enterprise Business Operating System</p>
            </div>
          </div>

          <div className="space-y-3 pt-4">
            <h1 className="text-[26px] font-semibold tracking-tight text-ink leading-tight">
              Direction Generale, CRM B2B, Formation & Finance unifies.
            </h1>
            <p className="text-[13.5px] text-muted leading-relaxed">
              Une plateforme unique pour piloter les relations clients, le catalogue de 1 150 programmes innov-maroc.com, les sessions CSF/OFPPT, la facturation verifiee et vos communications Outlook & WhatsApp.
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-3 pt-4 border-t border-edge text-xs">
            <div className="rounded-panel border border-edge bg-canvas/70 p-3.5">
              <dt className="text-muted">Catalogue Officiel</dt>
              <dd className="font-semibold text-ink mt-1 tabular-nums">
                3 Poles, 46 Categories
              </dd>
            </div>
            <div className="rounded-panel border border-edge bg-canvas/70 p-3.5">
              <dt className="text-muted">Securite & Conformite</dt>
              <dd className="font-semibold text-ink mt-1">
                RBAC + TOTP MFA + Loi 09-08
              </dd>
            </div>
          </dl>
        </div>

        <div className="border-t border-edge pt-4 text-xs text-muted space-y-1">
          <p className="font-medium text-ink">
            39 Rue Vouziers, Angle Bd Emile Zola, 20300 Casablanca
          </p>
          <p className="tabular-nums">
            Tel: +212 522 247 210 | RC 201549 | ICE 000217736000007
          </p>
        </div>
      </section>

      <section className="lg:col-span-7 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-[420px] rounded-panel border border-edge bg-surface p-7 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-brand">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Acces securise</span>
            </div>
            <h2 className="text-[22px] font-semibold tracking-tight text-ink">
              Connexion a votre espace
            </h2>
            <p className="text-xs text-muted">
              Saisissez vos identifiants professionnels INNOV MAROC.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-control border border-status-err-edge bg-status-err-bg px-3.5 py-2.5"
            >
              <p className="text-xs font-medium text-status-err break-words leading-snug">
                {error}
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} method="post" className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-email" className="text-xs font-medium text-ink">
                Email professionnel <span aria-hidden="true">*</span>
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                required
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="prenom.nom@innov-maroc.com"
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="text-xs font-medium text-ink">
                  Mot de passe <span aria-hidden="true">*</span>
                </label>
                <button
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink min-h-0 py-0.5"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Masquer</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Afficher</span>
                    </>
                  )}
                </button>
              </div>
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Votre mot de passe"
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>

            {mfaStep && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-totp" className="text-xs font-medium text-ink">
                  Code MFA TOTP (6 chiffres) <span aria-hidden="true">*</span>
                </label>
                <input
                  id="login-totp"
                  name="totpCode"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  autoComplete="one-time-code"
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="000000"
                  className="w-full rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-control bg-brand hover:bg-brand-hover px-4 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Verification...'
                  : mfaStep
                    ? 'Valider le code MFA'
                    : 'Se connecter'}
              </span>
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
