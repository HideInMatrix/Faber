<script setup lang="ts">
import { Message, MessageContent, MessageFooter, MessageHeader } from '@/components/ui/message'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Copy } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import type { ChatTurn } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import AttachmentPreview from './AttachmentPreview.vue'
import ChatMarkdown from '../chat/ChatMarkdown'

defineEmits<{ copyPath: [path: string] }>()

defineProps<{
  role: 'user' | 'assistant'
  content?: string
  mentionLabels?: ReadonlyMap<string, string>
  attachments?: ChatTurn['attachments']
  model?: string
  streaming?: boolean
  stopping?: boolean
  status?: ChatTurn['status']
  error?: string
  errorDetail?: string
}>()
</script>

<template>
  <Message v-if="role === 'user'" align="end" class="mb-5">
    <MessageContent class="items-end">
      <Bubble align="end" variant="muted">
        <BubbleContent class="ai-message-user">
          <div v-for="(file, index) in attachments" :key="index" class="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <AttachmentPreview :file="file" />
            <span v-if="file.missing">{{ t('文件已移动或修改') }}</span>
            <Button v-else-if="file.path" size="icon" variant="ghost" class="size-6 shrink-0"
              :title="t('复制文件路径') + ' · ' + file.path" :aria-label="t('复制文件路径')" @click="$emit('copyPath', file.path)">
              <Copy :size="13" />
            </Button>
          </div>
          <ChatMarkdown v-if="content" :source="content" :mention-labels="mentionLabels" />
          <slot v-else />
        </BubbleContent>
      </Bubble>
    </MessageContent>
  </Message>
  <Message v-else>
    <MessageContent class="ai-message-assistant gap-2">
      <MessageHeader class="gap-2 px-0">
        <span class="qc-logo qc-logo-sm" aria-hidden="true">
          <img src="/workbench-mark.svg" alt="Faber" />
        </span>
        <span class="inline-flex items-center text-sm font-semibold leading-none text-foreground">Faber</span>
        <span v-if="model" class="min-w-0 truncate rounded-md bg-[oklch(var(--qc-chat-tool))] px-1.5 py-1 font-mono text-[11px] font-normal leading-none text-muted-foreground">
          {{ model }}
        </span>
      </MessageHeader>
      <slot name="tools" />
      <div class="ai-message-body">
        <ChatMarkdown v-if="content" :source="content" :rich="!streaming" />
        <slot />
      </div>
      <div v-if="streaming" role="status" class="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
        <span class="ai-streaming-dot" aria-hidden="true" />
        {{ stopping ? t('正在停止…') : t('正在生成…') }}
      </div>
      <template v-else>
        <div v-if="status === 'error'" role="alert" class="mt-2 min-w-0 text-sm text-destructive">
          <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ t(error || '模型生成失败') }}</p>
          <CodeBlock v-if="errorDetail" variant="destructive" size="sm" class="mt-2">
            <CodeBlockContent wrap class="max-h-[45vh] whitespace-pre-wrap [overflow-wrap:anywhere]">{{ errorDetail }}</CodeBlockContent>
          </CodeBlock>
        </div>
        <p v-else-if="status && status !== 'complete'" class="mt-2 text-xs text-muted-foreground">
          {{ status === 'length' ? t('已达到输出上限') : t('已停止') }}
        </p>
        <MessageFooter v-if="$slots.actions" class="mt-1.5 flex items-center gap-1 text-muted-foreground">
          <slot name="actions" />
        </MessageFooter>
      </template>
    </MessageContent>
  </Message>
</template>

<style scoped>
.ai-message-user {
  max-width: min(100%, 620px);
  padding: 10px 16px;
  background: oklch(var(--qc-chat-bubble));
  border: 1px solid oklch(var(--border));
  border-radius: 18px 18px 4px 18px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.ai-message-user :deep(.chat-markdown p:first-child) { margin-top: 0; }
.ai-message-user :deep(.chat-markdown p:last-child) { margin-bottom: 0; }
.ai-message-body {
  min-width: 0;
}
.ai-streaming-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
  animation: ai-pulse 1.1s ease-in-out infinite;
}
@keyframes ai-pulse {
  0%, 100% { opacity: 0.3; }
  50% { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .ai-streaming-dot { animation: none; }
}
</style>
