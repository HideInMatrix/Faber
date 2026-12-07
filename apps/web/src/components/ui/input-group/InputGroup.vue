<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <div
    data-slot="input-group"
    :class="cn(
      'group/input-group relative flex h-9 w-full items-center overflow-hidden rounded-lg border border-input bg-background transition-[border-color,background-color,box-shadow] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/45',
      props.class,
    )"
  >
    <slot />
  </div>
</template>
