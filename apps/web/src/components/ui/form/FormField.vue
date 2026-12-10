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
      'qc-form-field grid content-start gap-2 text-xs font-medium leading-[18px] text-muted-foreground',
      '[&>input]:h-9 [&>input]:w-full [&>input]:rounded-lg [&>input]:px-2.5 [&>input]:text-sm [&>input]:font-normal [&>input]:text-foreground',
      '[&>select]:h-9 [&>select]:w-full [&>select]:rounded-lg [&>select]:px-2.5 [&>select]:text-sm [&>select]:font-normal [&>select]:text-foreground',
      '[&>textarea]:w-full [&>textarea]:rounded-lg [&>textarea]:px-2.5 [&>textarea]:py-2 [&>textarea]:font-mono [&>textarea]:text-sm [&>textarea]:font-normal [&>textarea]:leading-[18px] [&>textarea]:text-foreground',
      props.span === '2' && 'col-span-2',
      props.class,
    )"
  >
    <span v-if="props.label">{{ props.label }}</span>
    <slot />
  </label>
</template>
