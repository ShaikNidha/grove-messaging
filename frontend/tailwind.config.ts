import type { Config } from 'tailwindcss';

// Grove design system — LOCKED_PLAN §A.6 (v1.2, WCAG-verified).
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        olive: {
          50: '#F4F5EE', 100: '#E6E9D8', 200: '#CED4B4', 300: '#B0BA88', 400: '#8B9A5B',
          500: '#5E6B37', 600: '#556B2F', 700: '#44562A', 800: '#333F20', 900: '#232B16', 950: '#161C0E',
        },
        cream: { 50: '#FDFBF6', 100: '#FAF6EE', 200: '#F3ECDD', 300: '#E8DEC8', 400: '#D9CBAC', 500: '#C7B48C' },
        gold: { 300: '#E7C766', 400: '#D8AF3C', 500: '#C69A2E', 600: '#A87F22', 700: '#856219', 800: '#6B4F14' },
        danger: '#A6432E', success: '#5B7A3A', warning: '#946015', info: '#4A6670',
        // semantic tokens (CSS vars → light/dark swap, defined in index.css)
        bg: 'var(--bg)', surface: 'var(--surface)', 'surface-raised': 'var(--surface-raised)',
        border: 'var(--border)', 'border-strong': 'var(--border-strong)',
        'text-primary': 'var(--text-primary)', 'text-secondary': 'var(--text-secondary)', 'text-muted': 'var(--text-muted)',
        accent: 'var(--accent)', 'focus-ring': 'var(--focus-ring)',
      },
      fontFamily: {
        display: ['"Fraunces Variable"', 'Fraunces', 'ui-serif', 'Georgia', 'serif'],
        sans: ['"Inter Variable"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', '"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        e1: '0 1px 2px rgba(35,43,22,.06)',
        e2: '0 4px 12px rgba(35,43,22,.10)',
        gold: 'inset 0 1px 0 rgba(255,255,255,.45), 0 2px 6px rgba(134,98,25,.35)',
      },
      borderRadius: { sm: '6px', md: '10px', lg: '14px' },
      transitionTimingFunction: {
        standard: 'cubic-bezier(.2,0,0,1)',
        emphasized: 'cubic-bezier(.2,0,0,1.2)',
      },
    },
  },
  plugins: [],
} satisfies Config;
