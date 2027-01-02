<script setup lang="ts">
import { Badge } from '@/components/ui/badge'
import { t } from '@/composables/useLocale'
import type { TestSummary } from './terminalParse'

defineProps<{ summary: TestSummary }>()
</script>

<template>
  <div data-test-results class="mb-2 min-w-0">
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="font-medium text-foreground">{{ summary.runner }}</span>
      <Badge variant="success">{{ t('{count} 通过', { count: summary.passed }) }}</Badge>
      <Badge variant="danger">{{ t('{count} 失败', { count: summary.failed }) }}</Badge>
      <Badge v-if="summary.skipped !== undefined" class="text-text-muted">{{ t('{count} 跳过', { count: summary.skipped }) }}</Badge>
    </div>
    <ul v-if="summary.failingNames?.length" class="mt-1.5 space-y-1 pl-4 text-danger [overflow-wrap:anywhere]">
      <li v-for="name in summary.failingNames.slice(0, 8)" :key="name">{{ name }}</li>
      <li v-if="summary.failingNames.length > 8">{{ t('另有 {count} 项', { count: summary.failingNames.length - 8 }) }}</li>
    </ul>
  </div>
</template>
