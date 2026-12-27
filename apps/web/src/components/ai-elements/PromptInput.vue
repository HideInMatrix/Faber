<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowUp, FolderOpen, Monitor, Plug, Plus,
  RefreshCw, ShieldCheck, Sparkles, Square,
} from '@lucide/vue'
import { PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import type { ChatPluginItem, ChatPluginStatus, ChatToolMode } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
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
  disabled?: boolean
  sending?: boolean
  stopping?: boolean
  canSend?: boolean
  workspace: string
  workspaceLocked?: boolean
  permissionMode: 'safe' | 'trusted' | 'dangerous'
  toolMode: ChatToolMode
  pluginStatus: ChatPluginStatus | null
  selectedModel: string
  modelOptions: readonly { value: string; label: string }[]
  refreshingModels?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'submit': []
  'stop': []
  'update:toolMode': [value: ChatToolMode]
  'update:permissionMode': [value: 'safe' | 'trusted' | 'dangerous']
  'update:selectedModel': [value: string]
  'openWorkspace': []
  'openSettings': []
  'refreshModels': []
}>()

const editor = ref<HTMLDivElement | null>(null)
const menuOpen = ref(false)
const isComposing = ref(false)
const mentionOpen = ref(false)
const mentionQuery = ref('')
const mentionIndex = ref(0)
let mentionNode: Text | null = null
let mentionStartOffset = 0
let mentionEndOffset = 0
let syncingFromEditor = false

const toolOptions = computed(() => [
  { value: 'plugins' as const, label: t('使用插件') },
  { value: 'readonly' as const, label: t('只读工作区') },
  { value: 'off' as const, label: t('仅对话') },
])
const startedPlugins = computed<ChatPluginItem[]>(() =>
  (props.pluginStatus?.plugins ?? []).filter(item => item.available && item.status === 'started' && props.toolMode === 'plugins'),
)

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

const filteredMentions = computed<ChatPluginItem[]>(() => {
  const query = mentionQuery.value.trim().toLowerCase()
  const list = startedPlugins.value
  if (!query) return list
  return list.filter(item =>
    [item.mention, item.name, item.id, item.description, ...item.aliases]
      .some(value => value.toLowerCase().includes(query)),
  )
})

watch(filteredMentions, list => {
  if (mentionIndex.value >= list.length) mentionIndex.value = 0
})

watch(() => props.modelValue, value => {
  if (syncingFromEditor) {
    syncingFromEditor = false
    return
  }
  const el = editor.value
  if (!el) return
  if (!value) {
    el.innerHTML = ''
    mentionOpen.value = false
    return
  }
  el.innerHTML = ''
  el.appendChild(markdownToFragment(value))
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
  const el = editor.value
  if (!el) return
  el.focus()
  const useChinese = !fromMenu && /[\u4e00-\u9fff]/.test(mentionQuery.value) && item.aliases.some(a => /[\u4e00-\u9fff]/.test(a))
  const label = useChinese ? (item.aliases.find(a => /[\u4e00-\u9fff]/.test(a)) ?? item.mention) : item.mention
  const chip = createMentionElement(label, item.mention)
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
  menuOpen.value = false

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
  const el = editor.value
  const text = e.clipboardData?.getData('text/plain')
  if (!el || !text) return
  e.preventDefault()
  const fragment = markdownToFragment(text)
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
    case 'skill': return Sparkles
  }
}

function focus() {
  nextTick(() => editor.value?.focus())
}

defineExpose({ focus })
</script>

<template>
  <div class="relative">
    <div v-if="mentionOpen && filteredMentions.length" class="ai-mention-popover" role="listbox" :aria-label="t('插件与工具')">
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
        <span class="qc-tile !size-7 !rounded-md">
          <component :is="iconFor(item.kind)" :size="14" aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1 text-left leading-tight">
          <span class="flex items-center gap-1.5">
            <span class="truncate text-sm font-medium text-foreground">{{ item.name }}</span>
            <span v-if="item.kind === 'computer'" class="text-xs text-muted-foreground">{{ t('电脑') }}</span>
            <span class="font-mono text-[11px] text-muted-foreground">@{{ item.mention }}</span>
          </span>
          <span class="mt-0.5 block truncate text-xs text-muted-foreground">{{ t(item.description) }}</span>
        </span>
      </button>
    </div>

    <PopoverRoot v-model:open="menuOpen">
      <PopoverAnchor as-child>
        <div class="ai-prompt-card">
          <div
            ref="editor"
            contenteditable="true"
            role="textbox"
            aria-multiline="true"
            class="ai-prompt-editor"
            :data-empty="isEmpty ? 'true' : 'false'"
            :data-placeholder="t('和 Faber 一起工作，输入 @ 调用工具，支持 Markdown')"
            :aria-label="t('消息')"
            @input="onInput"
            @paste="onPaste"
            @click="updateMentionState"
            @keyup="e => { if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) updateMentionState() }"
            @keydown="onKeydown"
            @compositionstart="onCompositionStart"
            @compositionend="onCompositionEnd"
          />

          <div class="ai-prompt-toolbar">
            <div class="flex min-w-0 items-center gap-1">
              <PopoverTrigger as-child>
                <Button
                  type="button"
                  variant="ghost"
                  :size="toolMode === 'plugins' ? 'icon' : 'sm'"
                  class="h-8 rounded-full text-foreground"
                  :disabled="disabled"
                  :aria-label="t('插件与工具')"
                  :title="t('插件与工具')"
                >
                  <Plus :size="17" />
                  <span v-if="toolMode !== 'plugins'" class="text-xs">{{ toolMode === 'readonly' ? t('只读工作区') : t('仅对话') }}</span>
                </Button>
              </PopoverTrigger>

              <PopoverPortal>
                <PopoverContent side="top" align="start" :side-offset="8" :collision-padding="12" class="ai-plus-menu">
                  <div class="ai-menu-heading">{{ t('插件与工具') }}</div>
                  <div class="flex gap-1 p-1" role="group" :aria-label="t('工具模式')">
                    <Button v-for="option in toolOptions" :key="option.value" size="sm" class="flex-1"
                      :variant="toolMode === option.value ? 'secondary' : 'ghost'" :aria-pressed="toolMode === option.value"
                      :disabled="disabled" @click="emit('update:toolMode', option.value)">{{ option.label }}</Button>
                  </div>
                  <template v-if="startedPlugins.length">
                    <button
                      v-for="item in startedPlugins"
                      :key="item.id"
                      type="button"
                      class="ai-menu-item"
                      @click="insertMentionChip(item, true)"
                    >
                      <span class="qc-tile !size-7 !rounded-md">
                        <component :is="iconFor(item.kind)" :size="14" aria-hidden="true" />
                      </span>
                      <span class="min-w-0 flex-1 leading-tight">
                        <span class="flex items-center gap-1.5">
                          <span class="truncate font-medium text-foreground">{{ item.name }}</span>
                          <span v-if="item.kind === 'computer'" class="text-[11px] text-muted-foreground">{{ t('电脑') }}</span>
                          <span class="font-mono text-[11px] text-muted-foreground">@{{ item.mention }}</span>
                        </span>
                        <span class="mt-0.5 block truncate text-[11px] text-muted-foreground">{{ t(item.description) }}</span>
                      </span>
                    </button>
                  </template>
                  <div v-else-if="toolMode === 'plugins'" class="px-2.5 py-3 text-xs text-muted-foreground">
                    {{ t('暂无已启动的插件') }}
                  </div>
                </PopoverContent>
              </PopoverPortal>

              <Select
                v-if="toolMode === 'plugins'"
                :model-value="permissionMode"
                :options="permissionOptions"
                :disabled="disabled"
                :aria-label="t('权限模式')"
                class="ai-pill-select"
                @update:model-value="value => emit('update:permissionMode', value)"
              >
                <span class="inline-flex items-center gap-1.5 text-xs leading-none">
                  <ShieldCheck :size="13" class="shrink-0 opacity-75" />
                  <span>{{ permissionLabel }}</span>
                </span>
              </Select>

              <button
                type="button"
                class="ai-pill-btn hidden max-w-[160px] sm:inline-flex"
                :disabled="disabled || workspaceLocked"
                :title="workspace"
                :aria-label="t('工作目录')"
                @click="emit('openWorkspace')"
              >
                <FolderOpen :size="13" class="shrink-0 opacity-75" />
                <span class="truncate leading-none">{{ workspaceName }}</span>
              </button>
            </div>

            <div class="ml-auto flex min-w-0 items-center gap-1">
              <Select
                v-if="modelOptions.length"
                :model-value="selectedModel"
                :options="modelOptions"
                :disabled="disabled || refreshingModels"
                :aria-label="t('选择模型')"
                class="ai-model-select max-w-[220px]"
                @update:model-value="value => emit('update:selectedModel', value)"
              />
              <button
                v-else
                type="button"
                class="ai-pill-btn"
                :disabled="disabled"
                @click="emit('openSettings')"
              >
                <span class="leading-none">{{ refreshingModels ? t('正在查找模型…') : t('去设置模型') }}</span>
              </button>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-8 rounded-full text-muted-foreground hover:text-foreground"
                :disabled="disabled || refreshingModels"
                :title="t('刷新模型')"
                :aria-label="t('刷新模型')"
                @click="emit('refreshModels')"
              >
                <RefreshCw :size="14" :class="{ 'animate-spin': refreshingModels }" />
              </Button>

              <span v-if="modelValue.length > 5000" class="text-[11px] leading-none text-muted-foreground">{{ modelValue.length }}/6000</span>

              <Button
                v-if="sending"
                type="button"
                size="icon"
                class="ml-0.5 size-8 rounded-full"
                :disabled="stopping"
                :aria-label="t('停止生成')"
                :title="t('停止生成')"
                @click="emit('stop')"
              >
                <Square :size="13" fill="currentColor" />
              </Button>
              <Button
                v-else
                type="button"
                size="icon"
                class="ml-0.5 size-8 rounded-full"
                :disabled="!canSend"
                :aria-label="t('发送')"
                :title="t('发送')"
                @click="emit('submit')"
              >
                <ArrowUp :size="17" />
              </Button>
            </div>
          </div>
        </div>
      </PopoverAnchor>
    </PopoverRoot>
  </div>
</template>

<style scoped>
.ai-prompt-card {
  background: oklch(var(--qc-chat-composer));
  border: 1px solid oklch(var(--border));
  border-radius: 22px;
  box-shadow: 0 4px 18px rgb(0 0 0 / 0.06);
  transition: background-color 150ms ease-out, border-color 150ms ease-out, box-shadow 150ms ease-out;
}
.ai-prompt-card:focus-within {
  background: oklch(var(--qc-chat-composer-focus));
  border-color: oklch(var(--ring) / 0.6);
  box-shadow: 0 6px 24px rgb(0 0 0 / 0.1), 0 0 0 1px oklch(var(--ring) / 0.25);
}
.ai-prompt-editor {
  position: relative;
  display: block;
  width: 100%;
  min-height: 56px;
  max-height: 220px;
  overflow-y: auto;
  padding: 14px 18px 8px;
  outline: none;
  color: oklch(var(--foreground));
  font-size: 14.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.ai-prompt-editor[data-empty="true"]::before {
  content: attr(data-placeholder);
  position: absolute;
  left: 18px;
  top: 14px;
  color: oklch(var(--muted-foreground));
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
  gap: 6px;
  padding: 2px 10px 10px;
}
.ai-pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border-radius: 9999px;
  border: 0;
  background: transparent;
  font-size: 12.5px;
  line-height: 1;
  color: oklch(var(--muted-foreground));
  transition: background-color 140ms ease, color 140ms ease;
}
.ai-pill-btn:hover:not(:disabled) {
  background: oklch(var(--accent));
  color: oklch(var(--foreground));
}
:deep(.ai-pill-select) {
  height: 32px;
  width: auto;
  padding: 0 10px;
  border-radius: 9999px;
  background: transparent !important;
  color: oklch(var(--muted-foreground));
  font-size: 12.5px;
  line-height: 1;
}
:deep(.ai-pill-select:hover:not(:disabled)) {
  background: oklch(var(--accent)) !important;
  color: oklch(var(--foreground));
}
:deep(.ai-model-select) {
  height: 32px;
  width: auto;
  padding: 0 10px;
  border-radius: 9999px;
  background: transparent !important;
  color: oklch(var(--foreground));
  font-size: 12.5px;
  line-height: 1;
}
:deep(.ai-model-select:hover:not(:disabled)) {
  background: oklch(var(--accent)) !important;
}
.ai-mention-popover {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 8px);
  z-index: 40;
  max-height: 280px;
  overflow: auto;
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
  width: min(360px, calc(100vw - 24px));
  max-height: min(460px, var(--reka-popover-content-available-height, 460px));
  overflow: auto;
  padding: 6px;
  border-radius: 14px;
  background: oklch(var(--card));
  border: 1px solid oklch(var(--border));
  color: oklch(var(--foreground));
  box-shadow: 0 12px 36px rgb(0 0 0 / 0.22);
  display: grid;
  gap: 2px;
}
:global(.ai-menu-heading) {
  padding: 4px 10px 3px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  color: oklch(var(--muted-foreground));
}
:global(.ai-menu-item) {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 6px 10px;
  border-radius: 9px;
  border: 0;
  background: transparent;
  color: oklch(var(--foreground));
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
:global(.ai-menu-item:hover:not(:disabled)) {
  background: oklch(var(--accent));
}
:global(.ai-menu-item:disabled) {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
