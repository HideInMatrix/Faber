<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

const props = defineProps<{
  class?: HTMLAttributes['class']
  label?: string
  span?: '1' | '2'
}>()
</script>

<template>
  <label
    :class="cn(
      'grid content-start gap-2 text-xs font-medium leading-[18px] text-muted-foreground',
      '[&>input]:h-9 [&>input]:w-full [&>input]:rounded-lg [&>input]:border [&>input]:border-input [&>input]:bg-background [&>input]:px-2.5 [&>input]:text-sm [&>input]:font-normal [&>input]:text-foreground [&>input]:outline-none [&>input]:transition-[border-color,box-shadow]',
      '[&>select]:h-9 [&>select]:w-full [&>select]:rounded-lg [&>select]:border [&>select]:border-input [&>select]:bg-background [&>select]:px-2.5 [&>select]:text-sm [&>select]:font-normal [&>select]:text-foreground [&>select]:outline-none [&>select]:transition-[border-color,box-shadow]',
      '[&>textarea]:w-full [&>textarea]:rounded-lg [&>textarea]:border [&>textarea]:border-input [&>textarea]:bg-background [&>textarea]:px-2.5 [&>textarea]:py-2 [&>textarea]:font-mono [&>textarea]:text-sm [&>textarea]:font-normal [&>textarea]:leading-[18px] [&>textarea]:text-foreground [&>textarea]:outline-none [&>textarea]:transition-[border-color,box-shadow]',
      '[&>input:focus]:border-ring [&>input:focus]:ring-2 [&>input:focus]:ring-ring/45',
      '[&>select:focus]:border-ring [&>select:focus]:ring-2 [&>select:focus]:ring-ring/45',
      '[&>textarea:focus]:border-ring [&>textarea:focus]:ring-2 [&>textarea:focus]:ring-ring/45',
      '[&>input:disabled]:border-border [&>input:disabled]:bg-sidebar [&>input:disabled]:text-muted-foreground',
      '[&>select:disabled]:border-border [&>select:disabled]:bg-sidebar [&>select:disabled]:text-muted-foreground',
      '[&>textarea:disabled]:border-border [&>textarea:disabled]:bg-sidebar [&>textarea:disabled]:text-muted-foreground',
      props.span === '2' && 'col-span-2',
      props.class,
    )"
  >
    <span v-if="props.label">{{ props.label }}</span>
    <slot />
  </label>
</template>
