export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#FBF7F3',
        'canvas-alt': '#F3EDE7',
        ink: '#251F3B',
        'ink-secondary': '#534A70',
        'ink-muted': '#7D7499',
        violet: {
          DEFAULT: '#6B52D6',
          deep: '#5B43C4',
          soft: '#EFEAFD',
          muted: '#CEC4F5',
        },
        sakura: {
          DEFAULT: '#F272AA',
          soft: '#FCE8F0',
          deep: '#8D2E55',
        },
        mint: {
          soft: '#E6F6EC',
          deep: '#1F6B43',
        },
        peach: {
          soft: '#FCEBE3',
          deep: '#8F3F24',
        },
        butter: {
          soft: '#FEF3D4',
          deep: '#7A5205',
        },
        sky: {
          soft: '#E8F2FE',
          deep: '#1E5394',
        },
      },
      fontFamily: {
        sans: ['Nunito', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        clay: '22px',
        'clay-lg': '28px',
      },
    },
  },
  plugins: [],
};
