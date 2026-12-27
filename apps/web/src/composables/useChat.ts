import { computed, ref } from 'vue'
import type { ChatModel, ChatThread, ChatTurn } from '@micromatrix/control-plane'
import { chatApi } from '../api/desktop'
import { toast } from 'vue-sonner'
import { t } from './useLocale'

// Keep an active stream alive when the user visits another workbench page.
const workspace = ref('')
const threads = ref<ChatThread[]>([])
const turns = ref<ChatTurn[]>([])
const thread = ref<string>(crypto.randomUUID())
const draft = ref('')
const models = ref<ChatModel[]>([])
const selected = ref('')
const readWorkspace = ref(false)
const loading = ref(false)
const refreshing = ref(false)
const sending = ref(false)
const stopping = ref(false)
const error = ref('')
const modelError = ref('')
const busy = computed(() => loading.value || sending.value)
const key = (m: ChatModel) => m.provider + '/' + m.model
const model = computed(() => models.value.find(m => key(m) === selected.value))
const options = computed(() => models.value.map(m => ({ value: key(m), label: m.provider + ' · ' + m.model })))
const message = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试。'

async function refreshModels() {
  if (refreshing.value) return
  refreshing.value = true
  modelError.value = ''
  try {
    models.value = await chatApi.models()
    if (!model.value) selected.value = options.value[0]?.value ?? ''
    if (!models.value.length) modelError.value = '没有本机模型，请先用 Ollama 下载模型。'
  } catch (e) {
    modelError.value = message(e)
    models.value = []
  } finally { refreshing.value = false }
}

function newThread() {
  thread.value = crypto.randomUUID()
  draft.value = ''
  turns.value = []
  readWorkspace.value = false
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
  readWorkspace.value = false
  try {
    await Promise.all([list(), refreshModels()])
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
  const input = { ...model.value, workspace: workspace.value, thread: thread.value,
    previous: previous?.id ?? null, retry, prompt, readWorkspace: readWorkspace.value }
  sending.value = true
  stopping.value = false
  error.value = ''
  if (!retry) draft.value = ''
  const pending: ChatTurn = { ...model.value, id: '', prompt, answer: '', status: 'stopped', tools: [] }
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
    try { await list() } catch (e) { error.value = message(e) }
    sending.value = false
    stopping.value = false
  }
}

export function useChat() {
  return { workspace, threads, thread, turns, draft, selected, options, model, readWorkspace,
    busy, sending, stopping, refreshing, error, modelError, load, newThread, open, remove, refreshModels, send, stop }
}
