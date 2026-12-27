import { computed, ref, watch } from 'vue'
import type {
  ChatModel,
  ChatPluginStatus,
  ChatProviderSaveInput,
  ChatProviderTestResult,
  ChatProviderView,
  ChatThread,
  ChatTurn,
  ChatToolMode,
} from '@micromatrix/control-plane'
import { chatApi, desktopApi } from '../api/desktop'
import { toast } from 'vue-sonner'
import { t } from './useLocale'

// Keep an active stream alive when the user visits another workbench page.
const workspace = ref('')
const threads = ref<ChatThread[]>([])
const turns = ref<ChatTurn[]>([])
const thread = ref<string>(crypto.randomUUID())
const draft = ref('')
const models = ref<ChatModel[]>([])
const providers = ref<ChatProviderView[]>([])
const pluginStatus = ref<ChatPluginStatus | null>(null)
// Respect an existing chat-only or read-only choice independently of Runtime approvals.
const toolModeKey = 'faber-chat-tool-mode'
const toolMode = ref<ChatToolMode>('plugins')
try {
  const saved = window.localStorage.getItem(toolModeKey)
  if (saved === 'off' || saved === 'readonly') toolMode.value = saved
} catch { /* Storage may be disabled. */ }
watch(toolMode, value => {
  try { window.localStorage.setItem(toolModeKey, value) } catch { /* Keep in memory. */ }
})
const selected = ref('')
const loading = ref(false)
const refreshing = ref(false)
const sending = ref(false)
const stopping = ref(false)
const error = ref('')
const modelError = ref('')
const busy = computed(() => loading.value || sending.value)
const key = (m: Pick<ChatModel, 'provider' | 'model'>) => m.provider + '/' + m.model
const model = computed(() => models.value.find(m => key(m) === selected.value))
const options = computed(() => models.value.map(m => ({
  value: key(m),
  label: (m.providerName || m.provider) + ' · ' + m.model,
})))
const message = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试。'

async function refreshModels() {
  if (refreshing.value) return
  refreshing.value = true
  modelError.value = ''
  try {
    models.value = await chatApi.models()
    if (!model.value) selected.value = options.value[0]?.value ?? ''
    if (!models.value.length) modelError.value = '暂无可用模型，请前往设置配置模型服务商。'
  } catch (e) {
    modelError.value = message(e)
    models.value = []
  } finally { refreshing.value = false }
}

async function refreshProviders() {
  try { providers.value = await chatApi.listProviders() }
  catch { /* Provider errors surface when saving or testing. */ }
}

async function refreshPluginStatus() {
  try { pluginStatus.value = await chatApi.pluginStatus() }
  catch { /* Keep previous status on transient polling failure. */ }
}

async function saveProvider(input: ChatProviderSaveInput): Promise<ChatProviderView> {
  const saved = await chatApi.saveProvider(input)
  await Promise.all([refreshProviders(), refreshModels()])
  return saved
}

async function removeProvider(id: string) {
  await chatApi.removeProvider(id)
  await Promise.all([refreshProviders(), refreshModels()])
}

async function testProvider(input: ChatProviderSaveInput): Promise<ChatProviderTestResult> {
  return chatApi.testProvider(input)
}

async function setPermissionMode(mode: 'safe' | 'trusted' | 'dangerous') {
  if (busy.value) return
  try {
    await desktopApi.setPermissionMode(mode)
    await refreshPluginStatus()
    toast.success(t('权限模式已更新。'))
  } catch (e) {
    toast.error(t(message(e)))
  }
}

function newThread() {
  thread.value = crypto.randomUUID()
  draft.value = ''
  turns.value = []
  error.value = ''
}

async function list() {
  const data = await chatApi.list()
  if (workspace.value !== data.workspace) {
    newThread()
    workspace.value = data.workspace
  }
  threads.value = data.threads
}

async function load() {
  if (busy.value) return
  loading.value = true
  error.value = ''
  try {
    await Promise.all([list(), refreshModels(), refreshProviders(), refreshPluginStatus()])
    if (turns.value.length) turns.value = await chatApi.history(thread.value)
  } catch (e) { error.value = message(e) }
  finally { loading.value = false }
}

async function open(item: ChatThread) {
  if (busy.value) return
  loading.value = true
  try {
    const history = await chatApi.history(item.id)
    newThread()
    turns.value = history
    thread.value = item.id
    if (models.value.some(m => key(m) === key(item))) selected.value = key(item)
  } catch (e) { toast.error(t(message(e))) }
  finally { loading.value = false }
}

async function remove(id: string) {
  if (busy.value) return
  loading.value = true
  try {
    await chatApi.remove(id)
    threads.value = threads.value.filter(item => item.id !== id)
    if (thread.value === id) newThread()
  } catch (e) { toast.error(t(message(e))) }
  finally { loading.value = false }
}

async function stop() {
  if (!sending.value || stopping.value) return
  stopping.value = true
  try { await chatApi.stop(thread.value) }
  catch (e) { stopping.value = false; toast.error(t(message(e))) }
}

async function send(retry = false) {
  const previous = turns.value.at(-1)
  const prompt = retry ? previous?.prompt : draft.value.trim()
  if (!prompt || !model.value || busy.value || !workspace.value) return
  const input = {
    provider: model.value.provider,
    model: model.value.model,
    workspace: workspace.value,
    thread: thread.value,
    previous: previous?.id ?? null,
    retry,
    prompt,
    toolMode: toolMode.value,
  }
  sending.value = true
  stopping.value = false
  error.value = ''
  if (!retry) draft.value = ''
  const pending: ChatTurn = {
    provider: model.value.provider,
    ...(model.value.providerName ? { providerName: model.value.providerName } : {}),
    model: model.value.model,
    id: '',
    prompt,
    answer: '',
    status: 'stopped',
    tools: [],
  }
  if (retry) turns.value.pop()
  turns.value.push(pending)
  const turn = turns.value.at(-1)!
  try {
    await chatApi.stream(input, event => {
      if (event.type === 'start') {
        turn.id = event.id
        if (stopping.value) void chatApi.stop(thread.value).catch(() => { stopping.value = false })
      }
      if (event.type === 'text') turn.answer += event.value
      if (event.type === 'tool') turn.tools.push(event.value)
      if (event.type === 'finish') {
        turn.status = event.status
        if (event.error) turn.error = event.error
        if (retry && previous && (event.status === 'error' || event.status === 'stopped')) {
          turns.value.splice(-1, 1, previous)
          toast.info(t(event.error ?? '已停止'))
        }
      }
    })
  } catch (e) {
    error.value = message(e)
    if (!retry && !draft.value) draft.value = prompt
    try { turns.value = await chatApi.history(thread.value) }
    catch {
      turns.value.pop()
      if (retry && previous) turns.value.push(previous)
    }
  } finally {
    try { await Promise.all([list(), refreshPluginStatus()]) } catch (e) { error.value = message(e) }
    sending.value = false
    stopping.value = false
  }
}

export function useChat() {
  return {
    workspace,
    threads,
    thread,
    turns,
    draft,
    selected,
    options,
    model,
    providers,
    pluginStatus,
    toolMode,
    busy,
    sending,
    stopping,
    refreshing,
    error,
    modelError,
    load,
    newThread,
    open,
    remove,
    refreshModels,
    refreshProviders,
    refreshPluginStatus,
    saveProvider,
    removeProvider,
    testProvider,
    setPermissionMode,
    send,
    stop,
  }
}
