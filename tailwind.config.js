import { designTokens, palette } from './src/designTokens.js';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './guide.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Edenica brand anchors derive from public/logo.svg; action roles remain semantic.
        primary: palette.primary,
        purple: palette.chain,
        pink: palette.accent,
        orange: palette.commerce,
        red: palette.danger,
        dark: palette.dark,
        chemistry: designTokens.colors.chemistry,
        // Core Design Tokens
        void: designTokens.colors.void,
        substrate: designTokens.colors.substrate,
        membrane: designTokens.colors.membrane,
        'glass-bg': designTokens.glass.bg,
        'glass-border': designTokens.glass.border,
        // Semantic aliases
        accent: designTokens.colors.accent,
        secondary: designTokens.colors.secondary,
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        'xs': '0.75rem',
        'sm': '0.875rem',
        'base': '1rem',
        'lg': '1.125rem',
        'xl': '1.25rem',
        '2xl': '1.5rem',
        '3xl': '1.875rem',
        '4xl': '2.25rem',
        '5xl': '3rem',
        '6xl': '3.75rem',
      },
      spacing: {
        '15': '3.75rem',
        '18': '4.5rem',
        '42': '10.5rem',
        '46': '11.5rem',
        '75': '18.75rem',
        '88': '22rem',
      },
      boxShadow: {
        'glass': designTokens.glass.shadow,
        'surface': '0 10px 24px rgba(0, 0, 0, 0.28)',
      },
      backdropBlur: {
        'glass': '24px',
      },
      borderRadius: {
        'organic': '1.5rem',
        '3xl': '1.5rem',
      },
    },
  },
  plugins: [],
  darkMode: 'class',
}
