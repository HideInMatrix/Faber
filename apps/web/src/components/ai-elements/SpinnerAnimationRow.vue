<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'
import ThinkingDots from './ThinkingDots.vue'
import type { ThinkingPhase } from './thinkingPhase'

const props = withDefaults(defineProps<{
  label: string
  phase?: ThinkingPhase
  stopping?: boolean
  class?: HTMLAttributes['class']
}>(), {
  phase: 'responding',
  stopping: false,
})
</script>

<template>
  <span :class="cn('inline-flex select-none items-center gap-2 text-[13px] leading-5', props.class)">
    <ThinkingDots :size="16" :phase="props.stopping ? 'stopping' : props.phase" :paused="props.stopping" class="shrink-0" />
    <Transition name="qc-thinking-label" mode="out-in">
      <span
        :key="props.label"
        class="truncate font-normal leading-5"
        :class="props.stopping ? 'text-muted-foreground opacity-75' : 'qc-thinking-shimmer'"
      >{{ props.label }}</span>
    </Transition>
  </span>
</template>
