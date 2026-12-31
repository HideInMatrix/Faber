<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{
  status?: 'running' | 'complete' | 'error' | 'stopped'
  class?: HTMLAttributes['class']
}>()
</script>

<template>
  <li
    data-slot="timeline-item"
    :data-status="status"
    :class="cn('group/timeline-item relative flex min-w-0 items-stretch gap-2.5 pb-2 last:pb-0', props.class)"
  >
    <div class="relative flex w-5 shrink-0 flex-col items-center">
      <span
        aria-hidden="true"
        class="absolute top-6 bottom-0 left-1/2 w-px -translate-x-1/2 bg-border group-last/timeline-item:hidden"
      />
      <span
        aria-hidden="true"
        :class="cn(
          'relative z-10 mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border bg-card',
          status === 'error'
            ? 'border-danger/40 bg-danger-bg text-danger'
            : status === 'running'
              ? 'border-foreground/30 text-foreground'
              : 'border-border text-muted-foreground',
        )"
      >
        <slot name="icon">
          <span class="size-1.5 rounded-full bg-muted-foreground/50" />
        </slot>
      </span>
    </div>
    <div class="min-w-0 flex-1">
      <slot />
    </div>
  </li>
</template>
