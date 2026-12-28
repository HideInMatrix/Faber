<script setup lang="ts">
import { definedProps } from "@/lib/utils"
import type { DropdownMenuGroupProps } from "reka-ui"
import { DropdownMenuGroup } from "reka-ui"

const props = defineProps<DropdownMenuGroupProps>()
</script>

<template>
  <DropdownMenuGroup
    data-slot="dropdown-menu-group"
    v-bind="definedProps(props)"
  >
    <slot />
  </DropdownMenuGroup>
</template>
