/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          dark:   '#0F172A',  // RGB(15,23,42)  — azul principal
          mid:    '#4B5563',  // RGB(75,85,99)  — complementario
          light:  '#F9FAFB',  // RGB(249,250,251)
          border: '#D1D5DB',  // RGB(209,213,219)
          accent: '#3B82F6',  // azul acción (contrasta con dark)
          ok:     '#10B981',  // verde éxito
          warn:   '#F59E0B',  // ámbar advertencia
          error:  '#EF4444',  // rojo error
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
    },
  },
  plugins: [],
};
