import type {
  ChatEvent,
  ChatInput,
  ChatModel,
  ChatThinkingEffort,
  ChatPluginStatus,
  ChatProviderSaveInput,
  ChatProviderTestResult,
  ChatProviderView,
  ChatThread,
  ChatTurn,
} from '@micromatrix/control-plane'
import type { ComputerStreamCommand, ComputerStreamTarget, ComputerStreamView } from '@micromatrix/control-plane'
import { t } from '../composables/useLocale'
import { getVersion } from '@tauri-apps/api/app'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { controlBaseUrl } from './controlUrl'
import { waitForControlService } from './serviceReadiness'
import type {
  BootstrapDto,
  BodyPluginDto,
  CapabilityCatalogDto,
  LogEntryDto,
  PermissionRequestDto,
  RuntimeConfigurationDto,
  RuntimeDto,
  SavedRuntimeSecrets,
  PiExtensionConfigurationDto,
  PiExtensionsDto,
  PiMcpConnectionDto,
  PiSkillImportPreviewDto,
  ComputerUseStatusDto,
  ComputerUseBrowserConfigurationDto,
  CloudflaredStatusDto,
  NgrokStatusDto,
  TailscaleStatusDto,
} from '../types'

interface DesktopApiRequest {
  method: string
  args: unknown[]
}

const controlUrl = controlBaseUrl({
  configured: import.meta.env.VITE_CONTROL_URL,
  development: import.meta.env.DEV,
  tauri: isTauri(),
  origin: window.location.origin,
})

let controlReady: Promise<void> | null = null
async function waitForDesktopControl() {
  if (!isTauri()) return
  if (!controlReady) {
    controlReady = waitForControlService({
      diagnostic: () => invoke<string | null>('desktop_service_error'),
      probe: async () => {
        const response = await fetch(`${controlUrl}/healthz`, { signal: AbortSignal.timeout(1000) })
        if (!response.ok) throw new Error(t("控制服务健康检查失败：HTTP {value0}", { value0: response.status }))
        if ((await response.json()).ok !== true) throw new Error(t("控制服务健康检查返回了无效响应"))
        return true
      },
      delay: () => new Promise(resolve => window.setTimeout(resolve, 150)),
    }).catch(error => { controlReady = null; throw error })
  }
  await controlReady
}

async function call<T>(method: string, ...args: unknown[]): Promise<T> {
  return request<T>(method, args)
}

async function request<T>(method: string, args: unknown[], signal?: AbortSignal): Promise<T> {
  await waitForDesktopControl()
  const request: DesktopApiRequest = { method, args }
  // Stop drains owned processes/routes as well as ingress. Five seconds was
  // shorter than legitimate sequential cleanup; keep a finite request budget.
  const timeout = AbortSignal.timeout(method === 'get_computer_stream' ? 1800 : ['update_cloudflared', 'install_ngrok', 'install_frpc'].includes(method) ? 300_000 : method === 'start_runtime' ? 120_000 : method === 'stop_runtime' ? 15_000 : ['get_runtime', 'list_permission_requests'].includes(method) ? 5000 : 60_000)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    const response = await fetch(`${controlUrl}/api/desktop`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      keepalive: method === 'control_computer_stream' && ['close', 'stop'].includes((args[0] as ComputerStreamCommand)?.operation),
      signal: requestSignal,
    })
    if (!response.ok) {
      const body = await response.text()
      let message = body
      try {
        const parsed: unknown = JSON.parse(body)
        if (parsed && typeof parsed === 'object' && typeof Reflect.get(parsed, 'error') === 'string') {
          message = Reflect.get(parsed, 'error') as string
        }
      } catch {
        // Preserve a non-JSON response as the diagnostic message.
      }
      throw new Error(message || `Desktop API ${method} failed: HTTP ${response.status}`)
    }
    return await response.json() as T
  } catch (error) {
    // WebKit may report "Fetch is aborted" for a deadline, including while
    // reading the response body. The signal records the actual abort reason.
    if (requestSignal.aborted) {
      if (timeout.aborted && requestSignal.reason === timeout.reason) {
        const failure = new Error(`Desktop API ${method} timed out`, { cause: timeout.reason })
        failure.name = 'TimeoutError'
        throw failure
      }
      throw requestSignal.reason
    }
    throw error
  }
}

export const desktopApi = {
  bootstrap: () => call<BootstrapDto>('bootstrap'),
  appVersion: () => isTauri() ? getVersion() : call<string>('get_app_version'),
  frpcStatus: () => call<NgrokStatusDto>('get_frpc_status'),
  installFrpc: () => call<NgrokStatusDto>('install_frpc'),
  tailscaleStatus: () => call<TailscaleStatusDto>('get_tailscale_status'),
  ngrokStatus: () => call<NgrokStatusDto>('get_ngrok_status'),
  installNgrok: () => call<NgrokStatusDto>('install_ngrok'),
  cloudflaredStatus: () => call<CloudflaredStatusDto>('get_cloudflared_status'),
  checkCloudflaredUpdate: () => call<CloudflaredStatusDto>('check_cloudflared_update'),
  updateCloudflared: (version: string) => call<CloudflaredStatusDto>('update_cloudflared', version),
  listOAuthClients: () => call<import("../types").OAuthClientDto[]>("list_oauth_clients"),
  removeOAuthClient: (id: string) => call<boolean>("remove_oauth_client", id),
  pruneOAuthClients: () => call<number>("prune_oauth_clients"),
  runtime: (signal?: AbortSignal) => request<RuntimeDto>('get_runtime', [], signal),
  configureRuntime: (payload: RuntimeConfigurationDto) => call<RuntimeDto>('configure_runtime', payload),
  setWorkspace: (workspace: string) => call<RuntimeDto>('set_workspace', workspace),
  setPermissionMode: (mode: 'safe' | 'trusted' | 'dangerous') => call<RuntimeDto>('set_permission_mode', mode),
  setProjectMemory: (workspace: string, enabled: boolean) => call<RuntimeDto>('set_project_memory_enabled', workspace, enabled),
  startRuntime: (signal?: AbortSignal) => request<RuntimeDto>('start_runtime', [], signal),
  stopRuntime: () => call<RuntimeDto>('stop_runtime'),
  listBodyPlugins: () => call<BodyPluginDto[]>('list_body_plugins'),
  setBodyPluginEnabled: (pluginId: string, enabled: boolean) =>
    call<boolean>('set_body_plugin_enabled', pluginId, enabled),
  listPermissionRequests: () => call<PermissionRequestDto[]>('list_permission_requests'),
  respondPermissionRequest: (
    requestId: string,
    decision: 'deny' | 'once' | 'session',
  ) => call<boolean>('respond_permission_request', requestId, decision),
  capabilityCatalog: () => call<CapabilityCatalogDto>('get_workbench_capability_catalog'),
  piExtensions: () => call<PiExtensionsDto>('get_pi_extensions'),
  computerUseBrowserExtensionStatus: (browser:'chrome'|'msedge')=>call<import('../types').BrowserExtensionStatusDto>('get_computer_use_browser_extension_status',browser),
  prepareComputerUseBrowserExtension: (browser:'chrome'|'msedge')=>call<import('../types').BrowserExtensionStatusDto>('prepare_computer_use_browser_extension',browser),
  configureComputerUseBrowser: (configuration: ComputerUseBrowserConfigurationDto | null) => call<ComputerUseStatusDto>('configure_computer_use_browser', configuration),
  computerStream: (preview: boolean, after: string, signal: AbortSignal) =>
    request<ComputerStreamView | null>('get_computer_stream', [preview, after], signal),
  computerStreamTargets: () => call<ComputerStreamTarget[]>('list_computer_stream_targets'),
  controlComputerStream: (command: ComputerStreamCommand) => call<boolean>('control_computer_stream', command),
  computerUseStatus: () => call<ComputerUseStatusDto>('get_computer_use_status'),
  setComputerUseEnabled: (enabled: boolean, mode: ComputerUseStatusDto['mode']) => call<ComputerUseStatusDto>('set_computer_use_enabled', enabled, mode),
  checkComputerUsePermissions: (request = false) => call<ComputerUseStatusDto>('check_computer_use_permissions', request),
  async openComputerUseSettings(): Promise<void> {
    if (!isTauri()) throw new Error(t("请在桌面客户端打开系统权限设置，或手动前往系统设置 → 隐私与安全性 → 辅助功能。"))
    await invoke('open_computer_use_settings')
  },
  configurePiExtensions: (configuration: PiExtensionConfigurationDto) => call<boolean>('configure_pi_extensions', configuration),
  createPiSkill: (id: string, description: string, instructions: string) => call<boolean>('create_pi_skill', id, description, instructions),
  previewPiSkillImport: (path: string, replaceSourceId?: string) => call<PiSkillImportPreviewDto>('preview_pi_skill_import', path, ...(replaceSourceId === undefined ? [] : [replaceSourceId])),
  importPiSkills: (path: string, selection: string[], replaceSourceId?: string) => call<number>('import_pi_skills', path, selection, ...(replaceSourceId === undefined ? [] : [replaceSourceId])),
  testPiMcp: (connection: PiMcpConnectionDto, updates: Record<string,string|null> = {}) => call<{ tools: string[] }>('test_pi_mcp', connection, updates),
  piMcpCredentials: (id: string) => call<Record<string,string>>('get_pi_mcp_credentials', id),
  savePiMcpConnection: (connection: PiMcpConnectionDto, updates: Record<string,string|null>) => call<boolean>('save_pi_mcp_connection', connection, updates),
  setPiMcpCredentials: (id: string, updates: Record<string, string | null>) => call<boolean>('set_pi_mcp_credentials', id, updates),
  loginPiMcp: (id: string) => call<{ url: string }>('login_pi_mcp', id),
  loginPiMcpDraft: (connection: PiMcpConnectionDto, updates: Record<string,string|null>) => call<{url:string}>('login_pi_mcp_draft',connection,updates),
  cancelPiMcpLogin: (id: string) => call<boolean>('cancel_pi_mcp_login', id),
  logoutPiMcp: (id: string) => call<boolean>('logout_pi_mcp', id),
  connectPiMcp: (id: string) => call<unknown>('connect_pi_mcp', id),
  pausePiMcp: (id: string) => call<unknown>('pause_pi_mcp', id),
  refreshPiMcp: (id: string) => call<boolean>('refresh_pi_mcp', id),
  piSkillDocuments: () => call<Array<{ id: string; description: string }>>('list_pi_skill_documents'),
  readPiSkill: (id: string) => call<{ id: string; document: string; revision: string; files: Array<{ path: string; size: number }> }>('read_pi_skill_document', id),
  editPiSkill: (id: string, document: string, revision: string) => call<boolean>('edit_pi_skill_document', id, document, revision),
  async openAuthorizationUrl(url: string): Promise<void> {
    if (isTauri()) await invoke('open_authorization_url', { url })
    else if (!window.open(url, '_blank', 'noopener,noreferrer')) throw new Error(t("浏览器拦截了授权窗口，请允许弹窗后重试。"))
  },
  logs: (after = 0) => call<{ cursor: number; entries: LogEntryDto[] }>('get_logs', after),
  clearLogs: () => call<number>('clear_logs'),
  savedRuntimeSecrets: () => call<SavedRuntimeSecrets>('get_runtime_secrets'),
  async showPermissionPrompt(): Promise<void> {
    if (isTauri()) await invoke('show_permission_prompt')
  },
  async clearPermissionPrompt(): Promise<void> {
    if (isTauri()) await invoke('clear_permission_prompt')
  },
  async chooseWorkspace(initial = ''): Promise<string> {
    if (!isTauri()) return call<string>('choose_workspace', initial)
    const selected = await open({ directory: true, multiple: false, ...(initial ? { defaultPath: initial } : {}) })
    return typeof selected === 'string' ? selected : ''
  },
}

export const chatApi = {
  models: () => call<ChatModel[]>('chat_models'),
  thinkingEfforts: (provider: string, model: string) =>
    call<ChatThinkingEffort[] | null>('chat_thinking_efforts', provider, model),
  list: (query = '') => call<{ workspace: string; threads: ChatThread[] }>('chat_list', query),
  history: (id: string) => call<ChatTurn[]>('chat_history', id),
  remove: (id: string) => call<void>('chat_delete', id),
  chooseBrowserProfile: (thread: string, id: string, index: number) =>
    call<boolean>('chat_choose_browser_profile', thread, id, index),
  stop: (id: string) => call<void>('chat_stop', id),
  listProviders: () => call<ChatProviderView[]>('chat_list_providers'),
  saveProvider: (input: ChatProviderSaveInput) => call<ChatProviderView>('chat_save_provider', input),
  removeProvider: (id: string) => call<boolean>('chat_remove_provider', id),
  testProvider: (input: ChatProviderSaveInput) => call<ChatProviderTestResult>('chat_test_provider', input),
  setWorkspace: (path: string) => call<boolean>('chat_set_workspace', path),
  setPermissionMode: (mode: ChatPluginStatus['permissionMode']) => call<boolean>('chat_set_permission_mode', mode),
  pluginStatus: () => call<ChatPluginStatus>('chat_plugin_status'),
  activatePlugins: () => call<ChatPluginStatus>('chat_activate_plugins'),
  deactivatePlugins: () => call<ChatPluginStatus>('chat_deactivate_plugins'),
  async stream(input: ChatInput, onEvent: (event: ChatEvent) => void) {
    await waitForDesktopControl()
    const controller = new AbortController()
    let timer: number | undefined
    function touch() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => controller.abort(), 90_000)
    }
    touch()
    try {
      const response = await fetch(`${controlUrl}/api/desktop${input.originals ? '/chat-upload' : ''}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method: 'chat_stream', args: [input] }),
        signal: controller.signal,
      })
      if (!response.ok) throw new Error((await response.json()).error)
      if (!response.body) throw new Error('模型响应中断')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) throw new Error('模型响应中断')
          touch()
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = lines.pop()!
          for (const line of lines) {
            const event = JSON.parse(line) as ChatEvent
            if (event.type === 'heartbeat') continue
            onEvent(event)
            if (event.type === 'finish') return
          }
        }
      } finally {
        await reader.cancel().catch(() => {})
      }
    } catch (error) {
      if (controller.signal.aborted) throw new Error('与本机对话服务的连接已超时，请重试。')
      throw error
    } finally { window.clearTimeout(timer) }
  },
}

type DesktopMessages = {
  runtime: RuntimeDto
  stream: ComputerStreamView | null
  permissions: null
  plugins: null
  logs: null
  offline: null
}

function connectEvents(path: 'events' | 'frames', receive: (topic: keyof DesktopMessages, data: unknown) => void) {
  let source: EventSource | undefined
  let retry = 0
  let closed = false
  async function connect() {
    try {
      await waitForDesktopControl()
      if (closed) return
      source = new EventSource(`${controlUrl}/api/desktop/${path}`)
      for (const topic of ['runtime', 'stream', 'permissions', 'plugins', 'logs'] as const) {
        source.addEventListener(topic, event => {
          if (!closed) receive(topic, JSON.parse((event as MessageEvent).data))
        })
      }
      source.onopen = () => {
        if (path === 'events') {
          for (const topic of ['permissions', 'plugins', 'logs'] as const) receive(topic, null)
        }
      }
      source.onerror = () => {
        if (closed) return
        receive('offline', null)
        // EventSource retries interrupted streams itself, except after a fatal close.
        if (source?.readyState === EventSource.CLOSED) retry = window.setTimeout(connect, 3000)
      }
    } catch {
      if (!closed) retry = window.setTimeout(connect, 3000)
    }
  }
  void connect()
  return () => {
    closed = true
    window.clearTimeout(retry)
    source?.close()
  }
}

const subscribers = new Map<string, Set<(data: unknown) => void>>()
let disconnect: (() => void) | undefined
export function onDesktopEvent<K extends keyof DesktopMessages>(topic: K, handler: (data: DesktopMessages[K]) => void) {
  const listeners = subscribers.get(topic) ?? new Set<(data: unknown) => void>()
  const listener = (data: unknown) => handler(data as DesktopMessages[K])
  listeners.add(listener)
  subscribers.set(topic, listeners)
  disconnect ??= connectEvents('events', (key, data) => {
    subscribers.get(key)?.forEach(callback => callback(data))
  })
  return () => {
    listeners.delete(listener)
    if (!listeners.size) subscribers.delete(topic)
    if (!subscribers.size) {
      disconnect?.()
      disconnect = undefined
    }
  }
}

export function subscribeFrames(frame: (view: ComputerStreamView) => void, offline: () => void) {
  return connectEvents('frames', (topic, data) => {
    if (topic === 'stream' && data) frame(data as ComputerStreamView)
    if (topic === 'offline') offline()
  })
}
