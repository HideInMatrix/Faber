<script setup lang="ts">
import { computed } from 'vue'
import { Folder, Monitor, Search, Terminal as TerminalIcon, Wrench, ShieldCheck } from '@lucide/vue'
import type { ChatToolActivity } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import { elapsedLabel, toolLabel } from './toolLabel'
import { Item, ItemContent, ItemMedia } from '@/components/ui/item'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import Trace from './Trace.vue'
import Terminal from './Terminal.vue'

const props = defineProps<{ item: ChatToolActivity }>()
const states = { running: '执行中…', complete: '已完成', error: '执行失败', stopped: '已停止' }
const approvals = { reviewing: 'AI 审核中', queued: '等待批准', allowed: '已批准', denied: '已拒绝', cancelled: '审批已取消', timed_out: '审批超时', stopped: '审批已停止' }
const last = computed(() => props.item.approvals.at(-1))
const status = computed(() => {
  const approval = last.value?.status
  if (approval && approval !== 'allowed') return t(approvals[approval])
  if (props.item.status === 'complete' && props.item.count !== undefined && props.item.name.endsWith('_search')) {
    return t('{count} 条结果', {count: props.item.count})
  }
  return t(states[props.item.status])
})
const icon = computed(() => {
  const name = props.item.name
  if (name.startsWith('computer_')) return Monitor
  if (name === 'bash') return TerminalIcon
  if (name.endsWith('_search')) return Search
  return ['write','read','edit','ls','find','grep'].includes(name) ? Folder : Wrench
})
</script>

<template>
  <Trace :icon="icon" :title="toolLabel(item.name)" :terminal="item.name === 'bash'"
    :detail="item.detail" :status="status" :running="item.status === 'running'" :failed="item.status === 'error'">
    <div class="mb-1 flex flex-wrap justify-between gap-1">
      <code>{{ item.name }}</code>
      <span v-if="item.durationMs !== undefined">{{ elapsedLabel(item.durationMs) }}</span>
    </div>
    <Terminal v-if="item.name === 'bash'" :item="item" />
    <template v-if="item.input || (item.name !== 'bash' && item.detail)">
      <div class="my-1 font-medium">{{ t('调用参数') }}</div>
      <CodeBlock size="sm" class="mb-1 bg-secondary">
        <CodeBlockContent wrap class="max-h-[40vh] whitespace-pre-wrap [overflow-wrap:anywhere]">{{ item.input || item.detail }}</CodeBlockContent>
      </CodeBlock>
    </template>
    <p v-if="item.count !== undefined && item.name.startsWith('computer_')">
      {{ t(item.name === 'computer_targets' ? '发现 {count} 个目标' : '识别到 {count} 个交互元素', { count: item.count }) }}
    </p>
    <p v-else-if="item.count !== undefined && item.name !== 'bash' && !item.name.endsWith('_search')">{{ t('返回 {count} 行', {count: item.count}) }}</p>
    <p v-if="item.error" class="my-1 text-destructive">{{ t(item.error) }}</p>
    <template v-if="item.name !== 'bash' && item.output">
      <div class="my-1 font-medium">{{ t(item.error ? '错误详情' : '工具结果') }}</div>
      <CodeBlock size="sm" class="mb-1 bg-secondary">
        <CodeBlockContent wrap class="max-h-[55vh] whitespace-pre-wrap [overflow-wrap:anywhere]">{{ item.output }}</CodeBlockContent>
      </CodeBlock>
    </template>
    <Item v-for="(approval,i) in item.approvals" :key="i" variant="outline" size="sm" class="mt-1 gap-1.5 p-2 text-xs">
      <ItemMedia><ShieldCheck :size="14" aria-hidden="true" /></ItemMedia>
      <ItemContent>{{ t(approval.source === 'ai' ? 'AI 审核' : '人工审批') }} · {{ t(approvals[approval.status]) }}</ItemContent>
    </Item>
  </Trace>
</template>
