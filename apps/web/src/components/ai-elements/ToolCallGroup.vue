<script setup lang="ts">
import { computed } from 'vue'
import type { ChatActivity, ChatToolActivity } from '@micromatrix/control-plane'
import ChatMarkdown from '../chat/ChatMarkdown'
import Reasoning from './Reasoning.vue'
import Task from './Task.vue'
import Tool from './Tool.vue'

const props = defineProps<{ answer: string; streaming: boolean; activities: ChatActivity[] }>()
const parts = computed(() => {
  const list: Array<string | ChatActivity | ChatToolActivity[]> = []
  let cursor = 0
  for (const activity of props.activities) {
    const offset = Math.max(cursor, Math.min(activity.offset, props.answer.length))
    if (cursor < offset) list.push(props.answer.slice(cursor, offset))
    const previous = list.at(-1)
    if (activity.kind === 'tool' && Array.isArray(previous) && previous[0]?.name === activity.name) {
      previous.push(activity)
    } else if (activity.kind === 'tool' && previous && typeof previous !== 'string' && !Array.isArray(previous)
      && previous.kind === 'tool' && previous.name === activity.name) {
      list[list.length - 1] = [previous, activity]
    } else list.push(activity)
    cursor = offset
  }
  if (cursor < props.answer.length) list.push(props.answer.slice(cursor))
  return list
})

function publicContext(next: (typeof parts.value)[number] | undefined) {
  if (typeof next === 'string') {
    const line = next.trim().split('\n', 1)[0] ?? ''
    return { excerpt: line.length > 160 ? line.slice(0, 160) + '…' : line }
  }
  const tool = Array.isArray(next) ? next[0] : next
  return tool?.kind === 'tool' ? { nextTool: tool.name } : {}
}
</script>

<template>
  <div class="grid min-w-0 grid-cols-1 gap-1">
    <template v-for="(part, index) in parts" :key="index">
      <ChatMarkdown v-if="typeof part === 'string'" :source="part" :rich="!streaming || index < parts.length - 1" />
      <Task v-else-if="Array.isArray(part)" :items="part" />
      <Reasoning v-else-if="part.kind === 'reasoning'" :item="part" v-bind="publicContext(parts[index + 1])" />
      <Tool v-else :item="part" />
    </template>
  </div>
</template>
