<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  ArrowUp, Folder, LoaderCircle, Monitor, Plug, Plus, FileUp, X,
  Square,
} from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import type { ChatAttachment, ChatContextUsage, ChatModel, ChatPluginItem, ChatPluginStatus, ChatThinkingEffort } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupButton } from '@/components/ui/chat-input-group'
import AttachmentPreview from './AttachmentPreview.vue'
import ContextIndicator from './ContextIndicator.vue'
import ModelSelector from './ModelSelector.vue'
import { Select } from '@/components/ui/select'
import { t } from '@/composables/useLocale'
import {
  applyInlineMarkdownShortcut,
  createMentionElement,
  markdownToFragment,
  serializeToMarkdown,
  wrapSelectionInTag,
} from './wysiwyg'

const props = defineProps<{
  modelValue: string
  contextUsage?: ChatContextUsage | null
  disabled?: boolean
  sending?: boolean
  stopping?: boolean
  canSend?: boolean
  workspace: string
  attachments: ChatAttachment[]
  readingFiles: boolean
  permissionMode: 'safe' | 'trusted' | 'dangerous'
  pluginStatus: ChatPluginStatus | null
  thinkingEffort: ChatThinkingEffort
  selectedModel: string
  modelOptions: readonly (ChatModel & { value: string })[]
  allowedEfforts: readonly ChatThinkingEffort[] | null
  refreshingModels?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'addFiles': [files: File[]]
  'removeFile': [index: number]
  'submit': []
  'stop': []
  'update:permissionMode': [value: 'safe' | 'trusted' | 'dangerous']
  'update:selectedModel': [value: string]
  'update:thinkingEffort': [value: ChatThinkingEffort]
  'refreshModels': []
  'openWorkspace': []
  'openSettings': []
}>()

const editor = ref<HTMLDivElement | null>(null)
const filePicker = ref<HTMLInputElement | null>(null)
const menuOpen = ref(false)
function chooseFiles() {
  menuOpen.value = false
  filePicker.value?.click()
}
function selectedFiles(event: Event) {
  const input = event.target as HTMLInputElement
  emit('addFiles', Array.from(input.files ?? []))
  input.value = ''
}
const isComposing = ref(false)
const mentionOpen = ref(false)
const mentionQuery = ref('')
const mentionIndex = ref(0)
let mentionNode: Text | null = null
let mentionStartOffset = 0
let mentionEndOffset = 0
let syncingFromEditor = false

const isEmpty = computed(() => !props.modelValue.trim())

const workspaceName = computed(() => {
  const parts = props.workspace.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.at(-1) || props.workspace || t('工作目录')
})

const permissionOptions = computed(() => [
  { value: 'safe' as const, label: t('请求批准') },
  { value: 'trusted' as const, label: t('帮我批准') },
  { value: 'dangerous' as const, label: t('完全访问权限') },
])

const permissionLabel = computed(() =>
  permissionOptions.value.find(item => item.value === props.permissionMode)?.label ?? t('请求批准'),
)

const plugins = computed(() => (props.pluginStatus?.plugins ?? []).filter(item =>
  item.kind === 'computer' || (item.kind !== 'skill' && item.enabled && (item.available || item.canLoad)),
))

const filteredMentions = computed<ChatPluginItem[]>(() => {
  const query = mentionQuery.value.trim().toLowerCase()
  const list = plugins.value
  if (!query) return list
  return list.filter(item =>
    [item.mention, item.name, item.id, item.description, ...item.aliases]
      .some(value => value.toLowerCase().includes(query)),
  )
})

watch(filteredMentions, list => {
  if (mentionIndex.value >= list.length) mentionIndex.value = 0
})

function labelMentions(root: ParentNode) {
  for (const chip of root.querySelectorAll<HTMLElement>('[data-mention]')) {
    const id = chip.dataset.mention!
    const name = props.pluginStatus?.plugins.find(item => item.mention === id)?.name || id
    if (chip.textContent !== '@' + name) chip.textContent = '@' + name
  }
}

function restoreDraft(value: string) {
  const el = editor.value
  if (!el) return
  el.replaceChildren(markdownToFragment(value))
  labelMentions(el)
  mentionOpen.value = false
}

onMounted(() => restoreDraft(props.modelValue))
watch(() => props.pluginStatus, () => {
  if (editor.value) labelMentions(editor.value)
})

watch(() => props.modelValue, value => {
  if (syncingFromEditor) {
    syncingFromEditor = false
    return
  }
  restoreDraft(value)
})

function syncModel() {
  const el = editor.value
  if (!el) return
  const markdown = serializeToMarkdown(el)
  if (!markdown && el.querySelectorAll('[data-mention]').length === 0) {
    const plain = (el.textContent ?? '').replaceAll('\u200B', '').trim()
    if (!plain && el.innerHTML !== '') el.innerHTML = ''
  }
  if (markdown !== props.modelValue) {
    syncingFromEditor = true
    emit('update:modelValue', markdown)
  }
}

function updateMentionState() {
  const el = editor.value
  const selection = window.getSelection()
  if (!el || !selection || !selection.isCollapsed || selection.rangeCount === 0) {
    mentionOpen.value = false
    return
  }
  const range = selection.getRangeAt(0)
  const container = range.startContainer
  if (container.nodeType !== Node.TEXT_NODE || !el.contains(container)) {
    mentionOpen.value = false
    return
  }
  const textNode = container as Text
  const caret = range.startOffset
  const before = textNode.data.slice(0, caret)
  const match = before.match(/(?:^|[\s(（【\[])(@([^\s@,，。！？!?：:;；)）】\]]*))$/u)
  if (!match) {
    mentionOpen.value = false
    mentionNode = null
    return
  }
  const full = match[1] ?? ''
  mentionNode = textNode
  mentionStartOffset = caret - full.length
  mentionEndOffset = caret
  mentionQuery.value = match[2] ?? ''
  mentionIndex.value = 0
  mentionOpen.value = true
}

function insertMentionChip(item: ChatPluginItem, fromMenu = false) {
  menuOpen.value = false
  const el = editor.value
  if (!el) return
  el.focus()
  const chip = createMentionElement(item.name || item.mention, item.mention)
  const space = document.createTextNode(' ')
  const selection = window.getSelection()

  if (!fromMenu && mentionNode && el.contains(mentionNode)) {
    const range = document.createRange()
    range.setStart(mentionNode, mentionStartOffset)
    range.setEnd(mentionNode, mentionEndOffset)
    range.deleteContents()
    range.insertNode(space)
    range.insertNode(chip)
  } else if (selection && selection.rangeCount > 0 && el.contains(selection.getRangeAt(0).commonAncestorContainer)) {
    const range = selection.getRangeAt(0)
    range.deleteContents()
    range.insertNode(space)
    range.insertNode(chip)
  } else {
    if (el.lastChild && el.lastChild.nodeType === Node.TEXT_NODE && !/\s$/.test(el.lastChild.textContent ?? '')) {
      el.appendChild(document.createTextNode(' '))
    }
    el.appendChild(chip)
    el.appendChild(space)
  }

  mentionOpen.value = false
  mentionNode = null

  if (selection) {
    const nextRange = document.createRange()
    nextRange.setStart(space, 1)
    nextRange.collapse(true)
    selection.removeAllRanges()
    selection.addRange(nextRange)
  }
  syncModel()
}

function onInput() {
  if (!isComposing.value && editor.value) {
    applyInlineMarkdownShortcut(editor.value)
  }
  syncModel()
  if (!isComposing.value) updateMentionState()
}

function onCompositionStart() {
  isComposing.value = true
}

function onCompositionEnd() {
  isComposing.value = false
  if (editor.value) applyInlineMarkdownShortcut(editor.value)
  syncModel()
  updateMentionState()
}

function onPaste(e: ClipboardEvent) {
  if (e.clipboardData?.files.length) {
    e.preventDefault()
    emit('addFiles', Array.from(e.clipboardData.files))
    return
  }
  const el = editor.value
  const text = e.clipboardData?.getData('text/plain')
  if (!el || !text) return
  e.preventDefault()
  const fragment = markdownToFragment(text)
  labelMentions(fragment)
  const selection = window.getSelection()
  if (selection && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0)
    range.deleteContents()
    const lastNode = fragment.lastChild
    range.insertNode(fragment)
    if (lastNode) {
      const nextRange = document.createRange()
      nextRange.setStartAfter(lastNode)
      nextRange.collapse(true)
      selection.removeAllRanges()
      selection.addRange(nextRange)
    }
  } else {
    el.appendChild(fragment)
  }
  syncModel()
  updateMentionState()
}

const showStop = computed(() => props.sending && (!props.canSend || props.stopping))
const actionLabel = computed(() => showStop.value ? t('停止生成') : props.sending ? t('加入待发送列表') : t('发送'))

function onKeydown(e: KeyboardEvent) {
  if (e.isComposing || isComposing.value || e.keyCode === 229) return

  if (mentionOpen.value && filteredMentions.value.length) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      mentionIndex.value = (mentionIndex.value + 1) % filteredMentions.value.length
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      mentionIndex.value = (mentionIndex.value - 1 + filteredMentions.value.length) % filteredMentions.value.length
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      const target = filteredMentions.value[mentionIndex.value]
      if (target) insertMentionChip(target)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      mentionOpen.value = false
      return
    }
  }

  if (e.key === 'Escape' && props.sending && !props.stopping && !e.repeat) {
    e.preventDefault()
    emit('stop')
    return
  }

  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && editor.value) {
    const key = e.key.toLowerCase()
    if (key === 'b') {
      e.preventDefault()
      wrapSelectionInTag(editor.value, 'strong')
      syncModel()
      return
    }
    if (key === 'i') {
      e.preventDefault()
      wrapSelectionInTag(editor.value, 'em')
      syncModel()
      return
    }
    if (key === 'e') {
      e.preventDefault()
      wrapSelectionInTag(editor.value, 'code')
      syncModel()
      return
    }
  }

  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (!e.repeat && props.canSend) {
      syncModel()
      emit('submit')
    }
  }
}

function iconFor(kind: ChatPluginItem['kind']) {
  switch (kind) {
    case 'computer': return Monitor
    case 'mcp': return Plug
  }
}

function focus() {
  nextTick(() => editor.value?.focus())
}

defineExpose({ focus })
</script>

<template>
  <div class="relative">
    <div v-if="mentionOpen && filteredMentions.length" class="ai-mention-popover" role="listbox" :aria-label="t('提及插件')">
      <button
        v-for="(item, index) in filteredMentions"
        :key="item.id"
        type="button"
        role="option"
        :aria-selected="index === mentionIndex"
        class="ai-mention-option"
        :class="{ 'is-active': index === mentionIndex }"
        @mousedown.prevent="insertMentionChip(item)"
        @mouseenter="mentionIndex = index"
      >
        <span class="grid size-7 flex-none place-items-center rounded-md border border-border bg-secondary text-foreground">
          <component :is="iconFor(item.kind)" :size="14" aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1 text-left leading-tight">
          <span class="flex min-w-0 items-center gap-1.5 overflow-hidden">
            <span class="min-w-0 flex-1 truncate text-sm font-medium text-foreground" :title="item.name">{{ item.name }}</span>
            <span v-if="item.kind === 'computer'" class="shrink-0 text-xs text-muted-foreground">{{ t('电脑') }}</span>
          </span>
          <span class="mt-0.5 block truncate text-xs text-muted-foreground">{{ t(item.enabled ? item.description : '未启用 · 发送消息时可设置') }}</span>
        </span>
      </button>
    </div>

    <InputGroup class="ai-prompt-card h-auto flex-col gap-0">
      <input ref="filePicker" type="file" multiple hidden :disabled="disabled" @change="selectedFiles" />
      <InputGroupAddon align="block-start" v-if="attachments.length || readingFiles" class="flex flex-wrap items-center gap-2 px-3 pt-3">
        <span v-for="(file, index) in attachments" :key="index"
          class="relative inline-flex max-w-full items-center gap-1.5 text-xs"
          :class="'data' in file || ('poster' in file && file.poster) ? '' : 'rounded-lg border border-border bg-background py-1 pl-2 pr-1'">
          <AttachmentPreview :file="file" compact />
          <Button type="button" size="icon" variant="ghost" class="size-5 shrink-0" :disabled="disabled"
            :class="{ 'absolute -right-1 -top-1 rounded-full border bg-background shadow-xs': 'data' in file || ('poster' in file && file.poster) }"
            :aria-label="t('移除 {name}', { name: file.name })" @click="emit('removeFile', index)"><X :size="13" /></Button>
        </span>
        <span v-if="readingFiles" role="status" class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircle :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {{ t('正在读取文件') }}
        </span>
      </InputGroupAddon>
      <div
        data-slot="input-group-control"
        ref="editor"
        contenteditable="true"
        role="textbox"
        aria-multiline="true"
        class="ai-prompt-editor"
        :data-empty="isEmpty ? 'true' : 'false'"
        :data-placeholder="t('今天有什么可以帮您？')"
        :aria-label="t('消息')"
        @input="onInput"
        @paste="onPaste"
        @click="updateMentionState"
        @keyup="e => { if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) updateMentionState() }"
        @keydown="onKeydown"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
      />

      <InputGroupAddon align="block-end" class="ai-prompt-toolbar">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <PopoverRoot v-model:open="menuOpen">
            <PopoverTrigger as-child>
              <InputGroupButton type="button" size="icon-sm" class="size-8 rounded-[9px] bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground" :disabled="disabled"
                :aria-label="t('添加文件或插件')" :title="t('添加文件或插件')"><Plus :size="16" /></InputGroupButton>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent side="top" align="start" :side-offset="8" :collision-padding="12"
                class="ai-plus-menu" @close-auto-focus.prevent>
                <button type="button" class="ai-menu-item" @click="chooseFiles">
                  <FileUp :size="16" class="shrink-0" />
                  <span>{{ t('上传文件') }}</span>
                </button>
                <template v-if="plugins.length">
                  <div class="mx-2 my-1 border-t border-border" />
                  <div class="px-2.5 pb-1 pt-1 text-xs text-muted-foreground">{{ t('插件') }}</div>
                  <button v-for="item in plugins" :key="item.id" type="button" class="ai-menu-item"
                    @click="insertMentionChip(item, true)">
                    <component :is="iconFor(item.kind)" :size="16" class="shrink-0" />
                    <span class="min-w-0 flex-1">
                      <span class="block truncate font-medium" :title="item.name">{{ item.name }}</span>
                      <span class="block truncate text-xs text-muted-foreground">{{ t(item.enabled ? item.description : '未启用 · 发送消息时可设置') }}</span>
                    </span>
                  </button>
                </template>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>

          <div class="inline-flex items-center rounded-[9px] border border-border bg-secondary p-0.5" role="group" :aria-label="t('工作模式')">
            <button type="button" disabled :title="t('暂未开放')" class="cursor-not-allowed rounded-[7px] border-0 bg-transparent px-2.5 py-1 text-[12.5px] leading-[1.25] font-medium text-text-muted opacity-42">Chat</button>
            <button type="button" class="cursor-pointer rounded-[7px] border-0 bg-card px-2.5 py-1 text-[12.5px] leading-[1.25] font-medium text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.07)]">Work</button>
          </div>

          <button
            type="button"
            class="ai-pill-btn ai-workspace hidden min-w-0 max-w-[136px] sm:inline-flex"
            :disabled="disabled || sending"
            :title="workspace"
            :aria-label="t('工作目录')"
            @click="emit('openWorkspace')"
          >
            <Folder :size="13" class="shrink-0" aria-hidden="true" />
            <span class="truncate font-mono leading-none">{{ workspaceName }}</span>
          </button>
        </div>

        <div class="ai-prompt-actions ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <Select
            :model-value="permissionMode"
            :options="permissionOptions"
            :disabled="disabled || sending"
            :aria-label="t('权限模式')"
            :title="permissionMode === 'trusted' ? t('当前对话模型逐次审核工具调用，无法判断时由你批准。') : permissionLabel"
            class="ai-pill-select shrink-0"
            @update:model-value="value => emit('update:permissionMode', value)"
          >
            <span class="inline-flex items-center gap-1 text-xs leading-none">
              <span>{{ permissionLabel }}</span>
            </span>
          </Select>

          <div class="ai-model-actions flex min-w-0 items-center gap-1.5">
            <ContextIndicator v-if="contextUsage" :usage="contextUsage" />
            <ModelSelector
              v-if="modelOptions.length"
              :model="selectedModel"
              :effort="thinkingEffort"
              :options="modelOptions"
              :allowed-efforts="allowedEfforts"
              :disabled="!!disabled || !!sending"
              :refreshing="!!refreshingModels"
              @open="emit('refreshModels')"
              @update:model="emit('update:selectedModel', $event)"
              @update:effort="emit('update:thinkingEffort', $event)"
            />
            <button
              v-else
              type="button"
              class="ai-pill-btn"
              :disabled="disabled || sending"
              @click="emit('openSettings')"
            >
              <LoaderCircle v-if="refreshingModels" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span class="leading-none">{{ refreshingModels ? t('正在查找模型') : t('去设置模型') }}</span>
            </button>

            <InputGroupButton
              type="button"
              size="icon-sm" variant="default"
              class="size-8 shrink-0 rounded-xl"
              :disabled="showStop ? stopping : !canSend"
              :aria-label="actionLabel"
              :title="sending && !showStop ? t('加入待发送列表，按 Esc 停止生成') : actionLabel"
              @click="showStop ? emit('stop') : emit('submit')"
            >
              <Square v-if="showStop" :size="12" fill="currentColor" />
              <ArrowUp v-else :size="16" />
            </InputGroupButton>
          </div>
        </div>
      </InputGroupAddon>
    </InputGroup>
  </div>
</template>

<style scoped>
.ai-prompt-card {
  background: oklch(var(--card));
  border: 1px solid var(--border-control);
  border-radius: 20px;
  padding: 14px;
  box-shadow: var(--shadow-composer);
  transition: border-color 150ms ease, box-shadow 150ms ease;
}
.ai-prompt-card:focus-within {
  background: oklch(var(--card));
  border-color: var(--border-strong);
  box-shadow: var(--shadow-composer-focus);
}
.ai-prompt-editor {
  position: relative;
  display: block;
  width: 100%;
  min-height: 52px;
  max-height: 220px;
  overflow-y: auto;
  padding: 2px 4px 8px;
  outline: none;
  color: oklch(var(--foreground));
  font-size: 15px;
  line-height: 1.6;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.ai-prompt-editor[data-empty="true"]::before {
  content: attr(data-placeholder);
  position: absolute;
  left: 4px;
  right: 4px;
  top: 2px;
  color: var(--text-muted);
  pointer-events: none;
}
.ai-prompt-editor :deep(p) { margin: 0.2em 0; }
.ai-prompt-editor :deep(p:first-child) { margin-top: 0; }
.ai-prompt-editor :deep(p:last-child) { margin-bottom: 0; }
.ai-prompt-editor :deep(:is(h3,h4,h5,h6)) { font-weight: 600; font-size: 1.08em; margin: 0.35em 0 0.2em; }
.ai-prompt-editor :deep(ul) { list-style: disc; padding-left: 1.5em; margin: 0.25em 0; }
.ai-prompt-editor :deep(ol) { list-style: decimal; padding-left: 1.5em; margin: 0.25em 0; }
.ai-prompt-editor :deep(blockquote) { border-left: 3px solid oklch(var(--border)); padding-left: 10px; color: oklch(var(--muted-foreground)); margin: 0.25em 0; }
.ai-prompt-editor :deep(code) { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.88em; background: oklch(var(--background) / 0.75); border-radius: 5px; padding: 1px 5px; }
.ai-prompt-editor :deep(pre) { background: oklch(var(--background) / 0.75); border: 1px solid oklch(var(--border)); border-radius: 10px; padding: 8px 11px; margin: 0.35em 0; overflow-x: auto; }
.ai-prompt-editor :deep(pre code) { background: transparent; padding: 0; }

.ai-prompt-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 0 0;
}
.ai-pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border-radius: 9px;
  border: 0;
  background: oklch(var(--secondary));
  font-size: 12px;
  line-height: 1;
  color: oklch(var(--muted-foreground));
  transition: background-color 130ms ease, color 130ms ease;
}
@media (max-width: 480px) {
  .ai-prompt-actions { display: contents; }
  .ai-model-actions { width: 100%; gap: 4px; justify-content: flex-end; }
  .ai-prompt-actions :deep(.ai-effort-select),
  .ai-prompt-actions :deep(.ai-model-select) { padding-inline: 4px; gap: 3px; }
  .ai-prompt-actions :deep(.ai-model-select) {
    flex: 1 1 0;
    max-width: none;
    min-width: 0;
  }
  .ai-workspace span { display: none; }
  .ai-workspace { flex-shrink: 0; padding: 0 6px; }
  .ai-prompt-editor[data-empty="true"] { min-height: 68px; }
  .ai-prompt-editor[data-empty="true"]::before {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
}
.ai-pill-btn:hover:not(:disabled) {
  background: oklch(var(--accent));
  color: oklch(var(--foreground));
}
:deep(.ai-pill-select) {
  height: 32px;
  width: auto;
  padding: 0 8px;
  border-radius: 9px;
  border: 0 !important;
  background: oklch(var(--secondary)) !important;
  color: oklch(var(--muted-foreground));
  font-size: 12px;
  line-height: 1;
}
:deep(.ai-pill-select:hover:not(:disabled)) {
  background: oklch(var(--accent)) !important;
  color: oklch(var(--foreground));
}
.ai-prompt-actions :deep(.ai-effort-select),
.ai-prompt-actions :deep(.ai-model-select) { font-size: 12px; }
.ai-mention-popover {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 8px);
  z-index: 40;
  max-height: min(280px, 45vh);
  overflow-x: hidden;
  overflow-y: auto;
  grid-template-columns: minmax(0, 1fr);
  padding: 6px;
  border-radius: 14px;
  background: oklch(var(--card));
  border: 1px solid oklch(var(--border));
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.18);
  display: grid;
  gap: 2px;
}
.ai-mention-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  padding: 7px 9px;
  border-radius: 9px;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.ai-mention-option.is-active,
.ai-mention-option:hover {
  background: oklch(var(--accent));
}
:global(.ai-plus-menu) {
  z-index: 50;
  width: min(340px, calc(100vw - 24px));
  max-height: min(420px, var(--reka-popover-content-available-height, 420px));
  overflow-x: hidden;
  overflow-y: auto;
  padding: 6px;
  background: oklch(var(--card));
  border: 1px solid oklch(var(--border));
  border-radius: 14px;
  box-shadow: 0 12px 36px rgb(0 0 0 / 0.22);
}
.ai-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border-radius: 9px;
  font-size: 13px;
  text-align: left;
}
.ai-menu-item:hover, .ai-menu-item:focus-visible { background: oklch(var(--accent)); }
</style>
