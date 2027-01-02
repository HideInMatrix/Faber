<script setup lang="ts">
import { computed, type HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'
import type { ThinkingPhase } from './thinkingPhase'

const props = withDefaults(defineProps<{
  size?: number
  phase?: ThinkingPhase
  paused?: boolean
  class?: HTMLAttributes['class']
}>(), {
  size: 16,
  phase: 'thinking',
  paused: false,
})

const activePhase = computed<ThinkingPhase>(() => (props.paused ? 'stopping' : props.phase))
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 18 18"
    fill="none"
    aria-hidden="true"
    :data-phase="activePhase"
    :class="cn('block shrink-0 overflow-visible', props.class)"
  >
    <g v-if="activePhase === 'thinking'">
      <path
        d="M9 2.2 C9.55 6.3 11.7 8.45 15.8 9 C11.7 9.55 9.55 11.7 9 15.8 C8.45 11.7 6.3 9.55 2.2 9 C6.3 8.45 8.45 6.3 9 2.2 Z"
        fill="var(--terracotta)"
        class="qc-phase-think"
      />
    </g>
    <g v-else-if="activePhase === 'searching'">
      <circle cx="9" cy="9" r="5.6" stroke="var(--terracotta)" stroke-width="1.3" class="qc-phase-radar" />
      <circle cx="9" cy="9" r="5.6" stroke="var(--terracotta)" stroke-width="1.3" class="qc-phase-radar qc-phase-radar-delayed" />
      <circle cx="9" cy="9" r="2.2" fill="var(--terracotta)" />
    </g>
    <g v-else-if="activePhase === 'executing'">
      <circle cx="9" cy="9" r="5.1" stroke="var(--terracotta)" stroke-opacity="0.2" stroke-width="1.2" />
      <g class="qc-phase-orbit">
        <circle cx="9" cy="3.9" r="1.8" fill="var(--terracotta)" />
        <circle cx="13.42" cy="11.55" r="1.45" fill="var(--terracotta)" opacity="0.72" />
        <circle cx="4.58" cy="11.55" r="1.15" fill="var(--terracotta)" opacity="0.46" />
      </g>
    </g>
    <g v-else-if="activePhase === 'approval'">
      <circle cx="9" cy="9" r="6.2" fill="var(--warning)" class="qc-phase-approval-halo" />
      <circle cx="9" cy="9" r="3" fill="var(--warning)" class="qc-phase-approval-core" />
    </g>
    <g v-else-if="activePhase === 'responding'">
      <circle cx="3.8" cy="9" r="1.65" fill="var(--terracotta)" class="qc-phase-wave" />
      <circle cx="9" cy="9" r="1.65" fill="var(--terracotta)" class="qc-phase-wave qc-phase-wave-2" />
      <circle cx="14.2" cy="9" r="1.65" fill="var(--terracotta)" class="qc-phase-wave qc-phase-wave-3" />
    </g>
    <g v-else>
      <circle cx="4" cy="9" r="1.5" fill="var(--text-muted)" opacity="0.55" />
      <circle cx="9" cy="9" r="1.5" fill="var(--text-muted)" opacity="0.55" />
      <circle cx="14" cy="9" r="1.5" fill="var(--text-muted)" opacity="0.55" />
    </g>
  </svg>
</template>
