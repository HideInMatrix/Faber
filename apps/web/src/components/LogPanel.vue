<script setup lang="ts">
import { computed } from 'vue'
import { Terminal } from '@lucide/vue'
import { dateLocale, t } from '../composables/useLocale'
import type { LogEntryDto } from '../types'

const props = defineProps<{ logs: LogEntryDto[] }>()
const formatter = computed(() => new Intl.DateTimeFormat(dateLocale.value, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }))
const rows = computed(() => props.logs.map(entry => {
  const match = /^\[(debug|info|warn|error)\] /.exec(entry.message)
  const level = match?.[1] ?? ''
  const date = new Date(entry.time * 1000)
  return {
    id: entry.id,
    time: Number.isFinite(date.getTime()) ? formatter.value.format(date) : '—',
    level: level.toUpperCase(),
    message: match ? entry.message.slice(match[0].length) : entry.message,
    tone: level === 'warn' ? 'text-warning' : level === 'error' ? 'text-destructive' : 'text-muted-foreground',
  }
}))
</script>

<template>
  <section class="qc-panel overflow-hidden">
    <div class="flex min-h-12 items-center justify-between gap-2 border-b border-border bg-secondary px-4 text-sm">
      <span class="flex items-center gap-2 font-semibold"><Terminal :size="16" aria-hidden="true" />{{ t('运行输出') }}</span>
      <span class="text-xs text-muted-foreground tabular-nums">{{ t('共 {count} 条', { count: logs.length }) }}</span>
    </div>
    <div class="min-h-52 select-text px-4 pb-4 pt-2 font-mono text-xs leading-5" :aria-label="t('运行输出')">
      <div v-for="row in rows" :key="row.id" class="qc-log-row">
        <time class="tabular-nums text-muted-foreground">{{ row.time }}</time>
        <span :class="row.tone">{{ row.level }}</span>
        <span class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ row.message }}</span>
      </div>
      <p v-if="!rows.length" class="py-6 font-sans text-sm text-muted-foreground">{{ t('暂无运行日志') }}</p>
    </div>
  </section>
</template>
