<script setup lang="ts">
import { computed, type HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'
import { badgeVariants, type BadgeVariants } from '.'

interface Props extends /* @vue-ignore */ HTMLAttributes {
  variant?: BadgeVariants['variant']
  dot?: boolean
  class?: HTMLAttributes['class']
}

const props = withDefaults(defineProps<Props>(), {
  variant: 'default',
  dot: false,
})

// Defensive inline colors matching Button.vue so packaged UnoCSS builds
// always preserve semantic text/background contrast declared in CVA strings.
const semanticStyle = computed(() => {
  if (props.variant === 'success') return { color: 'var(--success)', backgroundColor: 'var(--success-bg)' }
  if (props.variant === 'warning') return { color: 'var(--warning)', backgroundColor: 'var(--warning-bg)' }
  if (props.variant === 'danger') return { color: 'var(--danger)', backgroundColor: 'var(--danger-bg)' }
  return undefined
})
</script>

<template>
  <span
    data-slot="badge"
    :data-variant="props.variant"
    :class="cn(badgeVariants({ variant: props.variant }), props.class)"
    :style="semanticStyle"
  >
    <span v-if="props.dot" class="size-1.5 flex-none rounded-full bg-current" aria-hidden="true" />
    <slot />
  </span>
</template>
