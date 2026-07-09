/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './guide.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // DNA Themed Color System
        primary: {
          50: '#f0fdf4',
          100: '#dcfce7',
          200: '#bbf7d0',
          300: '#86efac',
          400: '#4ade80',
          500: '#00ff88', // Main green
          600: '#00cc6a',
          700: '#16a34a',
          800: '#166534',
          900: '#14532d',
        },
        purple: {
          50: '#faf5ff',
          100: '#f3e8ff',
          200: '#e9d5ff',
          300: '#d8b4fe',
          400: '#c084fc',
          500: '#a855f7', // Balanced purple
          600: '#9333ea',
          700: '#7c3aed',
          800: '#6b21a8',
          900: '#581c87',
        },
        pink: {
          50: '#fdf2f8',
          100: '#fce7f3',
          200: '#fbcfe8',
          300: '#f9a8d4',
          400: '#f472b6',
          500: '#ff0066',
          600: '#ec4899',
          700: '#be185d',
          800: '#9d174d',
          900: '#831843',
        },
        orange: {
          400: '#fb923c',
          500: '#ffaa00',
          600: '#ea580c',
        },
        dark: {
          50: '#fafafa',
          100: '#f5f5f5',
          200: '#e5e5e5',
          300: '#d4d4d4',
          400: '#a3a3a3',
          500: '#737373',
          600: '#525252',
          700: '#404040',
          800: '#262626',
          850: '#1a1a1a', 
          900: '#171717',
          950: '#0f0f0f', 
        },
        // Core Design Tokens
        void: '#050505',
        substrate: '#0a0a0a',
        membrane: '#1a1a1a',
        'glass-bg': 'rgba(0, 0, 0, 0.6)',
        'glass-border': 'rgba(255, 255, 255, 0.1)',
        // Semantic aliases
        accent: '#a855f7', // Maps to purple-500
        secondary: '#00cc6a', // Maps to primary-600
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
        'glow-green': '0 0 30px rgba(0, 255, 136, 0.4)',
        'glow-purple': '0 0 30px rgba(168, 85, 247, 0.4)',
        'glow-pink': '0 0 30px rgba(255, 0, 102, 0.3)',
        'glass': '0 8px 32px 0 rgba(0, 0, 0, 0.8)',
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
