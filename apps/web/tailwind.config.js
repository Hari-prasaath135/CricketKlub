/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        subtle: 'var(--bg-subtle)',
        soft: 'var(--border-soft)',
        ink: 'var(--text-primary)',
        'ink-secondary': 'var(--text-secondary)',
        'ink-muted': 'var(--text-muted)',
        primary: 'var(--accent-primary)',
        'primary-hover': 'var(--accent-primary-hover)',
        'primary-soft': 'var(--accent-primary-soft)',
        secondary: 'var(--accent-secondary)',
        'secondary-soft': 'var(--accent-secondary-soft)',
        warm: 'var(--accent-warm)',
        'warm-soft': 'var(--accent-warm-soft)',
        danger: 'var(--accent-danger)',
        'danger-soft': 'var(--accent-danger-soft)',
        completed: 'var(--accent-completed)',
        'completed-soft': 'var(--accent-completed-soft)',
      },
    },
  },
  plugins: [],
};
