<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowUp, Copy, FolderOpen, History, Plug, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Square, Trash2, Wrench } from '@lucide/vue'
import { toast } from 'vue-sonner'
import type { ChatToolMode } from '@micromatrix/control-plane'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import { dateLocale, t } from '@/composables/useLocale'
import { useChat } from '@/composables/useChat'
import { isTauri } from '@tauri-apps/api/core'
import { desktopApi } from '@/api/desktop'
import { applyWorkspace, hotLocked } from '@/composables/useRuntimeManager'
import { FormField } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import ChatMarkdown from './ChatMarkdown'
import ChatProvidersDrawer from './ChatProvidersDrawer.vue'

const {
  workspace, threads, thread, turns, draft, selected, options, model, toolMode,
  pluginStatus, pluginActionBusy, busy, sending, stopping, refreshing, error, modelError,
  load, newThread, open, remove, refreshModels, refreshPluginStatus, activatePlugins, deactivatePlugins, send, stop,
} = useChat()
const historyVisible = ref(false)
const workspaceVisible = ref(false)
const providersVisible = ref(false)
const directory = ref('')
const toolModeOptions = computed(() => [
  { value: 'plugins' as ChatToolMode, label: t('使用插件') },
  { value: 'readonly' as ChatToolMode, label: t('只读工作区') },
  { value: 'off' as ChatToolMode, label: t('仅对话') },
])
const pluginStatusLabel = computed(() => {
  const status = pluginStatus.value
  if (!status) return ''
  if (status.runtimeRunning) return t('Runtime 运行中 · {count} 个工具', { count: status.toolCount })
  if (status.pluginsActive) return t('本地插件已启用 · {count} 个工具', { count: status.toolCount })
  return t('Runtime 未启动 · 发送时自动启用')
})
async function browse() {
  try {
    const selectedPath = await desktopApi.chooseWorkspace(directory.value)
    if (selectedPath) directory.value = selectedPath
  } catch (e) { toast.error(String(e)) }
}
async function changeDirectory() {
  if (busy.value || hotLocked.value || !directory.value.trim()) return
  if (await applyWorkspace(directory.value)) {
    workspaceVisible.value = false
    await load()
  }
}
const deleting = ref('')
const viewport = ref<HTMLElement>()
const editor = ref<HTMLTextAreaElement>()
const last = computed(() => turns.value.at(-1))
let follow = true
let statusTimer = 0

function onVisibility() {
  if (document.visibilityState === 'visible') void refreshPluginStatus()
}
function trackScroll() {
  const el = viewport.value
  if (el) follow = el.scrollHeight - el.clientHeight - el.scrollTop < 80
}
async function bottom() {
  await nextTick()
  if (viewport.value && follow) viewport.value.scrollTop = viewport.value.scrollHeight
}
function resize() {
  const el = editor.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 164) + 'px'
}
function submit(retry = false) {
  follow = true
  void send(retry)
  editor.value?.focus()
}
function keydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    if (!e.repeat) submit()
  }
}
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success(t('已复制')) }
  catch { toast.error(t('复制失败，请手动复制。')) }
}
watch(draft, resize, { flush: 'post' })
watch(thread, () => { follow = true; void bottom() })
watch(() => [last.value?.answer, last.value?.tools.length, turns.value.length, sending.value], bottom)
onMounted(async () => {
  await load()
  resize()
  await bottom()
  editor.value?.focus()
  statusTimer = window.setInterval(() => void refreshPluginStatus(), 5000)
  window.addEventListener('focus', onVisibility)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  window.clearInterval(statusTimer)
  window.removeEventListener('focus', onVisibility)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <section class="chat">
    <header class="chat-bar">
      <div class="flex min-w-0 items-center gap-1">
        <Select v-if="options.length" v-model="selected" :options="options" :disabled="busy || refreshing"
          :aria-label="t('选择模型')" class="max-w-72" />
        <span v-else class="text-sm text-muted-foreground">{{ refreshing ? t('正在查找模型…') : t('暂无可用模型') }}</span>
        <Button variant="ghost" size="icon" :disabled="busy || refreshing" :title="t('刷新模型')" :aria-label="t('刷新模型')" @click="refreshModels">
          <RefreshCw :size="15" :class="{ 'animate-spin': refreshing }" />
        </Button>
        <Button variant="ghost" size="icon" :disabled="busy" :title="t('模型配置')" :aria-label="t('模型配置')" @click="providersVisible = true">
          <SlidersHorizontal :size="15" />
        </Button>
      </div>
      <div class="flex items-center gap-2">
        <Button size="sm" variant="ghost" :disabled="busy" @click="deleting = ''; historyVisible = true">
          <History :size="16" />{{ t('历史对话') }}
        </Button>
        <Button size="sm" variant="secondary" :disabled="busy" @click="newThread(); editor?.focus()">
          <Plus :size="16" />{{ t('新对话') }}
        </Button>
      </div>
    </header>

    <div ref="viewport" class="chat-scroll" @scroll="trackScroll">
      <div v-if="!turns.length" class="welcome">
        <img src="/workbench-mark.svg" alt="" width="42" height="42" />
        <h2>{{ t('今天想聊点什么？') }}</h2>
        <p>{{ t('支持本机与自定义模型，并可调用已配置的 Faber 插件；对话记录保存在本机。') }}</p>
      </div>
      <div v-else class="transcript">
        <article v-for="(turn, index) in turns" :key="turn.id || 'pending'">
          <div class="question">{{ turn.prompt }}</div>
          <div class="byline"><img src="/workbench-mark.svg" alt="" width="20" height="20" />Faber
            <span class="text-xs font-normal text-muted-foreground">{{ turn.model }}</span>
          </div>
          <div v-for="(tool, n) in turn.tools" :key="n" class="tool"><Wrench :size="13" />{{ tool }}</div>
          <ChatMarkdown v-if="turn.answer" :source="turn.answer" />
          <div v-if="sending && index === turns.length - 1" role="status" class="text-xs text-muted-foreground">
            {{ stopping ? t('正在停止…') : t('正在生成…') }}
          </div>
          <template v-else>
            <p v-if="turn.status === 'error'" role="alert" class="text-sm text-destructive">{{ t(turn.error || '模型生成失败') }}</p>
            <p v-else-if="turn.status !== 'complete'" class="text-xs text-muted-foreground">
              {{ turn.status === 'length' ? t('已达到输出上限') : t('已停止') }}
            </p>
            <div class="mt-1 flex gap-1 text-muted-foreground">
              <Button v-if="turn.answer" size="icon" variant="ghost" :title="t('复制')" :aria-label="t('复制')" @click="copy(turn.answer)">
                <Copy :size="15" />
              </Button>
              <Button v-if="index === turns.length - 1" size="icon" variant="ghost" :disabled="busy || !model"
                :title="t('重新生成')" :aria-label="t('重新生成')" @click="submit(true)"><RotateCcw :size="15" /></Button>
            </div>
          </template>
        </article>
      </div>
    </div>

    <footer class="chat-footer">
      <div v-if="error || modelError" class="mb-2 flex items-center gap-2 text-sm text-destructive" role="alert">
        <span class="min-w-0 flex-1">{{ t(error || modelError) }}</span>
        <Button v-if="modelError && !options.length" variant="outline" size="sm" :disabled="busy" @click="providersVisible = true">
          {{ t('模型配置') }}
        </Button>
        <Button variant="outline" size="sm" :disabled="busy" @click="load">{{ t('重试') }}</Button>
      </div>
      <div class="composer">
        <textarea ref="editor" v-model="draft" rows="2" maxlength="6000" :placeholder="t('输入消息，Shift + Enter 换行')"
          :aria-label="t('消息')" @keydown="keydown" />
        <div class="flex flex-wrap items-center gap-2">
          <Select v-model="toolMode" :options="toolModeOptions" :disabled="busy" :aria-label="t('工具模式')" class="h-8 w-auto min-w-[106px] text-xs" />
          <div v-if="toolMode === 'plugins' && pluginStatus" class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Plug :size="13" class="shrink-0" :class="pluginStatus.pluginsActive ? 'text-foreground' : ''" />
            <span class="truncate">{{ pluginStatusLabel }}</span>
            <button
              v-if="pluginStatus.pluginsActive && !pluginStatus.runtimeRunning"
              type="button"
              class="cursor-pointer underline hover:text-foreground disabled:opacity-50"
              :disabled="busy || pluginActionBusy"
              @click="deactivatePlugins"
            >
              {{ t('停用') }}
            </button>
            <button
              v-else-if="!pluginStatus.pluginsActive"
              type="button"
              class="cursor-pointer underline hover:text-foreground disabled:opacity-50"
              :disabled="busy || pluginActionBusy"
              @click="activatePlugins"
            >
              {{ t('立即启用') }}
            </button>
          </div>
          <button type="button" class="flex min-w-0 max-w-full cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            :aria-label="t('工作目录')" :disabled="busy || hotLocked" :title="workspace" @click="directory = workspace; workspaceVisible = true">
            <FolderOpen :size="14" class="shrink-0" /><span class="truncate">{{ workspace }}</span>
          </button>
          <span class="ml-auto text-xs text-muted-foreground">{{ draft.length > 5000 ? draft.length + '/6000' : '' }}</span>
          <Button v-if="sending" class="rounded-full" size="icon" :disabled="stopping" :aria-label="t('停止生成')" :title="t('停止生成')" @click="stop">
            <Square :size="14" fill="currentColor" />
          </Button>
          <Button v-else class="rounded-full" size="icon" :disabled="busy || !draft.trim() || !model || !workspace"
            :title="t('发送')" :aria-label="t('发送')" @click="submit()"><ArrowUp :size="19" /></Button>
        </div>
      </div>
    </footer>

    <ChatProvidersDrawer v-if="providersVisible" @close="providersVisible = false" />
    <SideDrawer v-if="workspaceVisible" :title="t('工作目录')" :busy="hotLocked" @close="workspaceVisible = false">
      <FormField :label="t('工作目录')">
        <InputGroup>
          <InputGroupInput v-model="directory" :disabled="hotLocked" @keydown.enter="changeDirectory" />
          <InputGroupButton v-if="isTauri()" :disabled="hotLocked" :aria-label="t('工作目录')" @click="browse"><FolderOpen :size="15" /></InputGroupButton>
        </InputGroup>
      </FormField>
      <p class="mt-3 text-xs text-muted-foreground">{{ t('对话和 Runtime 共用工作目录。切换后将打开新对话，原对话保留在原目录的历史记录中。') }}</p>
      <template #footer>
        <Button :disabled="hotLocked || !directory.trim() || directory.trim() === workspace" @click="changeDirectory">{{ t('应用工作目录') }}</Button>
      </template>
    </SideDrawer>
    <SideDrawer v-if="historyVisible" :title="t('历史对话')" :busy="busy" @close="historyVisible = false">
      <div class="mb-4 truncate text-xs text-muted-foreground" :title="workspace">{{ workspace }}</div>
      <p v-if="!threads.length" class="text-sm text-muted-foreground">{{ t('暂无历史对话') }}</p>
      <div v-for="item in threads" :key="item.id" class="history-row" :class="{ 'bg-muted': item.id === thread }">
        <button type="button" class="min-w-0 flex-1 cursor-pointer text-left" :disabled="busy" @click="open(item); historyVisible = false">
          <div class="truncate text-sm font-medium">{{ item.title }}</div>
          <div class="mt-1 truncate text-xs text-muted-foreground">{{ new Date(item.updated).toLocaleString(dateLocale) }} · {{ item.model }}</div>
        </button>
        <template v-if="deleting === item.id">
          <Button size="sm" variant="ghost" @click="deleting = ''">{{ t('取消') }}</Button>
          <Button size="sm" variant="destructive" :disabled="busy" @click="remove(item.id)">{{ t('确认删除') }}</Button>
        </template>
        <Button v-else variant="ghost" size="icon" :aria-label="t('删除')" @click="deleting = item.id"><Trash2 :size="15" /></Button>
      </div>
    </SideDrawer>
  </section>
</template>

<style scoped>
.chat { height: 100%; display: grid; grid-template-rows: auto 1fr auto; min-height: 0; }
:global(.dark) .chat img { filter: invert(1); }
.chat-bar { padding: 16px var(--qc-gutter); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.chat-scroll { min-height: 0; overflow: auto; }
.welcome { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; min-height: 160px; gap: 12px; text-align: center; padding-inline: 24px; }
.welcome h2 { font-size: 24px; line-height: 1.4; font-weight: 600; letter-spacing: -.03em; }
.welcome p { color: oklch(var(--muted-foreground)); }
.transcript, .chat-footer { width: min(760px, 100% - var(--qc-gutter) * 2); margin: 0 auto; }
article { padding: 12px 0 20px; overflow-wrap: anywhere; }
.question { margin: 0 0 24px auto; width: fit-content; max-width: 82%; white-space: pre-wrap; padding: 11px 16px; background: oklch(var(--muted)); border-radius: 18px 18px 4px; line-height: 1.65; }
.byline, .tool, .history-row { display: flex; align-items: center; gap: 8px; }
.byline { margin-bottom: 10px; font-weight: 600; }
.tool { font-family: monospace; font-size: 12px; color: oklch(var(--muted-foreground)); margin-bottom: 8px; }
.history-row { padding: 10px 12px; border-radius: 10px; margin-bottom: 4px; }
.history-row:hover { background: oklch(var(--accent)); }
.chat-footer { padding: 14px 0 24px; }
.composer { border: 1px solid oklch(var(--border)); border-radius: 20px; box-shadow: 0 3px 16px #00000009; padding: 14px 14px 10px 18px; }
.composer:focus-within { border-color: oklch(var(--ring) / .65); }
textarea { display: block; width: 100%; min-height: 54px; resize: none; outline: none; background: transparent; line-height: 1.6; font-size: 15px; }
:deep(.chat-markdown) { line-height: 1.8; font-size: 15px; }
:deep(.chat-markdown p), :deep(.chat-markdown pre), :deep(.chat-markdown blockquote) { margin: .6em 0; }
:deep(.chat-markdown :is(h3,h4,h5,h6)) { font-weight: 600; font-size: 1.1em; margin: 1em 0 .5em; }
:deep(.chat-markdown ul) { list-style: disc; padding-left: 1.6em; }
:deep(.chat-markdown ol) { list-style: decimal; padding-left: 1.6em; }
:deep(.chat-markdown blockquote) { border-left: 3px solid oklch(var(--border)); padding-left: 14px; color: oklch(var(--muted-foreground)); }
:deep(.chat-markdown code) { font-size: .9em; background: oklch(var(--muted)); border-radius: 5px; padding: 2px 5px; }
:deep(.chat-markdown pre) { background: oklch(var(--muted)); border-radius: 12px; padding: 14px; overflow: auto; }
:deep(.chat-markdown pre code) { padding: 0; }
:deep(.chat-markdown table) { border-collapse: collapse; font-size: 14px; margin: 10px 0; }
:deep(.chat-markdown :is(th,td)) { border: 1px solid oklch(var(--border)); text-align: left; padding: 6px 12px; }
:deep(.chat-markdown th) { background: oklch(var(--muted)); }
</style>
