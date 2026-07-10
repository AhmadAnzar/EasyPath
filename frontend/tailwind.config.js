/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f4f7fb',
          100: '#e8eef6',
          200: '#cbdbe9',
          300: '#9dbcd8',
          400: '#6898c2',
          500: '#457ba9',
          600: '#34618d',
          700: '#2b4e72',
          800: '#264361',
          900: '#233a52',
          950: '#172537',
        }
      }
    },
  },
  plugins: [],
}
