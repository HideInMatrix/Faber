<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, type HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  label: string
  stopping?: boolean
  class?: HTMLAttributes['class']
}>(), {
  stopping: false,
})

// Claude Code SpinnerAnimationRow ping-pong star glyph sequence.
const GLYPHS = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢'] as const

const tick = ref(0)
const reducedMotion = ref(false)
let timer: ReturnType<typeof setInterval> | undefined
let mediaQuery: MediaQueryList | undefined

function onMotionChange(event: MediaQueryListEvent) {
  reducedMotion.value = event.matches
  syncTimer()
}

function syncTimer() {
  if (timer) {
    clearInterval(timer)
    timer = undefined
  }
  if (!reducedMotion.value) {
    timer = setInterval(() => { tick.value++ }, 50)
  }
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotion.value = mediaQuery.matches
    mediaQuery.addEventListener('change', onMotionChange)
  }
  syncTimer()
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  mediaQuery?.removeEventListener('change', onMotionChange)
})

const glyph = computed(() => {
  if (reducedMotion.value || props.stopping) return '✳'
  return GLYPHS[Math.floor(tick.value / 3) % GLYPHS.length]
})

const chars = computed(() => Array.from(props.label))

const glimmerIndex = computed(() => {
  const cycleLength = chars.value.length + 14
  return (tick.value % cycleLength) - 3
})

function charClass(index: number) {
  if (reducedMotion.value) return 'text-muted-foreground'
  if (props.stopping) return 'text-muted-foreground opacity-70'
  const distance = Math.abs(index - glimmerIndex.value)
  if (distance <= 1) return 'text-foreground opacity-100'
  if (distance === 2) return 'text-foreground opacity-75'
  return 'text-muted-foreground opacity-55'
}
</script>

<template>
  <span :class="cn('inline-flex select-none items-center gap-2 text-xs leading-4', props.class)">
    <span
      class="inline-flex size-4 shrink-0 items-center justify-center font-mono text-[14px] leading-none text-foreground transition-opacity duration-150"
      :class="props.stopping ? 'opacity-60' : 'opacity-90'"
      aria-hidden="true"
    >{{ glyph }}</span>
    <span class="inline-flex items-center font-medium leading-4" :aria-label="props.label">
      <span
        v-for="(ch, i) in chars"
        :key="i"
        class="whitespace-pre transition-opacity duration-150"
        :class="charClass(i)"
        aria-hidden="true"
      >{{ ch }}</span>
    </span>
  </span>
</template>
