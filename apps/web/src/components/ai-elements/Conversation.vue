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
        <MessageScrollerContent class="ai-conversation-inner gap-0" v-bind="{ 'aria-busy': busy }">
          <slot />
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton behavior="auto" class="left-1/2 bottom-4 size-8 rounded-full shadow" v-bind="{ 'aria-label': t('滚动到底部') }" />
    </MessageScroller>
  </MessageScrollerProvider>
</template>

<style scoped>
.ai-conversation-inner {
  width: min(780px, 100% - var(--qc-gutter) * 2);
  margin: 0 auto;
  padding-block: 12px;
}
</style>
