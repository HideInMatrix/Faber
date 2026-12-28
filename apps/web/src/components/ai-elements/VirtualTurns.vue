<script setup lang="ts">
import { computed, onMounted, shallowRef, watch, type ComponentPublicInstance } from 'vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import type { ChatTurn } from '@micromatrix/control-plane'
import { MessageScrollerItem, useMessageScroller } from '@/components/ui/message-scroller'

const props = defineProps<{ turns: ChatTurn[] }>()
defineSlots<{ default(props: { turn: ChatTurn; index: number }): unknown }>()
const { scrollToEnd } = useMessageScroller()
// A new submission should be visible even if the reader was browsing old
// turns. Streaming updates must not override a later manual scroll.
watch(() => props.turns.at(-1), turn => {
  if (turn && !turn.id) scrollToEnd({ behavior: 'auto' })
}, { flush: 'post' })
const list = shallowRef<HTMLElement>()
const viewport = shallowRef<HTMLElement | null>(null)
onMounted(() => {
  viewport.value = list.value?.closest<HTMLElement>('[data-slot="message-scroller-viewport"]') ?? null
})

// Keep a single stable child in MessageScrollerContent so recycling rows never
// looks like new messages. TanStack observes height changes (media, tools, text).
const virtualizer = useVirtualizer(computed(() => {
  const turns = props.turns
  const count = turns.length
  const lastKey = turns[count - 1]?.id || 'pending'
  const element = viewport.value
  return {
    count, getScrollElement: () => element,
    getItemKey: (index: number) => index === count - 1 ? lastKey : turns[index]!.id,
    estimateSize: () => 240, overscan: 4,
  }
}))
function measure(element: Element | ComponentPublicInstance | null) {
  virtualizer.value.measureElement(element instanceof HTMLElement ? element : null)
}
</script>

<template>
  <div ref="list" class="relative w-full shrink-0" :style="{ height: virtualizer.getTotalSize() + 'px' }">
    <div v-for="row in virtualizer.getVirtualItems()" :key="String(row.key)" :ref="measure"
      :data-index="row.index" class="absolute inset-x-0 top-0"
      :style="{ transform: 'translateY(' + row.start + 'px)' }">
      <MessageScrollerItem :message-id="String(row.key)" class="pb-7" style="content-visibility: visible">
        <slot :turn="turns[row.index]!" :index="row.index" />
      </MessageScrollerItem>
    </div>
  </div>
</template>
