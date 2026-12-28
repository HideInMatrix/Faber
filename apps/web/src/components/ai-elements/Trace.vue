<script setup lang="ts">
import type { Component } from 'vue'
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace'

defineProps<{ expanded?: boolean; terminal?: boolean; icon: Component; title: string; detail?: string; status: string; running: boolean; failed: boolean }>()
</script>

<template>
  <Trace>
    <TraceCollapsible v-slot="{ open }" :default-open="!!expanded">
      <TraceCollapsibleTrigger class="w-full px-2 py-2 hover:bg-accent">
        <TraceLine v-bind="failed ? {status: 'error' as const} : running ? {status: 'running' as const} : {}" class="w-full flex-1 text-xs">
          <TraceIcon>
            <component :is="icon" :size="15" />
          </TraceIcon>
          <TraceTitle class="flex-1 whitespace-normal text-clip overflow-visible [overflow-wrap:anywhere]">
            <span class="font-medium text-foreground">{{ title }}</span>
            <span v-if="detail" class="ml-1 font-mono" :class="{ 'sr-only': terminal && open, 'whitespace-pre-wrap': terminal }">{{ detail }}</span>
          </TraceTitle>
          <TraceDescription v-bind="{ role: 'status' }" :class="{ 'text-destructive': failed, 'motion-safe:animate-pulse': running }">{{ status }}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="ml-4 border-border text-xs [overflow-wrap:anywhere]">
        <slot />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
