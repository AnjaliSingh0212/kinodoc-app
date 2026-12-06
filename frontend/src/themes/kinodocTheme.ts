import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';

export const kinodocTheme = defineTheme({
  name: 'kinodoc',
  extends: neutralTheme,
  typography: {
    scale: { base: 16, ratio: 1.2 },
    body: {
      family: 'Inter',
      fallbacks: '-apple-system, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    },
    heading: {
      family: 'Inter',
      fallbacks: '-apple-system, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    },
    code: {
      family: 'JetBrains Mono',
      fallbacks: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    },
  },
  motion: {
    fast: 140,
    medium: 260,
    ratio: 0.85,
  },
  tokens: {
    '--color-accent': ['#0052ff', '#0052ff'],
    '--color-accent-muted': ['rgba(0, 82, 255, 0.1)', 'rgba(0, 82, 255, 0.22)'],
    '--color-on-accent': ['#ffffff', '#ffffff'],
    '--color-text-accent': ['#0052ff', '#6ea0ff'],
    '--color-icon-accent': ['#0052ff', '#6ea0ff'],
    '--color-background-body': ['#ffffff', '#0a0b0d'],
    '--color-background-surface': ['#f7f7f7', '#0a0b0d'],
    '--color-background-card': ['#ffffff', '#16181c'],
    '--color-background-popover': ['#ffffff', '#16181c'],
    '--color-background-muted': ['#eef0f3', '#1d2026'],
    '--color-text-primary': ['#0a0b0d', '#ffffff'],
    '--color-text-secondary': ['#5b616e', '#a8acb3'],
    '--color-text-disabled': ['#a8acb3', '#6b7280'],
    '--color-border': ['#dee1e6', '#262930'],
    '--color-text-success': ['#05b169', '#20c97f'],
    '--color-icon-success': ['#05b169', '#20c97f'],
    '--color-text-error': ['#cf202f', '#f0525e'],
    '--color-icon-error': ['#cf202f', '#f0525e'],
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
        borderRadius: '24px',
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: 'var(--color-border)',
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
