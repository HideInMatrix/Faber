<script setup lang="ts">
import { Paperclip } from '@lucide/vue'
import type { ChatTurn } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import ChatMarkdown from '../chat/ChatMarkdown'

defineProps<{
  role: 'user' | 'assistant'
  content?: string
  attachments?: ChatTurn['attachments']
  model?: string
  streaming?: boolean
  stopping?: boolean
  status?: ChatTurn['status']
  error?: string
}>()
</script>

<template>
  <div v-if="role === 'user'" class="ai-message-user-wrap">
    <div class="ai-message-user">
      <div v-for="(file, index) in attachments" :key="index" class="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Paperclip :size="13" class="shrink-0" /><span class="truncate" :title="file.name">{{ file.name }}</span>
      </div>
      <ChatMarkdown v-if="content" :source="content" />
      <slot v-else />
    </div>
  </div>
  <div v-else class="ai-message-assistant">
    <div class="ai-message-byline">
      <span class="qc-logo qc-logo-sm" aria-hidden="true">
        <img src="/workbench-mark.svg" alt="Faber" />
      </span>
      <span class="inline-flex items-center text-sm font-semibold leading-none text-foreground">Faber</span>
      <span v-if="model" class="inline-flex items-center rounded-md bg-[oklch(var(--qc-chat-tool))] px-1.5 py-1 font-mono text-[11px] font-normal leading-none text-muted-foreground">
        {{ model }}
      </span>
    </div>
    <slot name="tools" />
    <div class="ai-message-body">
      <ChatMarkdown v-if="content" :source="content" />
      <slot />
    </div>
    <div v-if="streaming" role="status" class="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
      <span class="ai-streaming-dot" aria-hidden="true" />
      {{ stopping ? t('正在停止…') : t('正在生成…') }}
    </div>
    <template v-else>
      <p v-if="status === 'error'" role="alert" class="mt-2 text-sm text-destructive">{{ t(error || '模型生成失败') }}</p>
      <p v-else-if="status && status !== 'complete'" class="mt-2 text-xs text-muted-foreground">
        {{ status === 'length' ? t('已达到输出上限') : t('已停止') }}
      </p>
      <div v-if="$slots.actions" class="mt-1.5 flex items-center gap-1 text-muted-foreground">
        <slot name="actions" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.ai-message-user-wrap {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 20px;
}
.ai-message-user {
  max-width: min(82%, 620px);
  padding: 10px 16px;
  background: oklch(var(--qc-chat-bubble));
  border: 1px solid oklch(var(--border));
  border-radius: 18px 18px 4px 18px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.ai-message-user :deep(.chat-markdown p:first-child) { margin-top: 0; }
.ai-message-user :deep(.chat-markdown p:last-child) { margin-bottom: 0; }
.ai-message-assistant {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-wrap: anywhere;
}
.ai-message-byline {
  display: flex;
  align-items: center;
  gap: 8px;
}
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
