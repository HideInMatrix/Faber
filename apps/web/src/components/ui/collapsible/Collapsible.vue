<script setup lang="ts">
import { CollapsibleRoot, type CollapsibleRootProps } from 'reka-ui'

// Keep Reka's prop types, passing props through attributes so Vue doesn't
// turn an omitted controlled "open" into false or override Reka's defaults.
interface Props extends /* @vue-ignore */ CollapsibleRootProps {}
defineProps<Props>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()
</script>

<template>
  <CollapsibleRoot v-slot="slotProps" data-slot="collapsible" @update:open="emit('update:open', $event)">
    <slot v-bind="slotProps" />
  </CollapsibleRoot>
</template>
