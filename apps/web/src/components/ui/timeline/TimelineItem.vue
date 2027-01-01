<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{
  status?: 'running' | 'complete' | 'error' | 'stopped'
  last?: boolean | undefined
  class?: HTMLAttributes['class']
}>()
</script>

<template>
  <li
    data-slot="timeline-item"
    :data-status="status"
    :class="cn('group/timeline-item relative flex min-w-0 items-stretch gap-1', props.last === undefined ? 'pb-1 last:pb-0' : props.last ? 'pb-0' : 'pb-1', props.class)"
  >
    <div class="relative flex w-5 shrink-0 flex-col items-center">
      <span
        v-if="props.last !== true"
        aria-hidden="true"
        data-slot="timeline-connector"
        :class="cn('absolute top-[22px] bottom-0 left-1/2 w-px -translate-x-1/2 bg-border', props.last === undefined && 'group-last/timeline-item:hidden')"
      />
      <span
        aria-hidden="true"
        :class="cn(
          'relative z-10 mt-0.5 flex size-5 shrink-0 items-center justify-center',
          status === 'error'
            ? 'text-danger'
            : status === 'running'
              ? 'text-foreground'
              : 'text-muted-foreground',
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
