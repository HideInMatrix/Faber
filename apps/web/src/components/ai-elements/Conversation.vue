<script setup lang="ts">
// shadcn-vue AI Elements / Chat. The turn loop supplies MessageScrollerItem.
import {
  MessageScroller, MessageScrollerButton, MessageScrollerContent,
  MessageScrollerProvider, MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import { t } from '@/composables/useLocale'

defineProps<{ busy: boolean }>()
</script>

<template>
  <MessageScrollerProvider auto-scroll>
    <MessageScroller>
      <MessageScrollerViewport class="ai-conversation-scroll" style="overflow-anchor: none" v-bind="{ 'aria-label': t('对话') }">
        <MessageScrollerContent class="mx-auto w-[min(720px,calc(100%-32px))] gap-0 py-6" v-bind="{ 'aria-busy': busy }">
          <slot />
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton behavior="auto" class="bottom-4 left-1/2 size-8 rounded-full shadow" v-bind="{ 'aria-label': t('滚动到底部') }" />
    </MessageScroller>
  </MessageScrollerProvider>
</template>
