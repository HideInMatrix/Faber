<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  Brain, ChevronRight, Clock3, Folder, ListChecks,
  MessageSquareText, Monitor, Search, Terminal as TerminalIcon, Wrench,
} from '@lucide/vue'
import type { ChatActivity, ChatToolActivity, ChatTurn } from '@micromatrix/control-plane'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Timeline, TimelineItem } from '@/components/ui/timeline'
import { t } from '@/composables/useLocale'
import ChatMarkdown from '../chat/ChatMarkdown'
import Reasoning from './Reasoning.vue'
import SpinnerAnimationRow from './SpinnerAnimationRow.vue'
import Task from './Task.vue'
import Tool from './Tool.vue'
import { formatWorkDuration } from './toolLabel'

const props = defineProps<{
  answer: string
  streaming: boolean
  stopping?: boolean
  status?: ChatTurn['status']
  durationMs?: number
  startedAt?: number | null
  activities: ChatActivity[]
}>()

const open = ref(props.streaming)
const now = ref(Date.now())
const fallbackStart = ref<number | null>(props.streaming ? Date.now() : null)
let timer: number | undefined

function stopTimer() {
  if (timer !== undefined) {
    window.clearInterval(timer)
    timer = undefined
  }
}

watch(() => props.streaming, streaming => {
  open.value = streaming
  if (streaming) {
    now.value = Date.now()
    fallbackStart.value = props.startedAt ?? now.value
    stopTimer()
    timer = window.setInterval(() => { now.value = Date.now() }, 250)
  } else {
    stopTimer()
  }
}, { immediate: true })

onBeforeUnmount(stopTimer)

type ProcessPart = string | ChatActivity | ChatToolActivity[]

const split = computed(() => {
  const processParts: ProcessPart[] = []
  let cursor = 0
  for (const activity of props.activities) {
    const offset = Math.max(cursor, Math.min(activity.offset, props.answer.length))
    if (cursor < offset) {
      const chunk = props.answer.slice(cursor, offset)
      if (chunk.trim()) processParts.push(chunk)
    }
    const previous = processParts.at(-1)
    if (activity.kind === 'tool' && Array.isArray(previous) && previous[0]?.name === activity.name) {
      previous.push(activity)
    } else if (activity.kind === 'tool' && previous && typeof previous !== 'string' && !Array.isArray(previous)
      && previous.kind === 'tool' && previous.name === activity.name) {
      processParts[processParts.length - 1] = [previous, activity]
    } else {
      processParts.push(activity)
    }
    cursor = offset
  }
  const finalAnswer = cursor < props.answer.length ? props.answer.slice(cursor) : ''
  return { processParts, finalAnswer }
})

const toolCount = computed(() => props.activities.filter(item => item.kind === 'tool').length)
const hasRunningTool = computed(() => props.activities.some(item => item.kind === 'tool' && item.status === 'running'))
const hasRunningActivity = computed(() => props.activities.some(item => item.status === 'running'))
const showActiveHeader = computed(() => props.streaming && (hasRunningActivity.value || !split.value.finalAnswer.trim()))

const activeLabel = computed(() => {
  if (props.stopping) return t('正在停止')
  return hasRunningTool.value ? t('正在调用工具') : t('正在思考')
})

const fallbackLabel = computed(() => t('{count} 步过程', { count: split.value.processParts.length }))

const elapsedMs = computed<number | undefined>(() => {
  if (props.streaming) {
    const start = props.startedAt ?? fallbackStart.value ?? now.value
    return Math.max(0, now.value - start)
  }
  if (props.durationMs !== undefined) return props.durationMs
  let sum = 0
  let found = false
  for (const activity of props.activities) {
    if (typeof activity.durationMs === 'number') {
      sum += activity.durationMs
      found = true
    }
  }
  return found ? sum : undefined
})

const durationText = computed(() => elapsedMs.value === undefined
  ? ''
  : t('已工作 {duration}', { duration: formatWorkDuration(elapsedMs.value, { live: props.streaming }) }))

function stepStatus(part: ProcessPart): 'running' | 'complete' | 'error' | 'stopped' {
  if (typeof part === 'string') return 'complete'
  if (Array.isArray(part)) {
    if (part.some(item => item.status === 'error')) return 'error'
    return part.at(-1)?.status ?? 'complete'
  }
  return part.status
}

function stepIcon(part: ProcessPart) {
  if (typeof part === 'string') return MessageSquareText
  if (Array.isArray(part)) return ListChecks
  if (part.kind === 'reasoning') return Brain
  const name = part.name
  if (name.startsWith('computer_')) return Monitor
  if (name === 'bash') return TerminalIcon
  if (name.endsWith('_search')) return Search
  return ['write', 'read', 'edit', 'ls', 'find', 'grep'].includes(name) ? Folder : Wrench
}

function publicContext(next: ProcessPart | undefined) {
  if (typeof next === 'string') {
    const line = next.trim().split('\n', 1)[0] ?? ''
    return { excerpt: line.length > 160 ? line.slice(0, 160) + '…' : line }
  }
  const tool = Array.isArray(next) ? next[0] : next
  return tool?.kind === 'tool' ? { nextTool: tool.name } : {}
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-2.5">
    <Collapsible v-model:open="open" class="min-w-0 rounded-xl border border-border bg-[oklch(var(--qc-chat-tool))]">
      <CollapsibleTrigger
        class="group/process flex w-full cursor-pointer items-center gap-2 rounded-xl border-0 bg-transparent px-3.5 py-2 text-left text-xs text-muted-foreground outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <template v-if="showActiveHeader">
          <SpinnerAnimationRow :label="activeLabel" :stopping="Boolean(stopping)" class="min-w-0 shrink-0" />
          <span v-if="durationText" role="status" class="shrink-0 tabular-nums text-[11.5px] leading-4 text-text-muted">· {{ durationText }}</span>
        </template>
        <template v-else>
          <Clock3
            :size="14"
            class="shrink-0"
            :class="status === 'error' ? 'text-danger' : 'text-muted-foreground'"
            aria-hidden="true"
          />
          <span
            role="status"
            class="min-w-0 truncate font-medium tabular-nums"
            :class="status === 'error' ? 'text-danger' : 'text-foreground'"
          >{{ durationText || fallbackLabel }}</span>
          <span v-if="toolCount > 0" class="shrink-0 text-[11.5px] text-text-muted">· {{ t('{count} 次工具调用', { count: toolCount }) }}</span>
          <span v-if="status === 'error'" class="shrink-0 text-[11.5px] text-danger">· {{ t('执行中断') }}</span>
          <span v-else-if="!streaming && status === 'stopped'" class="shrink-0 text-[11.5px] text-text-muted">· {{ t('已停止') }}</span>
        </template>
        <span class="flex-1" />
        <ChevronRight
          :size="14"
          class="shrink-0 text-text-muted transition-transform duration-150 group-aria-expanded/process:rotate-90"
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsibleContent class="overflow-hidden duration-200 data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <Timeline class="border-t border-border/80 px-3 py-2.5">
          <TimelineItem v-for="(part, index) in split.processParts" :key="index" :status="stepStatus(part)">
            <template #icon>
              <component :is="stepIcon(part)" :size="11" />
            </template>
            <ChatMarkdown v-if="typeof part === 'string'" :source="part" :rich="!streaming" class="px-1 py-0.5 text-[13px] text-muted-foreground" />
            <Task v-else-if="Array.isArray(part)" :items="part" />
            <Reasoning v-else-if="part.kind === 'reasoning'" :item="part" v-bind="publicContext(split.processParts[index + 1] ?? (split.finalAnswer.trim() ? split.finalAnswer : undefined))" />
            <Tool v-else :item="part" />
          </TimelineItem>
        </Timeline>
      </CollapsibleContent>
    </Collapsible>

    <ChatMarkdown v-if="split.finalAnswer.trim()" :source="split.finalAnswer" :rich="!streaming" class="min-w-0 pt-[1.5px]" />
  </div>
</template>
