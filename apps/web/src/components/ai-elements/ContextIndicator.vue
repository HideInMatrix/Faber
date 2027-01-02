<script setup lang="ts">
import { computed } from 'vue'
import type { ChatContextUsage } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'

const props = defineProps<{ usage: ChatContextUsage }>()
const percent = computed(() => Math.floor(props.usage.ratio * 100 + 1e-9))
const color = computed(() => props.usage.ratio >= 0.9 ? 'var(--danger)' : props.usage.ratio >= 0.7 ? 'var(--warning)' : undefined)
const format = (n: number) => n < 1000 ? String(n) : Math.round(n / 100) / 10 + 'k'
const details = computed(() => {
  const { usedTokens, contextWindow, truncatedTurns, ratio } = props.usage
  const lines = [t('上下文占用约 {used} / {total} tokens', { used: format(usedTokens), total: format(contextWindow) })]
  if (truncatedTurns) lines.push(t('已省略 {count} 轮较早对话', { count: truncatedTurns }))
  if (ratio >= 0.7) lines.push(t('上下文占用较高，建议新建对话。'))
  return lines.join('\n')
})
</script>

<template>
  <span role="meter" :aria-label="details" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100"
    :title="details" :style="{ color }" class="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <circle cx="8" cy="8" r="6" opacity=".2" />
      <circle cx="8" cy="8" r="6" pathLength="100" :stroke-dasharray="usage.ratio * 100 + ' 100'" transform="rotate(-90 8 8)" />
    </svg>
    <span>{{ percent }}%</span>
  </span>
</template>
