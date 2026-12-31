<script setup lang="ts">
import type { Component } from 'vue'
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace'

defineProps<{ expanded?: boolean; terminal?: boolean; icon: Component; title: string; detail?: string; status: string; running: boolean; failed: boolean }>()
</script>

<template>
  <Trace class="mb-1 rounded-xl border border-border bg-secondary">
    <TraceCollapsible v-slot="{ open }" :default-open="!!expanded">
      <TraceCollapsibleTrigger class="w-full rounded-xl px-3.5 py-2 hover:bg-accent/60">
        <TraceLine v-bind="failed ? {status: 'error' as const} : running ? {status: 'running' as const} : {}" class="w-full flex-1 text-xs">
          <TraceIcon>
            <component :is="icon" :size="14" />
          </TraceIcon>
          <TraceTitle class="flex-1 whitespace-normal text-clip overflow-visible [overflow-wrap:anywhere]">
            <span class="font-medium text-foreground">{{ title }}</span>
            <span v-if="detail" class="ml-1.5 font-mono text-[11px] text-text-muted" :class="{ 'sr-only': terminal && open, 'whitespace-pre-wrap': terminal }">{{ detail }}</span>
          </TraceTitle>
          <TraceDescription v-bind="{ role: 'status' }" :class="{ 'text-danger': failed, 'motion-safe:animate-pulse': running }">{{ status }}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="ml-3 border-t border-border px-3 py-2 text-xs [overflow-wrap:anywhere]">
        <slot />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
