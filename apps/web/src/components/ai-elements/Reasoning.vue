<script setup lang="ts">
import { Brain } from '@lucide/vue'
import type { ChatReasoning } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import { elapsedLabel } from './toolLabel'
import Trace from './Trace.vue'

defineProps<{ item: ChatReasoning; nextTool?: string; excerpt?: string }>()
const states = { running: '思考中…', complete: '思考完成', error: '思考中断', stopped: '已停止' }
</script>

<template>
  <Trace :icon="Brain" :title="t(states[item.status])" :running="item.status === 'running'" :failed="item.status === 'error'"
    :status="item.durationMs === undefined ? '' : elapsedLabel(item.durationMs)">
    <p v-if="item.summary" class="whitespace-pre-wrap">{{ item.summary }}</p>
    <p v-else-if="item.status === 'running'">{{ t('思考中…') }}</p>
    <p v-else-if="item.status === 'complete' && nextTool">{{ t('下一步调用 {tool}', { tool: nextTool }) }}</p>
    <p v-else-if="item.status === 'complete' && excerpt">{{ t('回答摘录') }} · {{ excerpt }}</p>
    <p v-else>{{ t('模型未提供公开的思考摘要。') }}</p>
  </Trace>
</template>
