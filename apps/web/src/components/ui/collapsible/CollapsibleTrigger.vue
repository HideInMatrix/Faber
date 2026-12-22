<script setup lang="ts">
import { CollapsibleTrigger, type CollapsibleTriggerProps } from 'reka-ui'

interface Props extends /* @vue-ignore */ CollapsibleTriggerProps {}
defineProps<Props>()
</script>

<template>
  <CollapsibleTrigger data-slot="collapsible-trigger">
    <slot />
  </CollapsibleTrigger>
</template>
