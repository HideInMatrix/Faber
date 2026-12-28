<script setup lang="ts">
import { definedProps } from "@/lib/utils"
import type { DropdownMenuTriggerProps } from "reka-ui"
import { DropdownMenuTrigger, useForwardProps } from "reka-ui"

const props = defineProps<DropdownMenuTriggerProps>()

const forwardedProps = useForwardProps(props)
</script>

<template>
  <DropdownMenuTrigger
    data-slot="dropdown-menu-trigger"
    v-bind="definedProps(forwardedProps)"
  >
    <slot />
  </DropdownMenuTrigger>
</template>
