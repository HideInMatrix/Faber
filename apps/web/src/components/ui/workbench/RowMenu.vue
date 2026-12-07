<script setup lang="ts">
import { Ellipsis } from '@lucide/vue'
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'

defineProps<{ label: string }>()
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <Button variant="ghost" size="icon" :aria-label="label" :title="label"><Ellipsis :size="16" aria-hidden="true" /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent align="end" :side-offset="4" class="qc-menu"><slot /></DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
