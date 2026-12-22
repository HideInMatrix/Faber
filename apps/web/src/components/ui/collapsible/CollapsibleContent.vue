<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { CollapsibleContent, type CollapsibleContentProps } from 'reka-ui'

interface Props extends /* @vue-ignore */ CollapsibleContentProps, /* @vue-ignore */ HTMLAttributes {}
defineProps<Props>()
</script>

<template>
  <CollapsibleContent data-slot="collapsible-content">
    <slot />
  </CollapsibleContent>
</template>
