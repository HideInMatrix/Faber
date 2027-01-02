<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch, type ComponentPublicInstance } from 'vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import {
  Brain, ChevronRight, Folder, ListChecks,
  MessageSquareText, Monitor, Search, Terminal as TerminalIcon, Wrench,
} from '@lucide/vue'
import type { ChatActivity, ChatToolActivity, ChatTurn } from '@micromatrix/control-plane'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Timeline, TimelineItem } from '@/components/ui/timeline'
import { t } from '@/composables/useLocale'
import ChatMarkdown from '../chat/ChatMarkdown.vue'
import Reasoning from './Reasoning.vue'
import Task from './Task.vue'
import ThinkingDots from './ThinkingDots.vue'
import Tool from './Tool.vue'
import { classifyActivityPhase, classifyToolPhase, type ThinkingPhase } from './thinkingPhase'
import { formatWorkDuration, toolLabel } from './toolLabel'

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
  let lastToolIndex = -1
  for (let i = 0; i < props.activities.length; i++) {
    if (props.activities[i]?.kind === 'tool') lastToolIndex = i
  }
  let cursor = 0
  for (const [index, activity] of props.activities.entries()) {
    if (index <= lastToolIndex) {
      const offset = Math.max(cursor, Math.min(activity.offset, props.answer.length))
      if (cursor < offset) {
        const chunk = props.answer.slice(cursor, offset)
        if (chunk.trim()) processParts.push(chunk)
      }
      cursor = offset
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
  }
  const finalAnswer = cursor < props.answer.length ? props.answer.slice(cursor) : ''
  return { processParts, finalAnswer }
})

const visibleParts = computed(() =>
  split.value.processParts.filter(part => {
    if (typeof part === 'string' || Array.isArray(part)) return true
    if (part.kind === 'reasoning' && part.status === 'running' && !part.summary?.trim()) return false
    return true
  }),
)

function partKey(part: ProcessPart, index: number): string | number {
  if (typeof part === 'string') return `text-${index}`
  if (Array.isArray(part)) return `group-${part[0]?.id ?? index}`
  return `${part.kind}-${part.id}`
}

const timelineScroll = shallowRef<HTMLElement | null>(null)
const followBottom = ref(true)

const stepVirtualizer = useVirtualizer(computed(() => {
  const parts = visibleParts.value
  const active = open.value && parts.length > 0
  return {
    count: parts.length,
    getScrollElement: () => (active ? timelineScroll.value : null),
    getItemKey: (index: number) => {
      const part = parts[index]
      return part === undefined ? index : partKey(part, index)
    },
    estimateSize: () => 28,
    overscan: 6,
  }
}))

const virtualRows = computed(() => {
  const parts = visibleParts.value
  return stepVirtualizer.value.getVirtualItems().flatMap(row => {
    const part = parts[row.index]
    return part === undefined ? [] : [{ row, part }]
  })
})

function measureStep(element: Element | ComponentPublicInstance | null) {
  const node = element instanceof HTMLElement
    ? element
    : element && '$el' in element && element.$el instanceof HTMLElement
      ? element.$el
      : null
  stepVirtualizer.value.measureElement(node)
}

function onTimelineScroll() {
  const el = timelineScroll.value
  if (!el) return
  followBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight <= 24
}

watch(() => props.streaming, streaming => {
  if (streaming) followBottom.value = true
})

watch([() => visibleParts.value.length, open, () => props.streaming], async () => {
  if (!open.value || !props.streaming || !followBottom.value || visibleParts.value.length === 0) return
  await nextTick()
  const el = timelineScroll.value
  if (el && followBottom.value) el.scrollTop = el.scrollHeight
}, { flush: 'post' })

function reasoningHeadline(summary: string | undefined): string {
  if (!summary) return ''
  const lines = summary
    .split('\n')
    .map(line => line.replace(/^\s*(?:#+|>|[-*+]\s+|\d+\.\s+)/, '').replaceAll('**', '').trim())
    .filter(Boolean)
  const lastLine = lines.at(-1) ?? ''
  if (!lastLine) return ''
  return lastLine.length > 96 ? `${lastLine.slice(0, 96)}…` : lastLine
}

const toolCount = computed(() => props.activities.filter(item => item.kind === 'tool').length)
const runningTool = computed<ChatToolActivity | undefined>(() => {
  for (let i = props.activities.length - 1; i >= 0; i--) {
    const item = props.activities[i]
    if (item?.kind === 'tool' && item.status === 'running') return item
  }
  return undefined
})
const latestReasoningHeadline = computed(() => {
  for (let i = props.activities.length - 1; i >= 0; i--) {
    const item = props.activities[i]
    if (item?.kind === 'reasoning') {
      const headline = reasoningHeadline(item.summary)
      if (headline) return headline
    }
  }
  return ''
})

const hasRunningActivity = computed(() => props.activities.some(item => item.status === 'running'))
const showActiveHeader = computed(() => props.streaming && (hasRunningActivity.value || !split.value.finalAnswer.trim()))

const activeHeadline = computed(() => {
  if (props.stopping) return t('正在停止')
  if (runningTool.value) return toolLabel(runningTool.value.name)
  if (latestReasoningHeadline.value) return latestReasoningHeadline.value
  return t('正在思考')
})

const activePhase = computed<ThinkingPhase>(() => {
  if (props.stopping) return 'stopping'
  if (runningTool.value) return classifyToolPhase(runningTool.value)
  if (props.activities.some(item => item.kind === 'reasoning' && item.status === 'running')) return 'thinking'
  if (split.value.finalAnswer.trim()) return 'responding'
  return 'thinking'
})

function stepPhase(part: ProcessPart): ThinkingPhase {
  if (props.stopping) return 'stopping'
  if (typeof part === 'string') return 'responding'
  if (Array.isArray(part)) {
    let target: ChatToolActivity | undefined
    for (let i = part.length - 1; i >= 0; i--) {
      if (part[i]?.status === 'running') {
        target = part[i]
        break
      }
    }
    target ??= part.at(-1)
    return target ? classifyToolPhase(target) : 'executing'
  }
  return classifyActivityPhase(part)
}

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

const liveDurationLabel = computed(() => {
  if (elapsedMs.value === undefined || elapsedMs.value < 1000) return ''
  return formatWorkDuration(elapsedMs.value, { live: true })
})

const completedDuration = computed(() =>
  elapsedMs.value === undefined ? '' : formatWorkDuration(elapsedMs.value, { live: false }),
)

const completedHeadline = computed(() => {
  if (toolCount.value === 0) {
    if (latestReasoningHeadline.value) return latestReasoningHeadline.value
    if (completedDuration.value) return t('思考了 {duration}', { duration: completedDuration.value })
    return t('思考过程')
  }
  return completedDuration.value
    ? t('已工作 {duration}', { duration: completedDuration.value })
    : t('{count} 步过程', { count: visibleParts.value.length })
})

const showCardDurationHeading = computed(() =>
  !showActiveHeader.value && toolCount.value === 0 && Boolean(latestReasoningHeadline.value) && Boolean(completedDuration.value),
)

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
  <div class="flex min-w-0 flex-col gap-2">
    <Collapsible v-model:open="open" :disabled="visibleParts.length === 0" class="min-w-0">
      <CollapsibleTrigger
        class="group/process inline-flex max-w-full items-center gap-2 rounded-lg border-0 bg-transparent px-0.5 py-1 text-left text-[13px] leading-5 text-muted-foreground outline-none transition-colors enabled:cursor-pointer enabled:hover:text-foreground disabled:cursor-default disabled:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <template v-if="showActiveHeader">
          <ThinkingDots :size="16" :phase="activePhase" :paused="Boolean(stopping)" class="shrink-0" />
          <Transition name="qc-thinking-label" mode="out-in">
            <span
              :key="activeHeadline"
              class="min-w-0 truncate font-normal"
              :class="stopping ? 'text-muted-foreground opacity-75' : 'qc-thinking-shimmer'"
            >{{ activeHeadline }}</span>
          </Transition>
          <span v-if="liveDurationLabel" role="status" class="shrink-0 tabular-nums text-xs text-text-muted">{{ liveDurationLabel }}</span>
        </template>
        <template v-else>
          <span
            role="status"
            class="min-w-0 truncate"
            :class="status === 'error' ? 'text-danger' : 'text-muted-foreground group-hover/process:text-foreground'"
          >{{ completedHeadline }}</span>
          <span v-if="toolCount > 0" class="shrink-0 text-xs text-text-muted">· {{ t('{count} 次工具调用', { count: toolCount }) }}</span>
          <span v-if="status === 'error'" class="shrink-0 text-xs text-danger">· {{ t('执行中断') }}</span>
          <span v-else-if="!streaming && status === 'stopped'" class="shrink-0 text-xs text-text-muted">· {{ t('已停止') }}</span>
        </template>
        <ChevronRight
          v-if="visibleParts.length > 0"
          :size="13"
          class="shrink-0 text-text-muted transition-transform duration-150 group-aria-expanded/process:rotate-90"
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsibleContent
        v-if="visibleParts.length > 0"
        class="overflow-hidden duration-200 data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down"
      >
        <div class="mt-1.5 rounded-xl border border-border bg-[oklch(var(--qc-chat-tool))]">
          <div v-if="showCardDurationHeading" class="px-3.5 pt-2.5 pb-0.5 text-xs text-text-muted">
            {{ t('思考了 {duration}', { duration: completedDuration }) }}
          </div>
          <div
            ref="timelineScroll"
            data-slot="timeline-scroll"
            class="max-h-[420px] overflow-y-auto overscroll-contain px-3 py-2.5"
            @scroll="onTimelineScroll"
          >
            <Timeline class="w-full" :style="{ height: stepVirtualizer.getTotalSize() + 'px' }">
              <TimelineItem
                v-for="{ row, part } in virtualRows"
                :key="String(row.key)"
                :ref="measureStep"
                :data-index="row.index"
                :status="stepStatus(part)"
                :last="row.index === visibleParts.length - 1"
                class="absolute inset-x-0 top-0"
                :style="{ transform: 'translateY(' + row.start + 'px)' }"
              >
                <template #icon>
                  <ThinkingDots v-if="stepStatus(part) === 'running'" :size="13" :phase="stepPhase(part)" :paused="Boolean(stopping)" />
                  <component :is="stepIcon(part)" v-else :size="13" />
                </template>
                <ChatMarkdown v-if="typeof part === 'string'" :source="part" :streaming="streaming && row.index === visibleParts.length - 1" class="px-1 py-0.5 text-[13px] text-muted-foreground" />
                <Task v-else-if="Array.isArray(part)" :items="part" :streaming="streaming" />
                <Reasoning v-else-if="part.kind === 'reasoning'" :item="part" v-bind="publicContext(visibleParts[row.index + 1] ?? (split.finalAnswer.trim() ? split.finalAnswer : undefined))" />
                <Tool v-else :item="part" />
              </TimelineItem>
            </Timeline>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>

    <ChatMarkdown v-if="split.finalAnswer.trim()" :source="split.finalAnswer" :streaming="streaming" class="min-w-0 pt-[1.5px] text-[14.5px]" />
  </div>
</template>
