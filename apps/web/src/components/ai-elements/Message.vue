<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { Message, MessageContent, MessageFooter } from '@/components/ui/message'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Check, Copy, Pencil, RefreshCw } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import FaberMark from '@/components/FaberMark.vue'
import type { ChatTurn } from '@micromatrix/control-plane'
import { useLocale } from '@/composables/useLocale'
import { formatFullTimestamp, formatRelativeTime, useRelativeClock } from '@/lib/relative-time'
import AttachmentPreview from './AttachmentPreview.vue'
import SpinnerAnimationRow from './SpinnerAnimationRow.vue'
import type { ThinkingPhase } from './thinkingPhase'
import ChatMarkdown from '../chat/ChatMarkdown.vue'

const emit = defineEmits<{
  copyPath: [path: string]
  copyContent: []
  retry: []
  edit: [prompt: string]
}>()

const props = defineProps<{
  role: 'user' | 'assistant'
  content?: string
  mentionLabels?: ReadonlyMap<string, string>
  attachments?: ChatTurn['attachments']
  createdAt?: number | undefined
  canAct?: boolean | undefined
  hasLaterTurns?: boolean | undefined
  model?: string
  streaming?: boolean
  stopping?: boolean
  streamingPhase?: ThinkingPhase | undefined
  hideStreamingIndicator?: boolean
  status?: ChatTurn['status']
  error?: string
  errorDetail?: string
}>()

const { dateLocale, t } = useLocale()
const now = useRelativeClock()

const relativeTime = computed(() =>
  props.createdAt !== undefined && Number.isFinite(props.createdAt)
    ? formatRelativeTime(props.createdAt, now.value, dateLocale.value)
    : '',
)
const fullTimestamp = computed(() =>
  props.createdAt !== undefined && Number.isFinite(props.createdAt)
    ? formatFullTimestamp(props.createdAt, dateLocale.value)
    : '',
)
const isoTimestamp = computed(() =>
  props.createdAt !== undefined && Number.isFinite(props.createdAt)
    ? new Date(props.createdAt).toISOString()
    : undefined,
)

const copied = ref(false)
let copyTimer: number | undefined
function onCopyContent() {
  emit('copyContent')
  copied.value = true
  if (copyTimer !== undefined && typeof window !== 'undefined') window.clearTimeout(copyTimer)
  if (typeof window !== 'undefined') {
    copyTimer = window.setTimeout(() => {
      copied.value = false
      copyTimer = undefined
    }, 1500)
  }
}

const editing = ref(false)
const editDraft = ref('')
const editInput = ref<HTMLTextAreaElement | null>(null)
const canSubmitEdit = computed(() => Boolean(props.canAct && editDraft.value.trim()))

function resizeEditor() {
  const el = editInput.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

async function startEdit() {
  if (!props.canAct) return
  editDraft.value = props.content ?? ''
  editing.value = true
  await nextTick()
  const el = editInput.value
  if (!el) return
  resizeEditor()
  el.focus()
  el.setSelectionRange(el.value.length, el.value.length)
}

function cancelEdit() {
  editing.value = false
  editDraft.value = ''
}

function submitEdit() {
  const trimmed = editDraft.value.trim()
  if (!trimmed || !props.canAct) return
  editing.value = false
  emit('edit', trimmed)
}

function onEditKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    cancelEdit()
    return
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    submitEdit()
  }
}

onBeforeUnmount(() => {
  if (copyTimer !== undefined && typeof window !== 'undefined') window.clearTimeout(copyTimer)
})
</script>

<template>
  <Message v-if="role === 'user'" align="end" class="group/user-msg mb-5">
    <MessageContent class="items-end gap-1.5">
      <div
        v-if="editing"
        class="w-full max-w-[82%] rounded-2xl border border-border bg-card p-3 shadow-xs"
      >
        <div v-for="(file, index) in attachments" :key="index" class="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <AttachmentPreview :file="file" />
          <span v-if="file.missing">{{ t('文件已移动或修改') }}</span>
        </div>
        <textarea
          ref="editInput"
          v-model="editDraft"
          rows="1"
          :aria-label="t('编辑消息')"
          class="max-h-[40vh] w-full resize-none overflow-y-auto bg-transparent text-[14.5px] leading-[1.65] text-foreground outline-none placeholder:text-muted-foreground"
          @input="resizeEditor"
          @keydown="onEditKeydown"
        />
        <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p v-if="hasLaterTurns" class="m-0 text-xs text-muted-foreground">
            {{ t('编辑后将重新生成后续回复') }}
          </p>
          <span v-else />
          <div class="flex items-center gap-1.5">
            <Button size="sm" variant="ghost" class="h-7 px-2.5 text-xs" @click="cancelEdit">
              {{ t('取消') }}
            </Button>
            <Button size="sm" class="h-7 px-3 text-xs" :disabled="!canSubmitEdit" @click="submitEdit">
              {{ t('发送') }}
            </Button>
          </div>
        </div>
      </div>
      <template v-else>
        <Bubble align="end" variant="muted" class="max-w-[82%]">
          <BubbleContent class="max-w-full rounded-2xl border-0 bg-[oklch(var(--qc-chat-bubble))] px-4 py-3 text-[14.5px] leading-[1.65] text-foreground [overflow-wrap:anywhere] [&_.chat-markdown>*:first-child]:mt-0 [&_.chat-markdown>*:last-child]:mb-0">
            <div v-for="(file, index) in attachments" :key="index" class="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <AttachmentPreview :file="file" />
              <span v-if="file.missing">{{ t('文件已移动或修改') }}</span>
              <Button v-else-if="file.path" size="icon" variant="ghost" class="size-6 shrink-0"
                :title="t('复制文件路径') + ' · ' + file.path" :aria-label="t('复制文件路径')" @click="emit('copyPath', file.path)">
                <Copy :size="13" />
              </Button>
            </div>
            <ChatMarkdown v-if="content" :source="content" :mention-labels="mentionLabels" />
            <slot v-else />
          </BubbleContent>
        </Bubble>
        <div
          class="flex items-center justify-end gap-0.5 pr-1 text-[11px] leading-none text-text-muted transition-opacity duration-150 group-hover/user-msg:opacity-100 group-focus-within/user-msg:opacity-100 max-sm:opacity-100"
          :class="copied ? 'opacity-100' : 'opacity-0'"
        >
          <time
            v-if="relativeTime"
            :datetime="isoTimestamp"
            :title="fullTimestamp"
            class="mr-1 tabular-nums text-[11px] text-text-muted"
          >
            {{ relativeTime }}
          </time>
          <Button
            size="icon"
            variant="ghost"
            class="size-6 text-text-muted hover:text-foreground"
            :disabled="!canAct"
            :title="t('重试')"
            :aria-label="t('重试')"
            @click="emit('retry')"
          >
            <RefreshCw :size="13" aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            class="size-6 text-text-muted hover:text-foreground"
            :disabled="!canAct"
            :title="t('编辑')"
            :aria-label="t('编辑')"
            @click="startEdit"
          >
            <Pencil :size="13" aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            class="size-6 text-text-muted hover:text-foreground"
            :title="copied ? t('已复制') : t('复制')"
            :aria-label="copied ? t('已复制') : t('复制')"
            @click="onCopyContent"
          >
            <Check v-if="copied" :size="13" aria-hidden="true" />
            <Copy v-else :size="13" aria-hidden="true" />
          </Button>
        </div>
      </template>
    </MessageContent>
  </Message>
  <Message v-else class="mb-8">
    <div class="flex w-full min-w-0 items-start gap-3.5">
      <div class="inline-flex h-7 w-7 flex-none items-center justify-center rounded-lg border border-border bg-secondary text-foreground" aria-hidden="true">
        <FaberMark :width="16" :height="11" />
      </div>
      <MessageContent class="min-w-0 flex-1 gap-2">
        <slot name="plan" />
        <slot name="tools" />
        <ChatMarkdown v-if="content" :source="content" :streaming="Boolean(streaming)" class="min-w-0 pt-[1.5px] text-[14.5px]" />
        <slot />
        <div v-if="streaming && !hideStreamingIndicator" role="status" class="flex min-h-7 items-center">
          <SpinnerAnimationRow
            :label="stopping ? t('正在停止') : t('正在生成')"
            :phase="stopping ? 'stopping' : (streamingPhase ?? (content ? 'responding' : 'thinking'))"
            :stopping="Boolean(stopping)"
          />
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
          <slot name="sources" />
          <MessageFooter v-if="$slots.actions || model" class="mt-1.5 flex flex-wrap items-center gap-1.5 px-0 text-xs text-text-muted">
            <span v-if="model" class="mr-1 min-w-0 truncate font-mono text-[11px] leading-none text-text-muted">{{ model }}</span>
            <slot name="actions" />
          </MessageFooter>
        </template>
      </MessageContent>
    </div>
  </Message>
</template>
