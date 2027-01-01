<script setup lang="ts">
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceLine, TraceTitle,
} from '@/components/ui/trace'
import SpinnerAnimationRow from './SpinnerAnimationRow.vue'

defineProps<{ expanded?: boolean; terminal?: boolean; title: string; detail?: string; status: string; running: boolean; failed: boolean }>()
</script>

<template>
  <Trace class="rounded-lg">
    <TraceCollapsible v-slot="{ open }" :default-open="!!expanded">
      <TraceCollapsibleTrigger class="w-full rounded-md px-1.5 py-1 hover:bg-accent/60">
        <TraceLine v-bind="failed ? { status: 'error' as const } : running ? { status: 'running' as const } : {}" class="w-full flex-1 items-center text-xs leading-4">
          <SpinnerAnimationRow v-if="running" :label="title" class="min-w-0 shrink-0" />
          <TraceTitle v-else class="leading-4">
            <span class="font-medium text-foreground">{{ title }}</span>
          </TraceTitle>
          <span
            v-if="detail"
            class="min-w-0 flex-1 truncate font-mono text-[11px] leading-4 text-text-muted"
            :class="{ 'sr-only': terminal && open, 'whitespace-pre-wrap': terminal }"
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
