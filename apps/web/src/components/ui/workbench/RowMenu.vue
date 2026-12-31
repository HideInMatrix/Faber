<script setup lang="ts">
import { Ellipsis } from '@lucide/vue'
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'

defineProps<{ label: string }>()
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <Button variant="subtle" size="icon" class="size-8" :aria-label="label" :title="label"><Ellipsis :size="15" aria-hidden="true" /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        align="end"
        :side-offset="4"
        class="z-40 min-w-40 rounded-xl border border-border bg-card p-1 text-foreground shadow-[0_10px_28px_rgba(0,0,0,0.12)] [&_[data-disabled]]:cursor-not-allowed [&_[data-disabled]]:opacity-45 [&_[data-highlighted]]:bg-accent [&_[role=menuitem]]:cursor-pointer [&_[role=menuitem]]:rounded-lg [&_[role=menuitem]]:px-2.5 [&_[role=menuitem]]:py-1.5 [&_[role=menuitem]]:text-[13px] [&_[role=menuitem]]:outline-none"
      >
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
