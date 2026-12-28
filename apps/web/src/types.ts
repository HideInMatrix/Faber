export interface TailscaleStatusDto {
  version: string
  installed: boolean
  ready: boolean
  dnsName: string
  error: string
}

export interface NgrokStatusDto {
  version: string
  installed: boolean
  supported: boolean
  phase: 'idle' | 'updating'
  runtimeBusy: boolean
  error: string
}

export interface CloudflaredStatusDto {
  runtimeBusy: boolean
  version: string
  executable: string
  source: 'bundled' | 'updated' | 'custom'
  supported: boolean
  phase: 'idle' | 'checking' | 'updating'
  latestVersion: string
  checkedAt: number
  updateAvailable: boolean
  error: string
}

export interface NetworkConfigDto {
  provider: string
  public_url: string
  options: Record<string, string>
  configured_secrets: string[]
}

export type SecretAction = 'unchanged' | 'set' | 'clear'

export interface SecretUpdateDto {
  action: SecretAction
  value?: string
}

export interface NetworkProviderOptionDto {
  key: string
  label: string
  secret: boolean
  span: '1' | '2'
  default_value?: string
  description?: string
  choices?: Array<{ value: string; label: string }>
}

export interface NetworkProviderDto {
  key: string
  label: string
  supports_public_url: boolean
  ephemeral_without_public_url: boolean
  options: NetworkProviderOptionDto[]
}

export interface RuntimeDto {
  runtime_id: string
  name: string
  workspace: string
  has_oauth_password: boolean
  remember_secrets: boolean
  project_memory_enabled?: boolean
  host: string
  port: number
  permission_mode: 'safe' | 'trusted' | 'dangerous'
  approval_reviewer?: {provider: string; model: string} | null
  network: NetworkConfigDto
  running: boolean
  stopping?: boolean
  public_mcp_url: string
  url_mode: string
  exit_reason: string
  network_warning?: string
}

export interface RuntimeDraft {
  name: string
  workspace: string
  oauth_password: string
  oauth_password_configured: boolean
  oauth_password_action: SecretAction
  host: string
  port: number
  remember_secrets: boolean
  permission_mode: 'safe' | 'trusted' | 'dangerous'
  approval_reviewer?: {provider: string; model: string} | null
  network: NetworkDraft
}

// Local configuration UI only: native bridge or restricted loopback control API; never public MCP.
export interface SavedRuntimeSecrets {
  oauth_password: string
  provider: string
  options: Record<string, string>
}

export interface NetworkDraft extends NetworkConfigDto {
  secret_actions: Record<string, SecretAction>
}

export interface RuntimeConfigurationDto {
  name: string
  workspace: string
  oauth_password_update: SecretUpdateDto
  host: string
  port: number
  remember_secrets: boolean
  permission_mode: 'safe' | 'trusted' | 'dangerous'
  approval_reviewer?: {provider: string; model: string} | null
  network: {
    provider: string
    public_url: string
    options: Record<string, string>
    secret_updates: Record<string, SecretUpdateDto>
  }
}

export interface BootstrapDto {
  app_name: string
  version: string
  runtime: RuntimeDto
  network_providers: NetworkProviderDto[]
}

export interface LogEntryDto {
  id: number
  time: number
  message: string
}

export interface PermissionRequestDto {
  request_id: string
  runtime_id: string
  runtime_name: string
  tool_name: string
  permission: string
  reason: string
  arguments: Record<string, unknown> | unknown[]
  client_id: string
  client_name: string
  authentication: 'anonymous' | 'static_bearer' | 'oauth'
  created_at: number
  expires_at: number
}

export interface BodyPluginDto {
  id: string
  name: string
  enabled: boolean
  required: boolean
}

export interface PiMcpConnectionDto {
  startup?: 'on_start' | 'on_demand'
  description?: string
  id: string
  name: string
  enabled: boolean
  transport: 'stdio' | 'http' | 'sse'
  auth?: 'none' | 'bearer' | 'api_key' | 'oauth'
  credentialRef?: string
  apiKeyHeader?: string
  oauthClientId?: string
  oauthClientSecretRef?: string
  oauthScopes?: string
  oauthTokenAuthMethod?: 'auto' | 'none' | 'client_secret_basic' | 'client_secret_post'
  clientMetadataUrl?: string
  oauthRedirectUri?: string
  command: string
  args: string[]
  url: string
  envRefs: Record<string, string>
  headers: Record<string, string>
}

export interface BrowserExtensionStatusDto {reason?:string;connected:boolean;paused:boolean;prepared:boolean;extensionDirectory:string;extensionId:string;extensionsPage:string;browser:'chrome'|'msedge';}
export type ComputerUseBrowserConfigurationDto =
  | {mode:'extension';channel:'chrome'|'msedge';restrictOrigins?:boolean;allowedOrigins?:string[]}
  | { mode?: 'attach'; endpoint: string; restrictOrigins?: boolean; allowedOrigins?: string[] }
  | { mode: 'managed'; channel: 'chromium' | 'chrome' | 'msedge'; profile: string; restrictOrigins?: boolean; allowedOrigins?: string[]; startUrl?: string };

export interface ComputerUseStatusDto {
  readonly browser?: ComputerUseBrowserConfigurationDto;
  enabled: boolean
  mode: import("@micromatrix/control-plane").ComputerUseMode
  allowActions: boolean
  supported: boolean
  available: boolean
  platform: string
  helperPath: string
  running: boolean
  connected: boolean
  permission: { checkedHelperPid?: number; componentVersion?: string; nativeProtocol?: number; source?: 'probe' | 'runtime'; platform: 'macos' | 'windows' | 'linux'; helperPath: string; bundleId?: string; signingMode?: 'certificate' | 'ad-hoc'; accessibility?: boolean; screenRecording?: boolean; interactiveDesktop?: boolean; elevated?: boolean; promptRequested: boolean; requiresScreenRecording: false } | null
  checkedAt: number
  error: string
  conflict: boolean
}

export interface PiSkillSourceDto { id: string; path: string; enabled: boolean }
export interface PiSkillImportPreviewDto {
  path: string
  candidates: Array<{ id: string; name: string; description: string; path: string; status: 'new' | 'existing' | 'conflict'; warnings: string[] }>
  diagnostics: Array<{ path: string; message: string }>
}
export interface PiExtensionConfigurationDto { mcp: PiMcpConnectionDto[]; skills: PiSkillSourceDto[] }
export interface PiExtensionsDto {
  configuration: PiExtensionConfigurationDto
  running: boolean
  host_active: boolean
  skill_diagnostics?: Array<{ path: string; message: string }>
  mcp_status?: Record<string, { keys: string[]; oauth: string; status: string; message: string; discoveredAt: number; toolCount?: number }>
  loaded_skills: Array<{ id: string; name: string; description: string; disableModelInvocation: boolean }>
}

export interface SkillSummaryDto {
  id: string
  name: string
  description: string
  usage_hint: string
  recommended_capabilities: string[]
  version: number
  scope: 'built-in' | 'global'
  artifacts: string[]
}

export interface MCPConnectionSummaryDto {
  id: string
  name: string
  transport: 'stdio' | 'http'
  endpoint: string
  command: string
  enabled: boolean
  version: number
  tool_count: number
  last_discovered_at: number
  last_error: string
  health_tool: string
  scope: 'global'
}

export interface EffectiveToolDto {
  provider: 'system' | 'mcp'
  tool_name: string
  description: string
  input_schema: Record<string, unknown>
  key: string
  connection_id?: string
  connection_name?: string
}

export interface CapabilityDto {
  id: string
  type: 'builtin_tool' | 'skill' | 'mcp_tool'
  name: string
  description: string
  usage_hint?: string
  recommended_capabilities?: string[]
  recommended_capability_status?: {
    resolved: string[]
    unresolved: string[]
    ok: boolean
  }
  dependencies?: Array<{
    capability_id: string
    relation: string
    required: boolean
  }>
  dependents?: Array<{
    capability_id: string
    relation: string
    required: boolean
  }>
  input_schema: Record<string, unknown>
  tags?: string[]
  source: Record<string, unknown>
  availability: {
    status: 'available' | 'degraded' | 'unavailable'
    reasons: Array<{
      code: string
      message?: string
      capability_ids?: string[]
    }>
  }
  execution: {
    owner: 'workbench_runtime' | 'desktop_host' | 'external_mcp' | 'ai_client'
    required_capabilities: string[]
    required_operation_permissions: string[]
    annotations: {
      read_only: boolean
      destructive: boolean
      idempotent: boolean
      open_world: boolean
    }
    permission_boundary: string
    approval_boundary: string
  }
  invocation: Record<string, unknown>
}

export interface CapabilityCatalogDto {
  skills: SkillSummaryDto[]
  tools: string[]
  effective_tools: EffectiveToolDto[]
  mcp_connections: MCPConnectionSummaryDto[]
  capabilities: CapabilityDto[]
  revision: string
}

export interface OAuthClientDto {
  client_id: string
  client_name: string
  redirect_uris: string[]
  token_endpoint_auth_method: string
  client_id_issued_at?: number
  last_authorized_at?: number
  last_resource?: string
  active_sessions?: number
}
