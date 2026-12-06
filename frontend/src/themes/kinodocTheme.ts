import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';

export const kinodocTheme = defineTheme({
  name: 'kinodoc',
  extends: neutralTheme,
  typography: {
    scale: { base: 14.5, ratio: 1.15 },
    body: {
      family: 'Plus Jakarta Sans',
      fallbacks: '-apple-system, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    },
    heading: {
      family: 'Plus Jakarta Sans',
      fallbacks: '-apple-system, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    },
    code: {
      family: 'JetBrains Mono',
      fallbacks: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    },
  },
  motion: {
    fast: 160,
    medium: 280,
    ratio: 0.8,
  },
  tokens: {
    '--color-accent': ['#0052ff', '#3b7bff'],
    '--color-accent-muted': ['rgba(0, 82, 255, 0.08)', 'rgba(59, 123, 255, 0.22)'],
    '--color-on-accent': ['#ffffff', '#ffffff'],
    '--color-text-accent': ['#0052ff', '#6ea0ff'],
    '--color-icon-accent': ['#0052ff', '#6ea0ff'],
    '--color-background-body': ['#f5f7fa', '#0a0b0d'],
    '--color-background-surface': ['#ffffff', '#11151d'],
    '--color-background-card': ['#ffffff', '#16181c'],
    '--color-background-popover': ['#ffffff', '#16181c'],
    '--color-background-muted': ['#eef2f7', '#1d2026'],
    '--color-text-primary': ['#0f172a', '#f8fafc'],
    '--color-text-secondary': ['#64748b', '#94a3b8'],
    '--color-text-disabled': ['#94a3b8', '#6b7280'],
    '--color-border': ['rgba(15, 23, 42, 0.08)', '#262930'],
    '--color-text-success': ['#059669', '#34d399'],
    '--color-icon-success': ['#059669', '#34d399'],
    '--color-text-error': ['#e11d48', '#fb7185'],
    '--color-icon-error': ['#e11d48', '#fb7185'],
  },
  components: {
    button: {
      base: {
        borderRadius: '100px',
        fontWeight: '600',
      },
      'variant:primary': {
        backgroundColor: '#0052ff',
        color: '#ffffff',
      },
    },
    card: {
      base: {
        borderRadius: '18px',
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: 'var(--color-border)',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)',
      },
    },
    'text-input': {
      base: {
        borderRadius: '12px',
      },
    },
  },
});

export default kinodocTheme;
