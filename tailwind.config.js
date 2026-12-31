/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"DM Sans"', '"Noto Sans Thai"', '"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        yimory: {
          bg: '#FCF9F5',
          surface: '#FFFFFF',
          sand: '#F5EDE4',
          border: '#E9DFD3',
          ink: '#5A4032',
          brown: '#6F513F',
          muted: '#8E7769',
          coral: '#E28971',
          'coral-hover': '#D2755C',
          'coral-soft': '#FDF1ED',
          sun: '#F7B538',
          'sun-soft': '#FEF7E6',
        },
      },
      boxShadow: {
        soft: '0 4px 20px rgba(90, 64, 50, 0.06)',
        frame: '0 12px 32px rgba(90, 64, 50, 0.09)',
      },
      keyframes: {
        'yimory-float': {
          '0%, 100%': { transform: 'translateY(0px) rotate(-3deg)' },
          '50%': { transform: 'translateY(-7px) rotate(3deg)' },
        },
        'yimory-pulse-ring': {
          '0%': { transform: 'scale(0.88)', opacity: '0.65' },
          '70%': { transform: 'scale(1.22)', opacity: '0' },
          '100%': { transform: 'scale(1.22)', opacity: '0' },
        },
        'yimory-pop': {
          '0%': { transform: 'scale(0.6)', opacity: '0' },
          '65%': { transform: 'scale(1.08)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        'yimory-check-circle': {
          '0%': { strokeDashoffset: '150' },
          '100%': { strokeDashoffset: '0' },
        },
        'yimory-check-mark': {
          '0%': { strokeDashoffset: '48' },
          '100%': { strokeDashoffset: '0' },
        },
      },
      animation: {
        'yimory-float': 'yimory-float 2.2s ease-in-out infinite',
        'yimory-pulse-ring': 'yimory-pulse-ring 2.2s cubic-bezier(0.24, 0, 0.38, 1) infinite',
        'yimory-pop': 'yimory-pop 0.45s cubic-bezier(0.22, 1, 0.36, 1) forwards',
        'yimory-check-circle': 'yimory-check-circle 0.55s cubic-bezier(0.65, 0, 0.45, 1) forwards',
        'yimory-check-mark': 'yimory-check-mark 0.35s 0.25s cubic-bezier(0.65, 0, 0.45, 1) forwards',
      },
    },
  },
  plugins: [],
};
