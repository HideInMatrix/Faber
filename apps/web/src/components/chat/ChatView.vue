<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Clock3, Copy, FolderOpen, History, Paperclip, Play, Plus, RotateCcw, Trash2, X } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Item, ItemActions, ItemContent, ItemTitle } from '@/components/ui/item'
import { Button } from '@/components/ui/button'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import { dateLocale, t } from '@/composables/useLocale'
import { useChat } from '@/composables/useChat'
import { isTauri } from '@tauri-apps/api/core'
import { chatApi, desktopApi } from '@/api/desktop'
import { FormField } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import VirtualTurns from '../ai-elements/VirtualTurns.vue'
import Conversation from '../ai-elements/Conversation.vue'
import Message from '../ai-elements/Message.vue'
import { MENTION_PATTERN } from '../ai-elements/wysiwyg'
import ToolCallGroup from '../ai-elements/ToolCallGroup.vue'
import PromptInput from '../ai-elements/PromptInput.vue'

const router = useRouter()
const {
  workspace, threads, deleting: pendingDeletes, thread, turns, draft, selected, thinkingEffort, allowedEfforts, options, model,
  browserChoice, choosingProfile, chooseBrowserProfile,
  pluginStatus, busy, sending, stopping, refreshing, error, modelError,
  load, newThread, open, remove, refreshModels, refreshPluginStatus,
  queued, sendNext, inputDisabled, attachments, readingFiles, addFiles, changeWorkspace, setPermissionMode, send, stop,
} = useChat()

const mentionLabels = computed(() => new Map(
  pluginStatus.value?.plugins.map(item => ['@' + item.mention, '@' + (item.name || item.mention)]),
))
function threadTitle(title: string) {
  return title.replace(MENTION_PATTERN, (_, prefix, mention) => prefix + (mentionLabels.value.get(mention) ?? mention))
}

const historyVisible = ref(false)
const query = ref('')
const results = ref<typeof threads.value>()
watch([query, historyVisible, threads], ([value, visible], _, cleanup) => {
  if (!visible) query.value = ''
  results.value = undefined
  if (!visible || !value.trim()) return
  let cancelled = false
  const timer = window.setTimeout(async () => {
    try {
      const data = await chatApi.list(value)
      if (!cancelled && data.workspace === workspace.value) results.value = data.threads
    } catch (error) { if (!cancelled) toast.error(String(error)) }
  }, 200)
  cleanup(() => { cancelled = true; window.clearTimeout(timer) })
})
const workspaceVisible = ref(false)
const directory = ref('')
const deleting = ref('')
const promptInput = ref<InstanceType<typeof PromptInput> | null>(null)

const canSend = computed(() => Boolean(!inputDisabled.value && (draft.value.trim() || attachments.value.length) && model.value && workspace.value))
const permissionMode = computed(() => pluginStatus.value?.permissionMode ?? 'safe')

let statusTimer = 0
function onVisibility() {
  if (document.visibilityState === 'visible') void refreshPluginStatus()
}

async function browse() {
  try {
    const selectedPath = await desktopApi.chooseWorkspace(directory.value)
    if (selectedPath) directory.value = selectedPath
  } catch (e) { toast.error(String(e)) }
}

async function changeDirectory() {
  if (busy.value || !directory.value.trim()) return
  if (await changeWorkspace(directory.value)) workspaceVisible.value = false
}

function submit(retry = false) {
  void send(retry)
  promptInput.value?.focus()
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success(t('已复制')) }
  catch { toast.error(t('复制失败，请手动复制。')) }
}

onMounted(async () => {
  statusTimer = window.setInterval(() => void refreshPluginStatus(), 5000)
  window.addEventListener('focus', onVisibility)
  document.addEventListener('visibilitychange', onVisibility)
  await load()
  promptInput.value?.focus()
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
      <div class="flex items-center gap-2 ml-auto">
        <Button size="sm" variant="ghost" @click="deleting = ''; historyVisible = true">
          <History :size="15" /><span>{{ t('历史对话') }}</span>
        </Button>
        <Button size="sm" variant="secondary" @click="newThread(); promptInput?.focus()">
          <Plus :size="15" /><span>{{ t('新对话') }}</span>
        </Button>
      </div>
    </header>

    <Conversation :key="thread" :busy="sending">
      <div v-if="!turns.length" class="welcome">
        <div class="qc-logo qc-logo-lg" aria-hidden="true">
          <img src="/workbench-mark.svg" alt="Faber" />
        </div>
        <h2>{{ t('今天想聊点什么？') }}</h2>
        <p>{{ t('支持本机与自定义模型，并可调用已配置的 Faber 插件；对话记录保存在本机。') }}</p>
      </div>
      <VirtualTurns v-else v-slot="{ turn, index }" :turns="turns">
        <Message role="user" :content="turn.prompt" :mention-labels="mentionLabels" :attachments="turn.attachments ?? []" @copy-path="path => copy(workspace + '/' + path)" />
        <Message
          role="assistant"
          :content="turn.activities?.length ? '' : turn.answer"
          :model="turn.model"
          :streaming="sending && index === turns.length - 1"
          :stopping="stopping"
          :status="turn.status"
          v-bind="{ ...(turn.error && { error: turn.error }), ...(turn.errorDetail && { errorDetail: turn.errorDetail }) }"
        >
          <ToolCallGroup v-if="turn.activities?.length" :activities="turn.activities" :answer="turn.answer" :streaming="sending && index === turns.length - 1" />
          <template v-if="!turn.activities?.length && turn.tools.length" #tools>
            <details class="min-w-0 text-xs text-muted-foreground">
              <summary class="cursor-pointer">{{ t('{count} 步操作', { count: turn.tools.length }) }}</summary>
              <div v-for="(step, i) in turn.tools" :key="i" class="mt-1 font-mono">{{ step }}</div>
            </details>
          </template>
          <template #actions>
            <Button v-if="turn.answer" size="icon" variant="ghost" class="size-7" :title="t('复制')" :aria-label="t('复制')" @click="copy(turn.answer)">
              <Copy :size="14" />
            </Button>
            <Button
              v-if="index === turns.length - 1"
              size="icon"
              variant="ghost"
              class="size-7"
              :disabled="busy || !model || queued.length > 0"
              :title="t('重新生成')"
              :aria-label="t('重新生成')"
              @click="submit(true)"
            >
              <RotateCcw :size="14" />
            </Button>
          </template>
        </Message>
      </VirtualTurns>
    </Conversation>

    <footer class="chat-footer">
      <div v-if="error || modelError" class="mb-2 flex items-center gap-2 text-sm text-destructive" role="alert">
        <span class="max-h-[30vh] min-w-0 flex-1 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{{ t(error || modelError) }}</span>
        <Button v-if="modelError && !options.length" variant="outline" size="sm" :disabled="busy" @click="router.push({ name: 'settings' })">
          {{ t('去设置模型') }}
        </Button>
        <Button variant="outline" size="sm" :disabled="busy" @click="load">{{ t('重试') }}</Button>
      </div>

      <Item v-if="browserChoice" variant="outline" size="sm" class="mb-2 bg-background">
        <ItemContent>
          <ItemTitle><span role="status">{{ t('请选择本次打开网页使用的浏览器配置') }}</span></ItemTitle>
        </ItemContent>
        <ItemActions class="max-h-[26vh] w-full flex-wrap overflow-y-auto">
          <Button v-for="(count, index) in browserChoice.tabCounts" :key="index" variant="outline" size="sm"
            :disabled="choosingProfile || stopping" @click="chooseBrowserProfile(index)">
            {{ t('配置 {index} · {count} 个可见标签页', { index: index + 1, count }) }}
          </Button>
          <Button variant="ghost" size="sm" :disabled="choosingProfile || stopping" @click="stop">{{ t('取消') }}</Button>
        </ItemActions>
      </Item>
      <div v-if="queued.length" class="mb-2 max-h-32 overflow-y-auto rounded-xl bg-muted px-3 py-1 text-xs" aria-live="polite">
        <div v-for="(item, index) in queued" :key="index" class="flex items-center gap-2">
          <Clock3 :size="14" class="shrink-0 text-muted-foreground" aria-hidden="true" />
          <span class="shrink-0 text-muted-foreground">{{ t('待发送') }}</span>
          <span class="min-w-0 flex-1 truncate" :title="threadTitle(item.prompt)">{{ threadTitle(item.prompt) }}</span>
          <span v-if="item.files.length" class="flex items-center gap-1 text-muted-foreground" :title="item.files.map(file => file.name).join(', ')">
            <Paperclip :size="13" />{{ item.files.length }}
          </span>
          <Button v-if="!sending && index === 0" size="sm" variant="ghost" :disabled="busy || !model" @click="sendNext">
            <Play :size="14" />{{ t('继续发送') }}
          </Button>
          <Button variant="ghost" size="icon" class="size-7 shrink-0" :aria-label="t('移除待发送消息')" @click="queued.splice(index, 1)">
            <X :size="14" />
          </Button>
        </div>
      </div>
      <PromptInput
        ref="promptInput"
        v-model="draft"
        :disabled="inputDisabled"
        :sending="sending"
        :stopping="stopping"
        :can-send="canSend"
        :workspace="workspace"
        :attachments="attachments"
        :reading-files="readingFiles"
        @add-files="addFiles"
        @remove-file="index => attachments.splice(index, 1)"
        :permission-mode="permissionMode"
        :plugin-status="pluginStatus"
        :selected-model="selected"
        v-model:thinking-effort="thinkingEffort"
        :model-options="options"
        :allowed-efforts="allowedEfforts"
        :refreshing-models="refreshing"
        @update:permission-mode="setPermissionMode"
        @update:selected-model="value => selected = value"
        @submit="submit()"
        @stop="stop"
        @open-workspace="directory = workspace; workspaceVisible = true"
        @open-settings="router.push({ name: 'settings' })"
        @refresh-models="refreshModels"
      />
    </footer>

    <SideDrawer v-if="workspaceVisible" :title="t('工作目录')" :busy="busy" @close="workspaceVisible = false">
      <FormField :label="t('工作目录')">
        <InputGroup>
          <InputGroupInput v-model="directory" :disabled="busy" @keydown.enter="changeDirectory" />
          <InputGroupButton v-if="isTauri()" :disabled="busy" :aria-label="t('工作目录')" @click="browse"><FolderOpen :size="15" /></InputGroupButton>
        </InputGroup>
      </FormField>
      <p class="mt-3 text-xs text-muted-foreground">{{ t('只更改对话的工作目录。切换后将打开新对话，原对话保留在原目录的历史记录中。') }}</p>
      <template #footer>
        <Button :disabled="busy || !directory.trim() || directory.trim() === workspace" @click="changeDirectory">{{ t('应用工作目录') }}</Button>
      </template>
    </SideDrawer>
    <SideDrawer v-if="historyVisible" :title="t('历史对话')" @close="historyVisible = false">
      <div class="mb-4 truncate text-xs text-muted-foreground" :title="workspace">{{ workspace }}</div>
      <p v-if="!threads.length" class="text-sm text-muted-foreground">{{ t('暂无历史对话') }}</p>
      <InputGroup v-if="threads.length" class="mb-3">
        <InputGroupInput v-model="query" type="search" :placeholder="t('搜索对话内容或文件名')" :aria-label="t('搜索对话内容或文件名')" />
      </InputGroup>
      <p v-if="results && !results.length" class="text-sm text-muted-foreground">{{ t('未找到匹配的对话') }}</p>
      <div v-for="item in results ?? threads" :key="item.id" class="history-row" :class="{ 'bg-muted': item.id === thread }">
        <button type="button" class="min-w-0 flex-1 cursor-pointer text-left" :disabled="pendingDeletes.has(item.id)" @click="open(item); historyVisible = false">
          <div class="truncate text-sm font-medium">{{ threadTitle(item.title) }}</div>
          <div class="mt-1 truncate text-xs text-muted-foreground">{{ new Date(item.updated).toLocaleString(dateLocale) }} · {{ item.model }}</div>
        </button>
        <template v-if="deleting === item.id">
          <Button size="sm" variant="ghost" @click="deleting = ''">{{ t('取消') }}</Button>
          <Button size="sm" variant="destructive" :disabled="pendingDeletes.has(item.id)" @click="remove(item.id)">{{ t('确认删除') }}</Button>
        </template>
        <Button v-else variant="ghost" size="icon" :aria-label="t('删除')" @click="deleting = item.id"><Trash2 :size="15" /></Button>
      </div>
    </SideDrawer>
  </section>
</template>

<style scoped>
.chat {
  height: 100%;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  min-height: 0;
  background: oklch(var(--qc-chat-canvas));
}
.chat-bar {
  padding: 12px var(--qc-gutter);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  flex-wrap: wrap;
}
.welcome {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 180px;
  gap: 12px;
  text-align: center;
  padding-inline: 24px;
}
.welcome h2 { font-size: 24px; line-height: 1.4; font-weight: 600; letter-spacing: -.03em; margin: 0; }
.welcome p { color: oklch(var(--muted-foreground)); max-width: 460px; margin: 0; }
.chat-footer {
  width: min(780px, 100% - var(--qc-gutter) * 2);
  margin: 0 auto;
  padding: 10px 0 20px;
}
.history-row { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 10px; margin-bottom: 4px; }
.history-row:hover { background: oklch(var(--accent)); }
:deep(.chat-markdown) { line-height: 1.75; font-size: 14.5px; }
:deep(.chat-markdown p), :deep(.chat-markdown pre:not([data-slot])), :deep(.chat-markdown blockquote) { margin: .55em 0; }
:deep(.chat-markdown :is(h3,h4,h5,h6)) { font-weight: 600; font-size: 1.08em; margin: .9em 0 .45em; }
:deep(.chat-markdown ul) { list-style: disc; padding-left: 1.5em; }
:deep(.chat-markdown ol) { list-style: decimal; padding-left: 1.5em; }
:deep(.chat-markdown blockquote) { border-left: 3px solid oklch(var(--border)); padding-left: 12px; color: oklch(var(--muted-foreground)); }
:deep(.chat-markdown code) { font-size: .88em; background: oklch(var(--qc-chat-tool)); border-radius: 5px; padding: 2px 5px; }
:deep(.chat-markdown pre:not([data-slot])) { background: oklch(var(--qc-chat-tool)); border: 1px solid oklch(var(--border)); border-radius: 10px; padding: 12px 14px; overflow: auto; }
:deep(.chat-markdown pre code) { padding: 0; background: transparent; border: 0; }
:deep(.chat-markdown table) { border-collapse: collapse; font-size: 13.5px; margin: 10px 0; }
:deep(.chat-markdown :is(th,td)) { border: 1px solid oklch(var(--border)); text-align: left; padding: 6px 12px; }
:deep(.chat-markdown th) { background: oklch(var(--qc-chat-tool)); }
</style>
