<script setup lang="ts">
import { Message, MessageContent, MessageFooter } from '@/components/ui/message'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Copy } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import FaberMark from '@/components/FaberMark.vue'
import type { ChatTurn } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import AttachmentPreview from './AttachmentPreview.vue'
import SpinnerAnimationRow from './SpinnerAnimationRow.vue'
import ChatMarkdown from '../chat/ChatMarkdown.vue'

defineEmits<{ copyPath: [path: string] }>()

defineProps<{
  role: 'user' | 'assistant'
  content?: string
  mentionLabels?: ReadonlyMap<string, string>
  attachments?: ChatTurn['attachments']
  model?: string
  streaming?: boolean
  stopping?: boolean
  hideStreamingIndicator?: boolean
  status?: ChatTurn['status']
  error?: string
  errorDetail?: string
}>()
</script>

<template>
  <Message v-if="role === 'user'" align="end" class="mb-7">
    <MessageContent class="items-end">
      <Bubble align="end" variant="muted" class="max-w-[82%]">
        <BubbleContent class="max-w-full rounded-2xl border-0 bg-[oklch(var(--qc-chat-bubble))] px-4 py-3 text-[14.5px] leading-[1.65] text-foreground [overflow-wrap:anywhere] [&_.chat-markdown>*:first-child]:mt-0 [&_.chat-markdown>*:last-child]:mb-0">
          <div v-for="(file, index) in attachments" :key="index" class="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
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
  <Message v-else class="mb-8">
    <div class="flex w-full min-w-0 items-start gap-3.5">
      <div class="inline-flex h-7 w-7 flex-none items-center justify-center rounded-lg border border-border bg-secondary text-foreground" aria-hidden="true">
        <FaberMark :width="16" :height="11" />
      </div>
      <MessageContent class="min-w-0 flex-1 gap-2">
        <slot name="tools" />
        <ChatMarkdown v-if="content" :source="content" :streaming="Boolean(streaming)" class="min-w-0 pt-[1.5px] text-[14.5px]" />
        <slot />
        <div v-if="streaming && !hideStreamingIndicator" role="status" class="flex min-h-7 items-center">
          <SpinnerAnimationRow :label="stopping ? t('正在停止') : t('正在生成')" :stopping="Boolean(stopping)" />
        </div>
        <template v-else-if="!streaming">
          <div v-if="status === 'error'" role="alert" class="mt-1 min-w-0 text-sm text-danger">
            <p class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ t(error || '模型生成失败') }}</p>
            <CodeBlock v-if="errorDetail" variant="destructive" size="sm" class="mt-2 rounded-xl">
              <CodeBlockContent wrap class="max-h-[45vh] whitespace-pre-wrap [overflow-wrap:anywhere]">{{ errorDetail }}</CodeBlockContent>
            </CodeBlock>
          </div>
          <p v-else-if="status && status !== 'complete'" class="mt-1 text-xs text-text-muted">
            {{ status === 'length' ? t('已达到输出上限') : t('已停止') }}
          </p>
          <MessageFooter v-if="$slots.actions || model" class="mt-1.5 flex items-center gap-1.5 px-0 text-xs text-text-muted">
            <span v-if="model" class="mr-1 min-w-0 truncate font-mono text-[11px] leading-none text-text-muted">{{ model }}</span>
            <slot name="actions" />
          </MessageFooter>
        </template>
      </MessageContent>
    </div>
  </Message>
</template>
