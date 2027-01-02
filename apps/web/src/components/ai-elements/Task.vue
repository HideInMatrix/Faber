<script setup lang="ts">
import { computed } from 'vue'
import type { ChatToolActivity } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import { Trace as Steps } from '@/components/ui/trace'
import Trace from './Trace.vue'
import Tool from './Tool.vue'
import { toolLabel } from './toolLabel'

const props = defineProps<{ items: ChatToolActivity[]; streaming: boolean }>()
const current = computed(() => props.items.at(-1)!)
const counts = computed(() => {
  const result = { running: 0, complete: 0, error: 0, stopped: 0 }
  for (const item of props.items) result[item.status]++
  return result
})
const running = computed(() => props.streaming && counts.value.running > 0)
const summary = computed(() => {
  const { complete, error, stopped } = counts.value
  if (complete === props.items.length) return t('{count} 项已完成', { count: complete })
  return [
    complete && t('{count} 成功', { count: complete }),
    error && t('{count} 失败', { count: error }),
    stopped && t('{count} 已停止', { count: stopped }),
    counts.value.running && t('执行中'),
  ].filter(Boolean).join(' · ')
})
</script>

<template>
  <Trace :title="toolLabel(current.name)" :expanded="running"
    :failed="counts.error > 0" :running="running" :status="summary">
    <Steps class="gap-1">
      <Tool v-for="item in items" :key="item.id" :item="item" />
    </Steps>
  </Trace>
</template>
