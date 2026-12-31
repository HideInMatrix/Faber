import { defineConfig, presetWind4 } from 'unocss'
import { presetShadcn } from 'unocss-preset-shadcn'

export default defineConfig({
  presets: [
    presetWind4({
      preflights: {
        reset: true,
        theme: true,
      },
    }),
    presetShadcn(
      {
        color: 'blue',
      },
      {
        componentLibrary: 'reka',
      },
    ),
  ],
  content: {
    pipeline: {
      include: [
        /\.(vue|svelte|[jt]sx|mdx?|astro|elm|php|phtml|html)($|\?)/,
        '(components|src)/**/*.{js,ts}',
      ],
    },
  },
  theme: {
    font: {
      sans: 'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif',
      serif: '"Songti SC", "Noto Serif SC", Georgia, "Times New Roman", serif',
      mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    },
    colors: {
      success: 'var(--success)',
      'success-bg': 'var(--success-bg)',
      warning: 'var(--warning)',
      'warning-bg': 'var(--warning-bg)',
      danger: 'var(--danger)',
      'danger-bg': 'var(--danger-bg)',
      terracotta: 'var(--terracotta)',
      link: 'var(--link)',
      'text-muted': 'var(--text-muted)',
      'border-control': 'var(--border-control)',
      'border-strong': 'var(--border-strong)',
    },
  },
})
