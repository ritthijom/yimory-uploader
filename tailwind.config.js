/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '"Noto Sans Thai"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        yimory: {
          bg: '#FAF8F5',
          surface: '#FFFFFF',
          sand: '#F2EDE6',
          border: '#E6DFD5',
          ink: '#2C2A29',
          muted: '#7A746E',
          coral: '#D96B5C',
          'coral-hover': '#C65B4C',
          'coral-soft': '#FBF0EE',
        },
      },
      boxShadow: {
        soft: '0 2px 16px rgba(44, 42, 41, 0.05)',
        frame: '0 10px 30px rgba(44, 42, 41, 0.08)',
      },
    },
  },
  plugins: [],
};
