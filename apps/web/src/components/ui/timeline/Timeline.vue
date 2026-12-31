<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{
  class?: HTMLAttributes['class']
}>()
</script>

<template>
  <ol data-slot="timeline" :class="cn('relative m-0 flex min-w-0 list-none flex-col p-0', props.class)">
    <slot />
  </ol>
</template>
