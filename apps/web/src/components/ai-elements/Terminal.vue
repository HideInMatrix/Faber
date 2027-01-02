<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { useMessageScrollerContext } from '@/components/ui/message-scroller/useMessageScroller'
import type { ChatToolActivity } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import { parseTerminal } from './terminalParse'
import TestResults from './TestResults.vue'
import StackTrace from './StackTrace.vue'

const props = defineProps<{ item: ChatToolActivity }>()
const parsed = computed(() => {
  const { status, output } = props.item
  if (!output || status === 'running' || status === 'stopped') return null
  return parseTerminal(output, status === 'error')
})

// The terminal mounts when the user expands a command. Keep the start of
// that command in view instead of following the end of the conversation.
const { userScrollIntent } = useMessageScrollerContext()
const terminal = ref<HTMLElement>()
onMounted(() => {
  userScrollIntent()
  requestAnimationFrame(async () => {
    const card = terminal.value?.closest('[data-slot="trace-collapsible"]')
    const viewport = card?.closest('[data-slot="message-scroller-viewport"]')
    if (!card || !viewport) return
    // Reka animates from zero height. A jump before that animation ends
    // can put the viewport back in follow-bottom mode.
    const animations = card.getAnimations({ subtree: true })
      .filter(a => a.effect?.getTiming().iterations !== Infinity)
    await Promise.allSettled(animations.map(a => a.finished))
    if (!terminal.value || card.getAttribute('data-state') !== 'open') return
    userScrollIntent()
    const rect = card.getBoundingClientRect()
    const bounds = viewport.getBoundingClientRect()
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) card.scrollIntoView({ block: 'start' })
  })
})
</script>
<template>
  <div ref="terminal">
    <TestResults v-if="parsed?.tests" :summary="parsed.tests" />
    <StackTrace v-if="parsed?.stack" :trace="parsed.stack" />
    <CodeBlock size="sm" class="bg-secondary">
      <CodeBlockContent wrap class="max-h-[55vh] whitespace-pre-wrap [overflow-wrap:anywhere]">
        {{ '$ ' + (item.detail || t('未记录命令')) + (item.output ? '\n' + item.output : '') }}
      </CodeBlockContent>
    </CodeBlock>
    <div class="mt-1 flex flex-wrap gap-x-2 text-muted-foreground">
      <span v-if="item.count !== undefined">{{ t('输出 {count} 行', {count: item.count}) }}</span>
      <span v-if="item.terminal?.redacted">{{ t('敏感信息已遮蔽') }}</span>
      <span v-if="item.terminal?.truncated">{{ t('输出过长，已截断') }}</span>
      <span v-if="!item.terminal && item.status !== 'running'">{{ t('旧记录可能只保留了命令和输出摘要') }}</span>
    </div>
  </div>
</template>
