<script setup lang="ts">
import { computed } from 'vue'
import { ListChecks } from '@lucide/vue'
import type { ChatToolActivity } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import { Trace as Steps } from '@/components/ui/trace'
import Trace from './Trace.vue'
import Tool from './Tool.vue'
import { toolLabel } from './toolLabel'

const props = defineProps<{ items: ChatToolActivity[] }>()
const current = computed(() => props.items.at(-1)!)
const failed = computed(() => props.items.some(item => item.status === 'error'))
</script>

<template>
  <Trace :icon="ListChecks" :title="toolLabel(current.name)" expanded
    :failed="failed" :running="current.status === 'running'" :status="t('连续调用 {count} 次', {count: items.length})">
    <Steps class="gap-1">
      <Tool v-for="item in items" :key="item.id" :item="item" />
    </Steps>
  </Trace>
</template>
