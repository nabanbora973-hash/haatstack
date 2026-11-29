/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        paper: '#FAF8F5',
        ink: '#141413',
        forest: {
          50: '#F2F7F4',
          100: '#DFECE4',
          600: '#1D5B43',
          700: '#164734',
          800: '#103527',
          900: '#0B241B',
        },
        clay: {
          50: '#FDF6F0',
          100: '#F9E6D8',
          600: '#C25929',
          700: '#9E451E',
        },
      },
    },
  },
  plugins: [],
};
