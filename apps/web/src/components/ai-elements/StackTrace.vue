<script setup lang="ts">
import { ref } from 'vue'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger } from '@/components/ui/trace'
import { Button } from '@/components/ui/button'
import { t } from '@/composables/useLocale'
import type { StackTrace } from './terminalParse'

defineProps<{ trace: StackTrace }>()
const all = ref(false)
</script>

<template>
  <Trace data-stack-trace class="mb-2 rounded-lg border border-border p-2">
    <TraceCollapsible default-open>
      <TraceCollapsibleTrigger class="w-full text-danger">
        <span class="min-w-0 flex-1 truncate font-mono text-danger" :title="trace.headline">{{ trace.headline }}</span>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="max-h-56 overflow-y-auto">
        <ol class="m-0 list-none space-y-1 p-0 font-mono [overflow-wrap:anywhere]">
          <li v-for="(frame, i) in all ? trace.frames : trace.frames.slice(0, 5)" :key="i">{{ frame.raw }}</li>
        </ol>
        <Button v-if="trace.frames.length > 5" variant="ghost" size="sm" class="mt-1 h-6 text-xs"
          :aria-expanded="all" @click="all = !all">
          {{ all ? t('收起多余栈帧') : t('展开全部 {count} 帧', { count: trace.frames.length }) }}
        </Button>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
