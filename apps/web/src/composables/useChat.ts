import { computed, ref, watch } from 'vue'
import type {
  ChatModel,
  ChatPluginStatus,
  ChatProviderSaveInput,
  ChatProviderTestResult,
  ChatProviderView,
  ChatThread,
  ChatToolMode,
  ChatTurn,
} from '@micromatrix/control-plane'
import { chatApi } from '../api/desktop'
import { toast } from 'vue-sonner'
import { t } from './useLocale'

const TOOL_MODE_STORAGE_KEY = 'faber-chat-tool-mode'

function readStoredToolMode(): ChatToolMode {
  try {
    const value = window.localStorage.getItem(TOOL_MODE_STORAGE_KEY)
    if (value === 'off' || value === 'readonly' || value === 'plugins') return value
  } catch { /* Use default when storage is unavailable. */ }
  return 'plugins'
}

// Keep an active stream alive when the user visits another workbench page.
const workspace = ref('')
const threads = ref<ChatThread[]>([])
const turns = ref<ChatTurn[]>([])
const thread = ref<string>(crypto.randomUUID())
const draft = ref('')
const models = ref<ChatModel[]>([])
const providers = ref<ChatProviderView[]>([])
const pluginStatus = ref<ChatPluginStatus | null>(null)
const pluginActionBusy = ref(false)
const selected = ref('')
const toolMode = ref<ChatToolMode>(readStoredToolMode())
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

watch(toolMode, value => {
  try { window.localStorage.setItem(TOOL_MODE_STORAGE_KEY, value) }
  catch { /* Keep in-memory preference. */ }
})

async function refreshModels() {
  if (refreshing.value) return
  refreshing.value = true
  modelError.value = ''
  try {
    models.value = await chatApi.models()
    if (!model.value) selected.value = options.value[0]?.value ?? ''
    if (!models.value.length) modelError.value = '暂无可用模型，请启动 Ollama 或在模型配置中添加端点。'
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

async function activatePlugins() {
  if (pluginActionBusy.value || busy.value) return
  pluginActionBusy.value = true
  try {
    pluginStatus.value = await chatApi.activatePlugins()
    toast.success(t('本地插件已启用'))
  } catch (e) {
    toast.error(t(message(e)))
  } finally {
    pluginActionBusy.value = false
  }
}

async function deactivatePlugins() {
  if (pluginActionBusy.value || busy.value) return
  pluginActionBusy.value = true
  try {
    pluginStatus.value = await chatApi.deactivatePlugins()
    toast.success(t('本地插件已停用'))
  } catch (e) {
    toast.error(t(message(e)))
  } finally {
    pluginActionBusy.value = false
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
    readWorkspace: toolMode.value === 'readonly',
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
    pluginActionBusy,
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
    activatePlugins,
    deactivatePlugins,
    send,
    stop,
  }
}
