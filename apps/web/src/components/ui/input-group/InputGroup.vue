<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <div
    data-slot="input-group"
    :class="cn(
      'group/input-group relative flex h-9 w-full items-center overflow-hidden rounded-[10px] border border-border bg-secondary text-foreground transition-colors',
      'focus-within:border-border-strong focus-within:bg-card',
      'has-[>input:disabled]:cursor-not-allowed has-[>input:disabled]:opacity-55',
      props.class,
    )"
  >
    <slot />
  </div>
</template>
