<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowUp, Clock3, Code2, Copy, FolderOpen, GraduationCap, Lightbulb,
  LoaderCircle, Paperclip, PenLine, Play, Plug, RotateCcw, X,
} from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Item, ItemActions, ItemContent, ItemTitle } from '@/components/ui/item'
import { Button } from '@/components/ui/button'
import SideDrawer from '@/components/ui/drawer/SideDrawer.vue'
import FaberMark from '@/components/FaberMark.vue'
import type { ChatSource, ChatTurn } from '@micromatrix/control-plane'
import { t } from '@/composables/useLocale'
import { useChat } from '@/composables/useChat'
import { isTauri } from '@tauri-apps/api/core'
import { desktopApi, onDesktopEvent } from '@/api/desktop'
import { FormField } from '@/components/ui/form'
import { InputGroup, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import VirtualTurns from '../ai-elements/VirtualTurns.vue'
import Conversation from '../ai-elements/Conversation.vue'
import Message from '../ai-elements/Message.vue'
import { MENTION_PATTERN } from '../ai-elements/wysiwyg'
import FileChanges from '../ai-elements/FileChanges.vue'
import Sources from '../ai-elements/Sources.vue'
import Plan from '../ai-elements/Plan.vue'
import ToolCallGroup from '../ai-elements/ToolCallGroup.vue'
import type { ThinkingPhase } from '../ai-elements/thinkingPhase'
import BuiltinSetupConfirmation from './BuiltinSetupConfirmation.vue'
import PromptInput from '../ai-elements/PromptInput.vue'

const router = useRouter()
const {
  workspace, thread, turns, contextUsage, draft, selected, thinkingEffort, allowedEfforts, options, model,
  builtinSetup, cancelBuiltinSetup, resumeBuiltinSetup,
  browserChoice, choosingProfile, chooseBrowserProfile,
  pluginStatus, busy, sending, stopping, startedAt, refreshing, error, modelError,
  load, refreshModels, refreshPluginStatus,
  queued, sendAfterStop, sendNext, sendQueuedNow, removeQueued, deleting, inputDisabled, attachments, readingFiles, addFiles, changeWorkspace, setPermissionMode, send, continueOutput, retryTurn, editTurn, stop,
} = useChat()

const mentionLabels = computed(() => new Map(
  pluginStatus.value?.plugins.map(item => ['@' + item.mention, '@' + (item.name || item.mention)]),
))
function threadTitle(title: string) {
  return title.replace(MENTION_PATTERN, (_, prefix, mention) => prefix + (mentionLabels.value.get(mention) ?? mention))
}

function hasActiveProcessOnly(turn: ChatTurn) {
  const activities = turn.activities
  if (!activities?.length) return false
  if (activities.some(item => item.status === 'running')) return true
  const lastToolOffset = activities.reduce(
    (max, item) => item.kind === 'tool' ? Math.max(max, Math.min(item.offset, turn.answer.length)) : max,
    0,
  )
  return !turn.answer.slice(lastToolOffset).trim()
}

function streamingPhase(turn: ChatTurn): ThinkingPhase {
  if (stopping.value) return 'stopping'
  if (turn.answer.trim()) return 'responding'
  return 'thinking'
}

const workspaceVisible = ref(false)
const directory = ref('')
const promptInput = ref<InstanceType<typeof PromptInput> | null>(null)

const canSend = computed(() => Boolean(!inputDisabled.value && (draft.value.trim() || attachments.value.length) && model.value && workspace.value))
const permissionMode = computed(() => pluginStatus.value?.permissionMode ?? 'safe')

const starterChips = [
  { label: '代码审查', icon: PenLine, prompt: '帮我审查 @workspace 最近的改动并指出潜在问题。' },
  { label: '读懂项目', icon: GraduationCap, prompt: '总结当前工作目录 @workspace 的核心模块与依赖关系。' },
  { label: '编程', icon: Code2, prompt: '检查当前工作区代码结构并协助实现下一个功能。' },
  { label: 'MCP 工具', icon: Plug, prompt: '列出当前已连接的 MCP 插件与可用工具。' },
  { label: '电脑控制', icon: Lightbulb, prompt: '使用 @Computer 查看当前浏览器标签页的页面状态。' },
] as const

function applyStarter(promptText: string) {
  draft.value = t(promptText)
  if (model.value && workspace.value && !inputDisabled.value) {
    submit()
  } else {
    promptInput.value?.focus()
  }
}

let unsubscribe: () => void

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

function copySource(source: ChatSource) {
  if (source.kind === 'web') return
  if (source.kind !== 'file' || !source.target) return copy(source.label)
  const separator = workspace.value.includes('\\') ? '\\' : '/'
  return copy(workspace.value.replace(/[\\/]$/, '') + separator + source.target.replaceAll('/', separator))
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success(t('已复制')) }
  catch { toast.error(t('复制失败，请手动复制。')) }
}

onMounted(async () => {
  unsubscribe = onDesktopEvent('plugins', () => void refreshPluginStatus())
  await load()
  promptInput.value?.focus()
})

onBeforeUnmount(() => unsubscribe?.())
</script>

<template>
  <section class="flex h-full min-h-0 flex-col bg-[oklch(var(--qc-chat-canvas))]">
    <!-- Welcome Screen (Claude.ai centered layout) -->
    <div v-if="!turns.length" class="flex min-h-full flex-col items-center justify-center px-4 py-12">
      <div class="mb-7 flex flex-wrap items-center justify-center gap-3.5 text-center">
        <span class="inline-flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-border bg-secondary text-foreground">
          <FaberMark :width="24" :height="17" />
        </span>
        <h2 class="m-0 font-serif text-[28px] font-normal leading-tight tracking-tight text-foreground sm:text-[34px]">
          {{ t('来杯咖啡，与 Faber 共度片刻？') }}
        </h2>
      </div>

      <div class="w-full max-w-[680px]">
        <div v-if="error || modelError" class="mb-3 flex items-center gap-2 rounded-xl bg-danger-bg px-3.5 py-2.5 text-xs text-danger" role="alert">
          <span class="max-h-[30vh] min-w-0 flex-1 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{{ t(error || modelError) }}</span>
          <Button v-if="modelError && !options.length" variant="secondary" size="sm" :disabled="busy" @click="router?.push({ name: 'settings' })">
            {{ t('去设置模型') }}
          </Button>
          <Button variant="secondary" size="sm" :disabled="busy" @click="load">{{ t('重试') }}</Button>
        </div>

        <Item v-if="browserChoice" variant="outline" size="sm" class="mb-3 rounded-xl bg-card">
          <ItemContent>
            <ItemTitle><span role="status">{{ t('请选择本次打开网页使用的浏览器配置') }}</span></ItemTitle>
          </ItemContent>
          <ItemActions class="max-h-[26vh] w-full flex-wrap overflow-y-auto">
            <Button v-for="(count, index) in browserChoice.tabCounts" :key="index" variant="secondary" size="sm"
              :disabled="choosingProfile || stopping" @click="chooseBrowserProfile(index)">
              {{ t('配置 {index} · {count} 个可见标签页', { index: index + 1, count }) }}
            </Button>
            <Button variant="ghost" size="sm" :disabled="choosingProfile || stopping" @click="stop">{{ t('取消') }}</Button>
          </ItemActions>
        </Item>

        <div v-if="queued.length" class="mb-3 max-h-32 overflow-y-auto rounded-xl bg-secondary px-3 py-1.5 text-xs" aria-live="polite">
          <div v-for="(item, index) in queued" :key="index" class="flex items-center gap-2 py-0.5">
            <Clock3 :size="14" class="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="shrink-0 text-muted-foreground">{{ t('待发送') }}</span>
            <span class="min-w-0 flex-1 truncate" :title="threadTitle(item.prompt)">{{ threadTitle(item.prompt) }}</span>
            <span v-if="item.files.length" class="flex items-center gap-1 text-muted-foreground" :title="item.files.map(file => file.name).join(', ')">
              <Paperclip :size="13" />{{ item.files.length }}
            </span>
            <Button
              v-if="sending"
              size="sm"
              variant="outline"
              class="h-6 shrink-0 rounded-md px-2 text-[11px]"
              :disabled="deleting.has(thread) || !model || (stopping && sendAfterStop && index === 0)"
              :title="t('中断当前生成并立即发送此消息')"
              @click="sendQueuedNow(index)"
            >
              <LoaderCircle v-if="stopping && sendAfterStop && index === 0" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <ArrowUp v-else :size="12" aria-hidden="true" />
              {{ stopping && sendAfterStop && index === 0 ? t('即将发送') : t('立即发送') }}
            </Button>
            <Button v-else-if="index === 0" size="sm" variant="ghost" :disabled="busy || !model" @click="sendNext">
              <Play :size="14" />{{ t('继续发送') }}
            </Button>
            <Button
              v-else
              size="sm"
              variant="outline"
              class="h-6 shrink-0 rounded-md px-2 text-[11px]"
              :disabled="deleting.has(thread) || !model"
              @click="sendQueuedNow(index)"
            >
              <ArrowUp :size="12" aria-hidden="true" />{{ t('立即发送') }}
            </Button>
            <Button variant="ghost" size="icon" class="size-6 shrink-0" :aria-label="t('移除待发送消息')" @click="removeQueued(index)">
              <X :size="14" />
            </Button>
          </div>
        </div>

        <BuiltinSetupConfirmation v-if="builtinSetup" :key="thread" :step="builtinSetup.step"
          :prompt="builtinSetup.prompt" :request="builtinSetup.request" :recovery="!builtinSetup.input" @cancel="cancelBuiltinSetup" @check="resumeBuiltinSetup"
          @changed="refreshPluginStatus" />
        <PromptInput v-else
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
          :context-usage="contextUsage"
          :plugin-status="pluginStatus"
          :selected-model="selected"
          v-model:thinking-effort="thinkingEffort"
          :model-options="options"
          :allowed-efforts="allowedEfforts"
          :refreshing-models="refreshing"
          @update:permission-mode="setPermissionMode"
          @update:selected-model="value => selected = value"
          @refresh-models="refreshModels(true)"
          @submit="submit()"
          @stop="stop"
          @open-workspace="directory = workspace; workspaceVisible = true"
          @open-settings="router?.push({ name: 'settings' })"
        />
      </div>

      <!-- 5 Claude.ai Starter Pill Chips -->
      <div v-if="!builtinSetup" class="mt-5 flex max-w-[680px] flex-wrap items-center justify-center gap-2">
        <button
          v-for="chip in starterChips"
          :key="chip.label"
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-transparent bg-secondary px-[13px] py-[6.5px] text-[13px] text-muted-foreground transition-colors duration-130 hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-45"
          @click="applyStarter(chip.prompt)"
        >
          <component :is="chip.icon" :size="14" aria-hidden="true" />
          <span>{{ t(chip.label) }}</span>
        </button>
      </div>
    </div>

    <!-- Active Thread Reading Layout -->
    <template v-else>
      <Conversation :key="thread" :busy="sending">
        <VirtualTurns v-slot="{ turn, index }" :turns="turns">
          <Message
            role="user"
            :content="turn.prompt"
            :mention-labels="mentionLabels"
            :attachments="turn.attachments ?? []"
            :created-at="turn.createdAt"
            :can-act="Boolean(turn.id && !busy && model && queued.length === 0)"
            :has-later-turns="index < turns.length - 1"
            @copy-path="path => copy(workspace + '/' + path)"
            @copy-content="copy(turn.prompt)"
            @retry="retryTurn(index)"
            @edit="nextPrompt => editTurn(index, nextPrompt)"
          />
          <Message
            role="assistant"
            :content="turn.activities?.length ? '' : turn.answer"
            :model="turn.model"
            :streaming="sending && index === turns.length - 1"
            :stopping="stopping"
            :streaming-phase="streamingPhase(turn)"
            :hide-streaming-indicator="sending && index === turns.length - 1 && hasActiveProcessOnly(turn)"
            :status="turn.status"
            v-bind="{ ...(turn.error && { error: turn.error }), ...(turn.errorDetail && { errorDetail: turn.errorDetail }) }"
          >
            <template #plan>
              <Plan v-if="turn.plan?.steps.length" :key="turn.id" :plan="turn.plan"
                :streaming="sending && index === turns.length - 1" :stopping="stopping" />
            </template>
            <ToolCallGroup
              v-if="turn.activities?.length"
              :activities="turn.activities"
              :answer="turn.answer"
              :streaming="sending && index === turns.length - 1"
              :stopping="stopping"
              :status="turn.status"
              :started-at="sending && index === turns.length - 1 ? startedAt : null"
              v-bind="turn.durationMs !== undefined ? { durationMs: turn.durationMs } : {}"
            />
            <template v-if="!turn.activities?.length && turn.tools.length" #tools>
              <details class="mb-3 rounded-xl border border-border bg-secondary px-3.5 py-2 text-xs text-muted-foreground">
                <summary class="cursor-pointer font-medium">{{ t('{count} 步操作', { count: turn.tools.length }) }}</summary>
                <div v-for="(step, i) in turn.tools" :key="i" class="mt-1 font-mono">{{ step }}</div>
              </details>
            </template>
            <template #sources>
              <FileChanges :turn="turn" @copy="copySource" />
              <Sources v-if="turn.sources?.length" :sources="turn.sources" @copy="copySource" />
            </template>
            <template #actions>
              <Button v-if="turn.answer" size="sm" variant="subtle" class="h-7 px-2 text-xs" :title="t('复制')" :aria-label="t('复制')" @click="copy(turn.answer)">
                <Copy :size="12" aria-hidden="true" /><span>{{ t('复制') }}</span>
              </Button>
              <Button v-if="!sending && index === turns.length - 1 && turn.status === 'length'"
                size="sm" variant="secondary" class="h-7 rounded-full px-2.5 text-xs"
                :disabled="busy || inputDisabled || !model || queued.length > 0" @click="continueOutput(turn.id)">
                <Play :size="12" aria-hidden="true" />{{ t('继续输出') }}
              </Button>
              <Button
                v-if="index === turns.length - 1"
                size="sm"
                variant="subtle"
                class="h-7 px-2 text-xs"
                :disabled="busy || !model || queued.length > 0"
                :title="t('重新生成')"
                :aria-label="t('重新生成')"
                @click="submit(true)"
              >
                <RotateCcw :size="12" aria-hidden="true" /><span>{{ t('重试') }}</span>
              </Button>
            </template>
          </Message>
        </VirtualTurns>
      </Conversation>

      <footer class="mx-auto w-[min(680px,calc(100%-32px))] flex-none pb-5 pt-2">
        <div v-if="error || modelError" class="mb-2 flex items-center gap-2 rounded-xl bg-danger-bg px-3.5 py-2 text-xs text-danger" role="alert">
          <span class="max-h-[30vh] min-w-0 flex-1 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{{ t(error || modelError) }}</span>
          <Button v-if="modelError && !options.length" variant="secondary" size="sm" :disabled="busy" @click="router?.push({ name: 'settings' })">
            {{ t('去设置模型') }}
          </Button>
          <Button variant="secondary" size="sm" :disabled="busy" @click="load">{{ t('重试') }}</Button>
        </div>

        <Item v-if="browserChoice" variant="outline" size="sm" class="mb-2 rounded-xl bg-card">
          <ItemContent>
            <ItemTitle><span role="status">{{ t('请选择本次打开网页使用的浏览器配置') }}</span></ItemTitle>
          </ItemContent>
          <ItemActions class="max-h-[26vh] w-full flex-wrap overflow-y-auto">
            <Button v-for="(count, index) in browserChoice.tabCounts" :key="index" variant="secondary" size="sm"
              :disabled="choosingProfile || stopping" @click="chooseBrowserProfile(index)">
              {{ t('配置 {index} · {count} 个可见标签页', { index: index + 1, count }) }}
            </Button>
            <Button variant="ghost" size="sm" :disabled="choosingProfile || stopping" @click="stop">{{ t('取消') }}</Button>
          </ItemActions>
        </Item>

        <div v-if="queued.length" class="mb-2 max-h-32 overflow-y-auto rounded-xl bg-secondary px-3 py-1.5 text-xs" aria-live="polite">
          <div v-for="(item, index) in queued" :key="index" class="flex items-center gap-2 py-0.5">
            <Clock3 :size="14" class="shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="shrink-0 text-muted-foreground">{{ t('待发送') }}</span>
            <span class="min-w-0 flex-1 truncate" :title="threadTitle(item.prompt)">{{ threadTitle(item.prompt) }}</span>
            <span v-if="item.files.length" class="flex items-center gap-1 text-muted-foreground" :title="item.files.map(file => file.name).join(', ')">
              <Paperclip :size="13" />{{ item.files.length }}
            </span>
            <Button
              v-if="sending"
              size="sm"
              variant="outline"
              class="h-6 shrink-0 rounded-md px-2 text-[11px]"
              :disabled="deleting.has(thread) || !model || (stopping && sendAfterStop && index === 0)"
              :title="t('中断当前生成并立即发送此消息')"
              @click="sendQueuedNow(index)"
            >
              <LoaderCircle v-if="stopping && sendAfterStop && index === 0" :size="12" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <ArrowUp v-else :size="12" aria-hidden="true" />
              {{ stopping && sendAfterStop && index === 0 ? t('即将发送') : t('立即发送') }}
            </Button>
            <Button v-else-if="index === 0" size="sm" variant="ghost" :disabled="busy || !model" @click="sendNext">
              <Play :size="14" />{{ t('继续发送') }}
            </Button>
            <Button
              v-else
              size="sm"
              variant="outline"
              class="h-6 shrink-0 rounded-md px-2 text-[11px]"
              :disabled="deleting.has(thread) || !model"
              @click="sendQueuedNow(index)"
            >
              <ArrowUp :size="12" aria-hidden="true" />{{ t('立即发送') }}
            </Button>
            <Button variant="ghost" size="icon" class="size-6 shrink-0" :aria-label="t('移除待发送消息')" @click="removeQueued(index)">
              <X :size="14" />
            </Button>
          </div>
        </div>

        <BuiltinSetupConfirmation v-if="builtinSetup" :key="thread" :step="builtinSetup.step"
          :prompt="builtinSetup.prompt" :request="builtinSetup.request" :recovery="!builtinSetup.input" @cancel="cancelBuiltinSetup" @check="resumeBuiltinSetup"
          @changed="refreshPluginStatus" />
        <PromptInput v-else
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
          :context-usage="contextUsage"
          :plugin-status="pluginStatus"
          :selected-model="selected"
          v-model:thinking-effort="thinkingEffort"
          :model-options="options"
          :allowed-efforts="allowedEfforts"
          :refreshing-models="refreshing"
          @update:permission-mode="setPermissionMode"
          @update:selected-model="value => selected = value"
          @refresh-models="refreshModels(true)"
          @submit="submit()"
          @stop="stop"
          @open-workspace="directory = workspace; workspaceVisible = true"
          @open-settings="router?.push({ name: 'settings' })"
        />
      </footer>
    </template>

    <SideDrawer v-if="workspaceVisible" :title="t('工作目录')" :busy="busy" @close="workspaceVisible = false">
      <FormField :label="t('工作目录')">
        <InputGroup>
          <InputGroupInput v-model="directory" class="font-mono text-xs" :disabled="busy" @keydown.enter="changeDirectory" />
          <InputGroupButton v-if="isTauri()" :disabled="busy" :aria-label="t('工作目录')" @click="browse"><FolderOpen :size="15" /></InputGroupButton>
        </InputGroup>
      </FormField>
      <p class="mt-3 text-xs text-muted-foreground">{{ t('只更改对话的工作目录。切换后将打开新对话，原对话保留在原目录的历史记录中。') }}</p>
      <template #footer>
        <Button variant="subtle" size="sm" :disabled="busy" @click="workspaceVisible = false">{{ t('取消') }}</Button>
        <Button size="sm" :disabled="busy || !directory.trim() || directory.trim() === workspace" @click="changeDirectory">{{ t('应用') }}</Button>
      </template>
    </SideDrawer>
  </section>
</template>
