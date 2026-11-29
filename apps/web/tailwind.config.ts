import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        elevated: 'var(--bg-elevated)',
        ink: 'var(--text-primary)',
        muted: 'var(--text-secondary)',
        subtle: 'var(--text-muted)',
        edge: 'var(--border-subtle)',
        control: 'var(--border-control)',
        brand: {
          DEFAULT: 'var(--brand-bg)',
          hover: 'var(--brand-hover)',
          ink: 'var(--brand-text)',
          subtle: 'var(--brand-subtle)',
          'subtle-ink': 'var(--brand-subtle-text)',
        },
        status: {
          ok: 'var(--status-ok)',
          'ok-bg': 'var(--status-ok-bg)',
          'ok-ink': 'var(--status-ok-text)',
          'ok-edge': 'var(--status-ok-border)',
          warn: 'var(--status-warn)',
          'warn-bg': 'var(--status-warn-bg)',
          'warn-ink': 'var(--status-warn-text)',
          'warn-edge': 'var(--status-warn-border)',
          err: 'var(--status-err)',
          'err-bg': 'var(--status-err-bg)',
          'err-ink': 'var(--status-err-text)',
          'err-edge': 'var(--status-err-border)',
          info: 'var(--status-info)',
          'info-bg': 'var(--status-info-bg)',
          'info-ink': 'var(--status-info-text)',
          'info-edge': 'var(--status-info-border)',
        },
      },
      borderRadius: {
        tag: '6px',
        control: '8px',
        panel: '10px',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        popover: 'var(--shadow-popover)',
        drawer: 'var(--shadow-drawer)',
      },
      fontFamily: {
        sans: [
          'var(--font-inter)',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          'var(--font-mono)',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'monospace',
        ],
      },
    },
  },
  plugins: [],
};

export default config;
