export const designTokens = {
  colors: {
    primary: '#00FF88', // Green for growth
    danger: '#FF0066', // Red for danger
    mutation: '#6600FF', // Purple for mutation
    warning: '#FFAA00', // Orange for warning
    void: '#0a0a0a', // Dark background
    substrate: '#1a1a1a', // Mid-dark layer
    membrane: '#2a2a2a', // Lighter dark layer
  },
  spacing: {
    molecular: '4px', // xs
    cellular: '8px', // sm
    tissue: '16px', // md
    organ: '24px', // lg
    organism: '32px', // xl
  },
  borderRadius: {
    sharp: '4px',
    soft: '8px',
    smooth: '16px',
    organic: '24px',
  },
  typography: {
    scale: {
      xs: '0.75rem',
      sm: '0.875rem',
      base: '1rem',
      lg: '1.125rem',
      xl: '1.25rem',
    },
  },
  components: {
    buttons: {
      primary: 'bg-primary text-black rounded-soft px-organ py-cellular font-bold',
      secondary: 'border border-primary text-primary bg-substrate rounded-soft px-organ py-cellular',
      danger: 'bg-danger text-white rounded-smooth px-organ py-cellular',
      mutation: 'bg-mutation text-white rounded-organic px-organ py-cellular',
      glitch: 'bg-void text-warning rounded-sharp px-organ py-cellular flex items-center animate-pulse',
    },
    inputs: 'border border-membrane bg-substrate rounded-soft px-cellular py-xs text-base',
    badges: 'bg-primary text-black rounded-sharp px-xs py-xs text-xs',
    avatars: 'bg-membrane rounded-full w-8 h-8',
  },
  states: {
    active: 'opacity-100 ring-2 ring-primary',
    processing: 'opacity-50 cursor-wait animate-spin',
    disabled: 'bg-[#3a3a3a] text-[#333333] border border-[#333333] cursor-not-allowed',
    default: 'opacity-80 hover:opacity-100',
  },
  surfaces: {
    card: 'bg-substrate border border-membrane rounded-smooth shadow-lg',
    overlay: 'bg-void/40 backdrop-blur-sm rounded-organic',
  },
  motion: {
    systems: 'transition-all duration-300 ease-in-out',
  },
};
