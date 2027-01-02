import { computed, reactive, ref, shallowReactive, shallowRef, toRaw, watch } from 'vue'
import type {
  ChatAttachment,
  ChatBuiltinRequest,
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
import { computerTask, inspectBuiltin, type SetupTask, type SetupStep } from '../lib/builtin-setup'
import { chatApi } from '../api/desktop'
import { toast } from 'vue-sonner'
import { t } from './useLocale'

// Keep an active stream alive when the user visits another workbench page.
const workspace = ref('')
type FollowUp = { prompt: string; files: ChatAttachment[] }
type Replacement = { index: number; turnId: string; edit: boolean }
type PendingBuiltin = {
  task: SetupTask
  request?: ChatBuiltinRequest
  step: SetupStep
  prompt: string
  input?: FollowUp
  replace?: Replacement
}
function session(selected = '', id: string = crypto.randomUUID()) {
  return reactive({
    id, selected, thinkingEffort: 'default' as ChatThinkingEffort,
    turns: [] as ChatTurn[], draft: '', attachments: [] as ChatAttachment[], queued: [] as FollowUp[],
    sending: false, stopping: false, sendAfterStop: false, startedAt: null as number | null, readingFiles: false, error: '', choosingProfile: false,
    setup: null as PendingBuiltin | null,
    browserChoice: null as Extract<ChatEvent, { type: 'browser_profiles' }> | null,
  })
}
type Session = ReturnType<typeof session>
const current = shallowRef(session())
// Keep a running conversation reachable when the sidebar selects a different one.
const active = shallowReactive(new Map<string, Session>())
const drafts = new Map<string, Session>()
function keepDraft(state: Session) {
  if (state.turns.length && !state.sending && (state.setup || state.draft || state.attachments.length || state.queued.length || state.readingFiles)) {
    drafts.set(state.id, state)
  }
}
function selectSession(next: Session) {
  keepDraft(current.value)
  drafts.delete(next.id)
  if (models.value.length > 0 && !models.value.some(m => key(m) === next.selected)) {
    next.selected = options.value[0]?.value ?? ''
  }
  current.value = next
}
const deleting = reactive(new Set<string>())
const savedThreads = ref<ChatThread[]>([])
const threads = computed(() => {
  const items = [...savedThreads.value]
  for (const state of active.values()) {
    const first = state.turns[0]
    if (first?.id && !items.some(item => item.id === state.id)) {
      items.unshift({ id: state.id, title: first.prompt.slice(0, 80), updated: Date.now(), model: first.model, provider: first.provider })
    }
  }
  return items
})
const thread = computed(() => current.value.id)
const turns = computed(() => current.value.turns)
const contextUsage = computed(() => turns.value.findLast(turn => turn.contextUsage)?.contextUsage ?? null)
const draft = computed({ get: () => current.value.draft, set: value => { current.value.draft = value } })
const queued = computed(() => current.value.queued)
const sendAfterStop = computed(() => current.value.sendAfterStop)
const attachments = computed(() => current.value.attachments)
const originals = new WeakMap<ChatAttachment, string>()
const readingFiles = computed(() => current.value.readingFiles)
const models = ref<ChatModel[]>([])
const providers = ref<ChatProviderView[]>([])
const pluginStatus = ref<ChatPluginStatus | null>(null)
const selected = computed({
  get: () => current.value.selected,
  set(value: string) {
    if (current.value.selected !== value) current.value.thinkingEffort = 'default'
    current.value.selected = value
  },
})
const thinkingEffort = computed({
  get: () => current.value.thinkingEffort,
  set: (value: ChatThinkingEffort) => { current.value.thinkingEffort = value },
})
const loading = ref(false)
const refreshing = ref(false)
const browserChoice = computed(() => current.value.browserChoice)
const choosingProfile = computed(() => current.value.choosingProfile)
async function chooseBrowserProfile(index: number) {
  const state = current.value
  const request = state.browserChoice
  if (!request || state.choosingProfile) return
  state.choosingProfile = true
  try {
    const accepted = await chatApi.chooseBrowserProfile(state.id, request.id, index)
    if (state.browserChoice?.id === request.id) {
      state.browserChoice = null
      if (!accepted) toast.error(t('浏览器配置选择已过期。'))
    }
  } catch { toast.error(t('操作失败，请重试。')) }
  finally { state.choosingProfile = false }
}
const sending = computed(() => current.value.sending)
const stopping = computed(() => current.value.stopping)
const startedAt = computed(() => current.value.startedAt)
const error = computed(() => current.value.error)
const modelError = ref('')
const builtinSetup = computed(() => current.value.setup)
const busy = computed(() => !!builtinSetup.value || loading.value || sending.value || readingFiles.value)
const inputDisabled = computed(() => !!builtinSetup.value || loading.value || readingFiles.value || stopping.value || deleting.has(thread.value))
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
  allowedEfforts.value = levels
  if (levels && !levels.includes(thinkingEffort.value)) thinkingEffort.value = 'default'
}, { flush: 'sync' })
const message = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试。'

let modelsRequest = 0
async function refreshModels(silent = false) {
  const request = ++modelsRequest
  const showSpinner = !silent || !models.value.length
  if (showSpinner) refreshing.value = true
  if (!silent) modelError.value = ''
  try {
    const next = await chatApi.models()
    if (request !== modelsRequest) return
    models.value = next
    const fallback = options.value[0]?.value ?? ''
    if (!model.value) selected.value = fallback
    for (const state of drafts.values()) {
      if (!state.sending && !next.some(m => key(m) === state.selected)) {
        state.selected = fallback
      }
    }
    modelError.value = next.length ? '' : '暂无可用模型，请前往设置配置模型服务商。'
  } catch (e) {
    if (request !== modelsRequest) return
    if (!silent || !models.value.length) {
      modelError.value = message(e)
      models.value = []
    }
  } finally {
    if (request === modelsRequest) refreshing.value = false
  }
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
  catch { /* Keep previous status on transient failure. */ }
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
  const state = current.value
  state.readingFiles = true
  try {
    for (const file of files) {
      try {
        const item = await readChatFile(file)
        // Do not rescan every previously attached image when adding a batch.
        chatAttachments([...state.attachments.filter(file => !('data' in file)), item])
        if (!('data' in item)) originals.set(item, await readOriginal(file))
        state.attachments.push(item)
      } catch (error) {
        toast.error(file.name + ' · ' + t(message(error)))
      }
    }
  } finally { state.readingFiles = false }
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

let navigation = 0
let listVersion = 0
function newThread() {
  navigation++
  selectSession(session(selected.value))
}

async function list() {
  const version = ++listVersion
  const data = await chatApi.list()
  if (version !== listVersion) return
  if (workspace.value !== data.workspace) {
    if (workspace.value) { newThread(); drafts.clear() }
    workspace.value = data.workspace
  }
  savedThreads.value = data.threads
}

async function load() {
  if (loading.value) return
  const state = current.value
  state.error = ''
  void refreshModels()
  void refreshProviders()
  void refreshPluginStatus()
  try {
    await list()
    if (current.value === state && state.turns.length && !state.sending) {
      const last = state.turns.at(-1)
      const history = await chatApi.history(state.id)
      if (!state.sending && last === state.turns.at(-1)) state.turns = history
    }
  } catch (e) { state.error = message(e) }
}

async function open(item: ChatThread) {
  const request = ++navigation
  if (deleting.has(item.id) || item.id === thread.value) return
  const existing = active.get(item.id) ?? drafts.get(item.id)
  if (existing) { selectSession(existing); return }
  try {
    const history = await chatApi.history(item.id)
    if (request !== navigation || deleting.has(item.id) || !history.length || !threads.value.some(row => row.id === item.id)) return
    const known = !models.value.length || models.value.some(m => key(m) === key(item))
    const state = session(known ? key(item) : selected.value, item.id)
    state.turns = history
    if (known) state.thinkingEffort = history.at(-1)?.thinkingEffort ?? 'default'
    selectSession(state)
  } catch (e) { if (request === navigation) toast.error(t(message(e))) }
}

async function remove(id: string) {
  if (deleting.has(id)) return false
  deleting.add(id)
  try {
    await chatApi.remove(id)
    listVersion++
    active.delete(id)
    savedThreads.value = savedThreads.value.filter(item => item.id !== id)
    if (thread.value === id) newThread()
    drafts.delete(id)
    return true
  } catch (e) { toast.error(t(message(e))); return false }
  finally { deleting.delete(id) }
}

async function stop() {
  const state = current.value
  if (!state.sending || state.stopping) return
  state.sendAfterStop = false
  state.stopping = true
  try { await chatApi.stop(state.id) }
  catch (e) { state.stopping = false; toast.error(t(message(e))) }
}

function removeQueued(index: number) {
  const state = current.value
  if (index < 0 || index >= state.queued.length) return
  state.queued.splice(index, 1)
  if (index === 0) state.sendAfterStop = false
}

async function sendQueuedNow(index: number) {
  const state = current.value
  if (state.setup || index < 0 || index >= state.queued.length || deleting.has(state.id) || !workspace.value) return
  if (!models.value.some(m => key(m) === state.selected)) return
  if (!state.sending) {
    const [item] = state.queued.splice(index, 1)
    if (item) await generate(state, item)
    return
  }
  if (index > 0) {
    const [item] = state.queued.splice(index, 1)
    if (item) state.queued.unshift(item)
  }
  state.sendAfterStop = true
  if (!state.stopping) {
    state.stopping = true
    try { await chatApi.stop(state.id) }
    catch (e) {
      state.stopping = false
      state.sendAfterStop = false
      toast.error(t(message(e)))
    }
  }
}

async function retryTurn(index = turns.value.length - 1) {
  const targetTurn = turns.value[index]
  if (
    index < 0 || index >= turns.value.length || !targetTurn?.id
    || sending.value || inputDisabled.value || !model.value || !workspace.value
    || queued.value.length > 0
  ) return
  await generate(
    current.value,
    { prompt: targetTurn.prompt, files: targetTurn.attachments ?? [] },
    { index, turnId: targetTurn.id, edit: false },
  )
}

async function editTurn(index: number, nextPrompt: string) {
  const trimmed = nextPrompt.trim()
  const targetTurn = turns.value[index]
  if (
    !trimmed || index < 0 || index >= turns.value.length || !targetTurn?.id
    || sending.value || inputDisabled.value || !model.value || !workspace.value
    || queued.value.length > 0
  ) return
  if (trimmed === targetTurn.prompt) {
    await retryTurn(index)
    return
  }
  await generate(
    current.value,
    { prompt: trimmed, files: targetTurn.attachments ?? [] },
    { index, turnId: targetTurn.id, edit: true },
  )
}

async function continueOutput(id: string) {
  const last = turns.value.at(-1)
  if (!id || last?.id !== id || last.status !== 'length' || busy.value || inputDisabled.value
    || !model.value || !workspace.value || queued.value.length) return
  await generate(current.value, { prompt: t('请接着上面的内容继续输出，不要重复已输出部分。'), files: [] })
}

async function send(retry = false) {
  if (retry) {
    await retryTurn()
    return
  }
  const files = attachments.value
  const prompt = draft.value.trim() || (files.length ? t('请阅读并概括附件内容。') : '')
  if (!prompt || !model.value || inputDisabled.value || !workspace.value) return
  draft.value = ''
  current.value.attachments = []
  if (sending.value || queued.value.length) {
    queued.value.push({ prompt, files })
    return
  }
  await generate(current.value, { prompt, files })
}

// Resolve the previous turn only after its stream has finished and been saved.
function sendNext() { return advanceQueue(current.value) }

function advanceQueue(state: Session) {
  if (state.setup || state.sending || deleting.has(state.id) || !models.value.some(m => key(m) === state.selected)) return
  const next = state.queued.shift()
  if (next) return generate(state, next)
}

function cancelBuiltinSetup() {
  const state = current.value
  const pending = state.setup
  if (!pending) return
  state.setup = null
  if (pending.request || pending.replace || !pending.input) return
  const { prompt, files } = pending.input
  if (state.draft || state.attachments.length || state.queued.length || state.readingFiles) {
    state.queued.unshift({ prompt, files })
  } else {
    state.draft = prompt
    state.attachments = files
  }
}

async function checkBuiltinSetup(state: Session, sendWhenReady: boolean, allowWithoutRecording = false) {
  const pending = state.setup
  if (!pending) return
  const selectedBefore = state.selected
  const directory = workspace.value
  pending.step = { kind: 'checking' }
  try { pending.step = await inspectBuiltin(pending.task) }
  catch { pending.step = { kind: 'failed' } }
  if (pending !== state.setup || deleting.has(state.id)) return
  const ready = pending.step.kind === 'ready'
    || (allowWithoutRecording && pending.step.kind === 'permissions' && !pending.step.accessibility)
  if (!pending.input || !ready || !sendWhenReady || directory !== workspace.value || selectedBefore !== state.selected
      || !models.value.some(m => key(m) === state.selected)) return
  state.setup = null
  await dispatch(state, pending.input, pending.replace)
}

function resumeBuiltinSetup(sendWhenReady: boolean, allowWithoutRecording = false) {
  const state = current.value
  if (state.setup && state.setup.step.kind !== 'checking') {
    return checkBuiltinSetup(state, sendWhenReady, allowWithoutRecording)
  }
}

async function generate(state: Session, input: FollowUp, replace?: Replacement) {
  if (state.setup) return
  const task = computerTask(input.prompt)
  if (!task) return dispatch(state, input, replace)
  state.setup = { task, prompt: input.prompt, input, ...(replace && { replace }), step: { kind: 'checking' } }
  await checkBuiltinSetup(state, true)
}

async function dispatch(
  state: Session,
  { prompt, files }: FollowUp,
  replace?: Replacement,
) {
  const target = models.value.find(m => key(m) === state.selected)
  if (!target) return
  active.set(state.id, state)
  const isReplace = Boolean(replace)
  const removedTurns = replace ? state.turns.slice(replace.index) : []
  const input = {
    provider: target.provider,
    model: target.model,
    thinkingEffort: state.thinkingEffort,
    workspace: workspace.value,
    thread: state.id,
    previous: replace ? replace.turnId : (state.turns.at(-1)?.id ?? null),
    retry: replace ? !replace.edit : false,
    ...(replace?.edit ? { edit: true } : {}),
    prompt,
    ...(!isReplace && files.length ? { attachments: files, originals: files.map(file => 'data' in file ? null : originals.get(toRaw(file))!) } : {}),
  }
  state.sending = true
  state.stopping = false
  state.startedAt = Date.now()
  state.error = ''
  const pending: ChatTurn = {
    provider: target.provider,
    ...(target.providerName ? { providerName: target.providerName } : {}),
    model: target.model,
    thinkingEffort: state.thinkingEffort,
    createdAt: state.startedAt,
    id: '',
    prompt,
    ...(files.length ? { attachments: files } : {}),
    answer: '',
    status: 'stopped',
    tools: [],
  }
  if (replace) state.turns.splice(replace.index)
  state.turns.push(pending)
  const turn = state.turns.at(-1)!
  // Coalesce token bursts without reordering activity offsets or final status.
  let requested: ChatBuiltinRequest | undefined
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
      if (active.get(state.id) !== state) return
      if (event.type === 'text') {
        buffer += event.value
        frame ??= window.requestAnimationFrame(flush)
        return
      }
      flush()
      if (event.type === 'sources') turn.sources = event.sources
      if (event.type === 'context') turn.contextUsage = event.usage
      if (event.type === 'plan') turn.plan = event.plan
      if (event.type === 'builtin_request') requested = event.request
      if (event.type === 'browser_profiles') state.browserChoice = event
      if (event.type === 'start') {
        turn.id = event.id
        event.paths?.forEach((path, i) => {
          const file = turn.attachments?.[i]
          if (file && path) file.path = path
        })
        if (state.stopping) void chatApi.stop(state.id).catch(() => { state.stopping = false })
      }
      if (event.type === 'tool') turn.tools.push(event.value)
      if ((event.type === 'tool' || event.type === 'activity') && event.activity) {
        turn.activities ??= []
        turn.activities[event.activity.id] = event.activity
      }
      if (event.type === 'finish') {
        for (const file of files) originals.delete(toRaw(file))
        turn.status = event.status
        if (event.durationMs !== undefined) turn.durationMs = event.durationMs
        else if (state.startedAt !== null) turn.durationMs = Math.max(0, Date.now() - state.startedAt)
        if (event.error) turn.error = event.error
        if (event.errorDetail) turn.errorDetail = event.errorDetail
        if (replace && removedTurns.length && (event.status === 'error' || event.status === 'stopped')) {
          state.turns.splice(replace.index, state.turns.length - replace.index, ...removedTurns)
          if (event.status === 'error') state.error = [t(event.error ?? '模型生成失败'), event.errorDetail].filter(Boolean).join('\n')
          else toast.info(t('已停止'))
        }
      }
    })
  } catch (e) {
    flush()
    if (active.get(state.id) !== state) return
    state.error = message(e)
    if (!isReplace && !state.queued.length && !state.draft && !state.attachments.length && !state.readingFiles) {
      state.draft = prompt
      state.attachments = files
    } else if (!isReplace) state.queued.unshift({ prompt, files })
    try { state.turns = await chatApi.history(state.id) }
    catch {
      if (replace) state.turns.splice(replace.index, state.turns.length - replace.index, ...removedTurns)
      else state.turns.pop()
    }
  } finally {
    state.browserChoice = null
    if (active.get(state.id) === state) {
      try { await list() } catch (e) { state.error = message(e) }
    }
    const shouldSendAfterStop = state.sendAfterStop && !state.error && state.queued.length > 0
    const advance = (!state.stopping && !state.error
      && (turn.status === 'complete' || turn.status === 'length')) || shouldSendAfterStop
    if (turn.durationMs === undefined && state.startedAt !== null) {
      turn.durationMs = Math.max(0, Date.now() - state.startedAt)
    }
    state.sending = false
    state.stopping = false
    state.sendAfterStop = false
    state.startedAt = null
    if (active.get(state.id) === state) {
      active.delete(state.id)
      const lastComputer = turn.activities?.findLast(item => item.kind === 'tool' && item.name.startsWith('computer_'))
      const hint = lastComputer?.kind === 'tool' && lastComputer.status === 'error' && lastComputer.computerSetup
      if (requested && turn.status === 'complete' && !state.error && !shouldSendAfterStop) {
        const { target } = requested
        const task = target === 'shell' ? 'shell' : { browser: target === 'browser', desktop: target === 'desktop' }
        // Continuing is a new, explicit user turn. Never replay a command or
        // replace the original turn and any work completed before the request.
        state.setup = { task, prompt, request: requested, step: { kind: 'checking' },
          input: { prompt: t('继续之前的任务'), files: [] } }
        void checkBuiltinSetup(state, false)
      } else if (hint && !state.error && turn.status !== 'stopped' && !shouldSendAfterStop) {
        // This turn already ran. Never replay its actions after setup.
        const task = { browser: hint === 'browser', desktop: hint === 'desktop' }
        state.setup = { task, prompt, step: { kind: 'checking' } }
        void checkBuiltinSetup(state, false)
      } else if (advance) void advanceQueue(state)
      if (state !== current.value) keepDraft(state)
    }
  }
}

export function useChat() {
  return {
    workspace,
    threads,
    deleting,
    thread,
    turns,
    contextUsage,
    draft,
    queued,
    sendAfterStop,
    sendNext,
    sendQueuedNow,
    removeQueued,
    builtinSetup, cancelBuiltinSetup, resumeBuiltinSetup,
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
    startedAt,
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
    continueOutput,
    retryTurn,
    editTurn,
    stop,
  }
}
