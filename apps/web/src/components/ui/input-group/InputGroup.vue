<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <div
    data-slot="input-group"
    :class="cn(
      'group/input-group relative flex h-9 w-full items-center overflow-hidden rounded-lg',
      props.class,
    )"
  >
    <slot />
  </div>
</template>
