<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

defineProps<{ title?: string; defaultOpen?: boolean }>()
</script>

<template>
  <Collapsible v-slot="{ open }" :default-open="defaultOpen" class="min-w-0">
    <CollapsibleTrigger class="flex w-full items-center gap-2 rounded-md py-2 text-start font-medium transition-colors hover:text-foreground">
      <slot name="title">{{ title }}</slot>
      <ChevronDown :size="15" aria-hidden="true" class="ml-auto shrink-0 text-muted-foreground transition-transform duration-200" :class="{ 'rotate-180': open }" />
    </CollapsibleTrigger>
    <CollapsibleContent>
      <div class="min-w-0 pb-2 pt-1"><slot /></div>
    </CollapsibleContent>
  </Collapsible>
</template>
