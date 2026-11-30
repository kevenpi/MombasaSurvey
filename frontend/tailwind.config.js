/** Mombasa County Department of Health – CHSIRS design tokens */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        coastal: { DEFAULT: '#893c1b', dark: '#6a2e15', light: '#fbece3' },   // Primary brand
        teal: { DEFAULT: '#346458', light: '#e6efeb' },                        // Public Health
        sky: { DEFAULT: '#9b441e', light: '#fff1e8' },                         // ICT digital accent
        gold: { DEFAULT: '#965117', light: '#fff1dc', dark: '#723d12' },       // Awards & alerts
        surface: '#f5f5f2',
        line: '#d8dcd6',
        ink: { DEFAULT: '#202622', soft: '#535e58' },
        ok: '#15803D',
        danger: '#B91C1C',
        tier1: '#346458', tier2: '#9b441e', tier3: '#893c1b',
      },
      fontFamily: { sans: ['"Public Sans"', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'] },
      minHeight: { tap: '48px' },
      fontSize: { kiosk: ['2rem', { lineHeight: '2.5rem' }] },
    },
  },
  plugins: [],
};
