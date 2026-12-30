import { computed, ref, toRaw, watch } from 'vue'
import type {
  ChatAttachment,
  ChatEvent,
  ChatModel,
  ChatPluginStatus,
  ChatProviderSaveInput,
  ChatProviderTestResult,
  ChatProviderView,
  ChatThread,
  ChatTurn,
  ChatThinkingEffort,
} from '@micromatrix/control-plane'
import { chatAttachments } from '@micromatrix/control-plane/attachments'
import { readChatFile, readOriginal } from '../lib/chat-files'
import { chatApi } from '../api/desktop'
import { toast } from 'vue-sonner'
import { t } from './useLocale'

// Keep an active stream alive when the user visits another workbench page.
const workspace = ref('')
const threads = ref<ChatThread[]>([])
const turns = ref<ChatTurn[]>([])
const thread = ref<string>(crypto.randomUUID())
const draft = ref('')
type FollowUp = { prompt: string; files: ChatAttachment[] }
const queued = ref<FollowUp[]>([])
const attachments = ref<ChatAttachment[]>([])
// Documents and videos need separate originals. Images already contain the full file.
const originals = new WeakMap<ChatAttachment, string>()
const readingFiles = ref(false)
const models = ref<ChatModel[]>([])
const providers = ref<ChatProviderView[]>([])
const pluginStatus = ref<ChatPluginStatus | null>(null)
const selected = ref('')
const thinkingEffort = ref<ChatThinkingEffort>('default')
// An effort supported by one endpoint may be rejected by another.
watch(selected, () => { thinkingEffort.value = 'default' }, { flush: 'sync' })
const loading = ref(false)
const refreshing = ref(false)
const browserChoice = ref<Extract<ChatEvent, { type: 'browser_profiles' }> | null>(null)
const choosingProfile = ref(false)
async function chooseBrowserProfile(index: number) {
  const request = browserChoice.value
  if (!request || choosingProfile.value) return
  choosingProfile.value = true
  try {
    const accepted = await chatApi.chooseBrowserProfile(thread.value, request.id, index)
    if (browserChoice.value?.id === request.id) {
      browserChoice.value = null
      if (!accepted) toast.error(t('浏览器配置选择已过期。'))
    }
  } catch { toast.error(t('操作失败，请重试。')) }
  finally { choosingProfile.value = false }
}
const sending = ref(false)
const stopping = ref(false)
const error = ref('')
const modelError = ref('')
const busy = computed(() => loading.value || sending.value || readingFiles.value)
const inputDisabled = computed(() => loading.value || readingFiles.value || stopping.value)
const key = (m: Pick<ChatModel, 'provider' | 'model'>) => m.provider + '/' + m.model
const model = computed(() => models.value.find(m => key(m) === selected.value))
const options = computed(() => models.value.map(m => ({ ...m, value: key(m) })))
// An empty list is pending. null keeps manual choices for endpoints without metadata.
const allowedEfforts = ref<ChatThinkingEffort[] | null>(null)
// Probe only the selected model. Refreshes and switches invalidate late replies.
watch(model, async (current, _, onCleanup) => {
  allowedEfforts.value = current ? [] : null
  if (!current) return
  let stale = false
  onCleanup(() => { stale = true })
  const levels = await chatApi.thinkingEfforts(current.provider, current.model).catch(() => null)
  if (stale) return
  allowedEfforts.value = levels?.length ? levels : null
  if (levels?.length && !levels.includes(thinkingEffort.value)) thinkingEffort.value = 'default'
}, { flush: 'sync' })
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

let statusVersion = 0
async function refreshPluginStatus() {
  const version = ++statusVersion
  try {
    const status = await chatApi.pluginStatus()
    if (version === statusVersion) pluginStatus.value = status
  }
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
  loading.value = true
  try {
    await chatApi.setPermissionMode(mode)
    ++statusVersion
    if (pluginStatus.value) pluginStatus.value = { ...pluginStatus.value, permissionMode: mode }
    else await refreshPluginStatus()
    toast.success(t('权限模式已更新。'))
  } catch (e) {
    toast.error(t(message(e)))
  } finally { loading.value = false }
}

async function addFiles(files: File[]) {
  if (inputDisabled.value || !files.length) return
  const current = thread.value
  readingFiles.value = true
  try {
    for (const file of files) {
      try {
        const item = await readChatFile(file)
        if (thread.value !== current) return
        // Do not rescan every previously attached image when adding a batch.
        chatAttachments([...attachments.value.filter(file => !('data' in file)), item])
        if (!('data' in item)) originals.set(item, await readOriginal(file))
        if (thread.value !== current) return
        attachments.value.push(item)
      } catch (error) {
        toast.error(file.name + ' · ' + t(message(error)))
      }
    }
  } finally { readingFiles.value = false }
}

async function changeWorkspace(path: string) {
  if (busy.value) return false
  loading.value = true
  try {
    await chatApi.setWorkspace(path)
    await Promise.all([list(), refreshPluginStatus()])
    return true
  } catch (error) {
    toast.error(t(message(error)))
    return false
  } finally { loading.value = false }
}

function newThread() {
  queued.value = []
  thinkingEffort.value = 'default'
  attachments.value = []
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
    if (models.value.some(m => key(m) === key(item))) {
      selected.value = key(item)
      const saved = history.at(-1)?.thinkingEffort ?? 'default'
      thinkingEffort.value = !allowedEfforts.value?.length || allowedEfforts.value.includes(saved) ? saved : 'default'
    }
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
  const files = retry ? previous?.attachments ?? [] : attachments.value
  const prompt = retry ? previous?.prompt : draft.value.trim() || (files.length ? t('请阅读并概括附件内容。') : '')
  if (!prompt || !model.value || inputDisabled.value || !workspace.value || (retry && sending.value)) return
  if (!retry) {
    draft.value = ''
    attachments.value = []
    if (sending.value || queued.value.length) {
      queued.value.push({ prompt, files })
      return
    }
  }
  await generate({ prompt, files }, retry)
}

// Resolve the previous turn only after its stream has finished and been saved.
function sendNext() {
  if (sending.value || loading.value || !model.value || !workspace.value) return
  const next = queued.value.shift()
  if (next) return generate(next, false)
}

async function generate({ prompt, files }: FollowUp, retry: boolean) {
  if (!model.value) return
  const previous = turns.value.at(-1)
  const input = {
    provider: model.value.provider,
    model: model.value.model,
    thinkingEffort: thinkingEffort.value,
    workspace: workspace.value,
    thread: thread.value,
    previous: previous?.id ?? null,
    retry,
    prompt,
    ...(!retry && files.length ? { attachments: files, originals: files.map(file => 'data' in file ? null : originals.get(toRaw(file))!) } : {}),
  }
  sending.value = true
  stopping.value = false
  error.value = ''
  const pending: ChatTurn = {
    provider: model.value.provider,
    ...(model.value.providerName ? { providerName: model.value.providerName } : {}),
    model: model.value.model,
    thinkingEffort: thinkingEffort.value,
    id: '',
    prompt,
    ...(files.length ? { attachments: files } : {}),
    answer: '',
    status: 'stopped',
    tools: [],
  }
  if (retry) turns.value.pop()
  turns.value.push(pending)
  const turn = turns.value.at(-1)!
  // Coalesce token bursts without reordering activity offsets or final status.
  let buffer = ''
  let frame: number | undefined
  function flush() {
    if (frame !== undefined) window.cancelAnimationFrame(frame)
    frame = undefined
    if (buffer) turn.answer += buffer
    buffer = ''
  }
  try {
    await chatApi.stream(input, event => {
      if (event.type === 'text') {
        buffer += event.value
        frame ??= window.requestAnimationFrame(flush)
        return
      }
      flush()
      if (event.type === 'browser_profiles') browserChoice.value = event
      if (event.type === 'start') {
        turn.id = event.id
        event.paths?.forEach((path, i) => {
          const file = turn.attachments?.[i]
          if (file && path) file.path = path
        })
        if (stopping.value) void chatApi.stop(thread.value).catch(() => { stopping.value = false })
      }
      if (event.type === 'tool') turn.tools.push(event.value)
      if ((event.type === 'tool' || event.type === 'activity') && event.activity) {
        turn.activities ??= []
        turn.activities[event.activity.id] = event.activity
      }
      if (event.type === 'finish') {
        for (const file of files) originals.delete(toRaw(file))
        turn.status = event.status
        if (event.error) turn.error = event.error
        if (event.errorDetail) turn.errorDetail = event.errorDetail
        if (retry && previous && (event.status === 'error' || event.status === 'stopped')) {
          turns.value.splice(-1, 1, previous)
          if (event.status === 'error') error.value = [t(event.error ?? '模型生成失败'), event.errorDetail].filter(Boolean).join('\n')
          else toast.info(t('已停止'))
        }
      }
    })
  } catch (e) {
    flush()
    error.value = message(e)
    if (!retry && !queued.value.length && !draft.value && !attachments.value.length && !readingFiles.value) {
      draft.value = prompt
      attachments.value = files
    } else if (!retry) queued.value.unshift({ prompt, files })
    try { turns.value = await chatApi.history(thread.value) }
    catch {
      turns.value.pop()
      if (retry && previous) turns.value.push(previous)
    }
  } finally {
    browserChoice.value = null
    try { await Promise.all([list(), refreshPluginStatus()]) } catch (e) { error.value = message(e) }
    const advance = !stopping.value && !error.value && thread.value === input.thread
      && (turn.status === 'complete' || turn.status === 'length')
    sending.value = false
    stopping.value = false
    if (advance) void sendNext()
  }
}

export function useChat() {
  return {
    workspace,
    threads,
    thread,
    turns,
    draft,
    queued,
    sendNext,
    inputDisabled,
    attachments,
    addFiles,
    readingFiles,
    changeWorkspace,
    selected,
    thinkingEffort,
    allowedEfforts,
    options,
    model,
    providers,
    pluginStatus,
    busy,
    browserChoice,
    choosingProfile,
    chooseBrowserProfile,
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
