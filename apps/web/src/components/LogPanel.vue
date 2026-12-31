<script setup lang="ts">
import { computed } from 'vue'
import { Card } from '@/components/ui/card'
import { dateLocale, t } from '../composables/useLocale'
import type { LogEntryDto } from '../types'

const props = defineProps<{ logs: LogEntryDto[] }>()
const formatter = computed(() => new Intl.DateTimeFormat(dateLocale.value, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }))
const rows = computed(() => props.logs.map(entry => {
  const match = /^\[(debug|info|warn|error)\] /.exec(entry.message)
  const level = match?.[1] ?? 'info'
  const date = new Date(entry.time * 1000)
  return {
    id: entry.id,
    time: Number.isFinite(date.getTime()) ? formatter.value.format(date) : '—',
    level: level.toUpperCase(),
    message: match ? entry.message.slice(match[0].length) : entry.message,
    tone: level === 'warn' ? 'text-warning' : level === 'error' ? 'text-danger' : 'text-success',
  }
}))
</script>

<template>
  <Card as="section" class="overflow-hidden">
    <div v-if="!rows.length" class="p-10 text-center text-sm text-text-muted">
      {{ t('暂无日志') }}
    </div>
    <div v-else class="select-text divide-y divide-border font-mono text-xs" :aria-label="t('运行输出')">
      <div v-for="row in rows" :key="row.id" class="grid grid-cols-[64px_44px_minmax(0,1fr)] items-baseline gap-2 px-3.5 py-2.5 sm:grid-cols-[72px_52px_minmax(0,1fr)] sm:gap-3 sm:px-5 sm:py-3">
        <time class="tabular-nums text-text-muted">{{ row.time }}</time>
        <span class="font-semibold" :class="row.tone">{{ row.level }}</span>
        <span class="break-all whitespace-pre-wrap text-foreground">{{ row.message }}</span>
      </div>
    </div>
  </Card>
</template>
