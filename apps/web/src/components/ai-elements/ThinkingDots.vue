<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, type HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

interface DotState {
  id: number
  cx: number
  cy: number
  r: number
  opacity: number
  z: number
}

const props = withDefaults(defineProps<{
  size?: number
  paused?: boolean
  class?: HTMLAttributes['class']
}>(), {
  size: 16,
  paused: false,
})

const STATIC_DOTS: DotState[] = [
  { id: 0, cx: 4, cy: 9, r: 1.65, opacity: 0.9, z: 0 },
  { id: 1, cx: 9, cy: 9, r: 1.65, opacity: 1, z: 1 },
  { id: 2, cx: 14, cy: 9, r: 1.65, opacity: 0.9, z: 0 },
]

const elapsed = ref(0)
const reducedMotion = ref(false)
let rafId: number | undefined
let startTime: number | undefined
let mediaQuery: MediaQueryList | undefined

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  return 1 - (1 - clamped) ** 3
}

function stopLoop() {
  if (rafId !== undefined) {
    cancelAnimationFrame(rafId)
    rafId = undefined
  }
  startTime = undefined
}

function frame(now: number) {
  if (startTime === undefined) startTime = now
  elapsed.value = now - startTime
  rafId = requestAnimationFrame(frame)
}

function syncLoop() {
  if (typeof window === 'undefined') return
  if (reducedMotion.value || props.paused) {
    stopLoop()
    return
  }
  if (rafId === undefined) {
    rafId = requestAnimationFrame(frame)
  }
}

function onMotionChange(event: MediaQueryListEvent) {
  reducedMotion.value = event.matches
  syncLoop()
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotion.value = mediaQuery.matches
    mediaQuery.addEventListener('change', onMotionChange)
  }
  syncLoop()
})

onBeforeUnmount(() => {
  stopLoop()
  mediaQuery?.removeEventListener('change', onMotionChange)
})

const dots = computed<DotState[]>(() => {
  if (reducedMotion.value || props.paused) return STATIC_DOTS

  const ms = elapsed.value
  const t = ms / 1000
  const introProgress = easeOutCubic(ms / 450)
  const radius = 4.9 * introProgress
  const tilt = Math.sin(t * 1.7)
  const isSingleIntro = ms < 180

  const computedDots: DotState[] = [0, 1, 2].map(id => {
    const phi = t * 3.4 + id * ((2 * Math.PI) / 3)
    const z = Math.sin(phi)
    const cx = 9 + radius * Math.cos(phi)
    const cy = 9 + radius * Math.sin(phi) * tilt * 0.72
    const r = isSingleIntro
      ? 2.1 + 0.15 * Math.sin((ms / 180) * Math.PI)
      : Math.max(0.9, 1.6 + 0.52 * z)
    const opacity = isSingleIntro
      ? 0.92
      : 0.58 + 0.42 * ((z + 1) / 2)
    return { id, cx, cy, r, opacity, z }
  })

  return computedDots.sort((a, b) => a.z - b.z)
})
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 18 18"
    fill="none"
    aria-hidden="true"
    :class="cn('block shrink-0 overflow-visible', props.class)"
  >
    <circle
      v-for="dot in dots"
      :key="dot.id"
      :cx="dot.cx"
      :cy="dot.cy"
      :r="dot.r"
      :opacity="dot.opacity"
      fill="var(--terracotta)"
    />
  </svg>
</template>
