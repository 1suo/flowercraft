import { designTokens, palette } from './src/designTokens.js';

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: palette.primary,
        purple: palette.chain,
        pink: palette.accent,
        orange: palette.commerce,
        red: palette.danger,
        dark: palette.dark,
        void: designTokens.colors.void,
        lapis: designTokens.colors.lapis,
        sandstone: designTokens.colors.sandstone,
        terracotta: designTokens.colors.terracotta,
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
        sans: ['JetBrains Mono', 'ui-monospace', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
  darkMode: 'class',
};
