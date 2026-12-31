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
      'grid content-start gap-1.5 text-xs font-medium leading-[18px] text-muted-foreground',
      '[&>input]:h-9 [&>input]:w-full [&>input]:rounded-[10px] [&>input]:border [&>input]:border-border [&>input]:bg-secondary [&>input]:px-3 [&>input]:text-sm [&>input]:font-normal [&>input]:text-foreground [&>input]:transition-colors [&>input]:placeholder:text-text-muted [&>input]:focus:border-border-strong [&>input]:focus:bg-card [&>input]:focus:outline-none [&>input]:disabled:cursor-not-allowed [&>input]:disabled:opacity-55',
      '[&>select]:h-9 [&>select]:w-full [&>select]:rounded-[10px] [&>select]:border [&>select]:border-border [&>select]:bg-secondary [&>select]:px-3 [&>select]:text-sm [&>select]:font-normal [&>select]:text-foreground [&>select]:transition-colors [&>select]:focus:border-border-strong [&>select]:focus:bg-card [&>select]:focus:outline-none [&>select]:disabled:cursor-not-allowed [&>select]:disabled:opacity-55',
      '[&>textarea]:w-full [&>textarea]:rounded-[10px] [&>textarea]:border [&>textarea]:border-border [&>textarea]:bg-secondary [&>textarea]:px-3 [&>textarea]:py-2 [&>textarea]:font-mono [&>textarea]:text-xs [&>textarea]:font-normal [&>textarea]:leading-[18px] [&>textarea]:text-foreground [&>textarea]:transition-colors [&>textarea]:placeholder:text-text-muted [&>textarea]:focus:border-border-strong [&>textarea]:focus:bg-card [&>textarea]:focus:outline-none [&>textarea]:disabled:cursor-not-allowed [&>textarea]:disabled:opacity-55',
      props.span === '2' && 'col-span-2',
      props.class,
    )"
  >
    <span v-if="props.label">{{ props.label }}</span>
    <slot />
  </label>
</template>
