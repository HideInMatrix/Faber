<script setup lang="ts">
import { Brain } from '@lucide/vue'
import type { ChatReasoning } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import { elapsedLabel } from './toolLabel'
import Trace from './Trace.vue'

defineProps<{ item: ChatReasoning }>()
const states = { running: '思考中…', complete: '思考完成', error: '思考中断', stopped: '已停止' }
</script>

<template>
  <Trace :icon="Brain" :title="t(states[item.status])" :running="item.status === 'running'" :failed="item.status === 'error'"
    :status="item.durationMs === undefined ? '' : elapsedLabel(item.durationMs)">
    <p v-if="item.tokens">{{ t('模型报告了 {count} 个思考 token', {count: item.tokens}) }}</p>
    <p v-else>{{ t('模型未提供公开的思考摘要。') }}</p>
  </Trace>
</template>
