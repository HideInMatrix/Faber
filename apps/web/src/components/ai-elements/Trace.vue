<script setup lang="ts">
import { ref, watch } from 'vue'
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceLine, TraceTitle,
} from '@/components/ui/trace'

const props = defineProps<{ expanded?: boolean; terminal?: boolean; title: string; detail?: string; fullDetail?: string; status: string; running: boolean; failed: boolean }>()
const open = ref(!!props.expanded)
watch(() => props.expanded, value => { open.value = !!value })
</script>

<template>
  <Trace class="rounded-lg">
    <TraceCollapsible v-model:open="open">
      <TraceCollapsibleTrigger class="w-full rounded-md px-1.5 py-1 hover:bg-accent/60">
        <TraceLine v-bind="failed ? { status: 'error' as const } : running ? { status: 'running' as const } : {}" class="w-full flex-1 items-center text-xs leading-4">
          <TraceTitle class="leading-4">
            <span class="font-medium" :class="running ? 'qc-thinking-shimmer' : 'text-foreground'">{{ title }}</span>
          </TraceTitle>
          <span
            v-if="detail"
            :title="fullDetail || detail"
            class="min-w-0 flex-1 truncate font-mono text-[11px] leading-4 text-text-muted"
            :class="{ 'sr-only': terminal && open }"
          >{{ detail }}</span>
          <span v-else class="flex-1" />
          <TraceDescription
            v-if="status"
            v-bind="{ role: 'status' }"
            class="shrink-0 leading-4"
            :class="{ 'text-danger': failed }"
          >{{ status }}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="px-1.5 py-1.5 text-xs [overflow-wrap:anywhere]">
        <slot />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
