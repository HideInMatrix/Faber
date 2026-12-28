import type { ExtensionConfiguration, McpConnectionConfig } from "@micromatrix/plugin-kit";

export interface ComputerStreamTarget {
  scope: string;
  label: string;
}

interface ComputerPreview {
  id: string;
  target: ComputerStreamTarget;
  frame?: number;
  jpeg?: string;
  error?: string;
  released?: { keys: string[]; buttons: string[] };
  confirmation?: { action_id: string; security_epoch: number; summary: string; reason?: string };
}

export interface ComputerLiveStreamView extends ComputerPreview {
  source: "local" | "agent" | "monitor";
  state: "connecting" | "ready" | "paused" | "awaiting_frame" | "takeover_paused" | "redacted_suspended"
    | "confirm_required" | "emergency_stopped" | "scope_invalidated" | "closed";
  fps: number;
  quality: number;
}

export interface ComputerObservationView extends ComputerPreview {
  source: "observation";
  state: "observing" | "observed" | "no_image" | "active";
}

export type ComputerStreamView = ComputerLiveStreamView | ComputerObservationView;

export type ComputerStreamCommand =
  | { operation: "stop" }
  | { operation: "revoke" }
  | { operation: "open"; scope: string }
  | { operation: "close"; id: string }
  | { operation: "configure"; id: string; config: { paused?: boolean; max_fps?: number; jpeg_quality?: number } }
  | { operation: "confirm"; id: string; action_id: string; security_epoch: number; allow: boolean };

export interface ComputerUsePermissionStatus {
  readonly checkedHelperPid?: number;
  readonly componentVersion?: string;
  readonly nativeProtocol?: number;
  readonly source?: "probe" | "runtime";
  readonly screenRecording?: boolean;
  readonly platform: "macos" | "windows" | "linux";
  readonly helperPath: string;
  readonly bundleId?: string;
  readonly signingMode?: "certificate" | "ad-hoc";
  readonly accessibility?: boolean;
  readonly interactiveDesktop?: boolean;
  readonly elevated?: boolean;
  readonly promptRequested: boolean;
  readonly requiresScreenRecording: false;
}
export interface BrowserExtensionStatus { reason?:string;connected:boolean;paused:boolean;prepared:boolean;extensionDirectory:string;extensionId:string;extensionsPage:string;browser:"chrome"|"msedge"; }
export type ComputerUseBrowserConfiguration =
  | { readonly mode:"extension";readonly channel?:"chrome"|"msedge"|undefined;readonly restrictOrigins?:boolean|undefined;readonly allowedOrigins?:readonly string[]|undefined }
  | { readonly mode?: "attach" | undefined; readonly endpoint: string; readonly restrictOrigins?: boolean | undefined; readonly allowedOrigins?: readonly string[] | undefined }
  | { readonly mode: "managed"; readonly channel?: "chromium" | "chrome" | "msedge" | undefined; readonly profile?: string | undefined; readonly restrictOrigins?: boolean | undefined; readonly allowedOrigins?: readonly string[] | undefined; readonly startUrl?: string | undefined };

export type ComputerUseMode = "read-only" | "browser-only" | "full";

export interface BuiltinComputerUseStatus {
  readonly mode: ComputerUseMode;
  readonly browser?: ComputerUseBrowserConfiguration;
  readonly enabled: boolean;
  readonly allowActions: boolean;
  readonly supported: boolean;
  readonly available: boolean;
  readonly platform: string;
  readonly helperPath: string;
  readonly running: boolean;
  readonly connected: boolean;
  readonly permission: ComputerUsePermissionStatus | null;
  readonly checkedAt: number;
  readonly error: string;
  readonly conflict: boolean;
}

export interface DesktopApiRequest {
  readonly method: string;
  readonly args: readonly unknown[];
}

export interface RuntimeSnapshot {
  readonly runtimeId: string;
  readonly name: string;
  readonly workspace: string;
  readonly host: string;
  readonly port: number;
  readonly running: boolean;
  readonly stopping?: boolean;
  readonly publicMcpUrl: string;
  readonly urlMode: string;
  readonly exitReason: string;
  readonly networkWarning?: string;
  readonly networkProvider: "cloudflare" | "frp" | "ngrok" | "tailscale";
  readonly configuredPublicUrl: string;
  readonly enableShell: boolean;
  readonly oauthEnabled: boolean;
  readonly rememberSecrets: boolean;
  readonly projectMemoryEnabled?: boolean;
  readonly permissionMode: "safe" | "trusted" | "dangerous";
  readonly approvalReviewer?: {readonly provider: string; readonly model: string} | null;
  readonly networkOptions: Readonly<Record<string, string>>;
  readonly pluginIds: readonly string[];
  readonly tools: readonly RuntimeTool[];
  readonly extensions?: ExtensionConfiguration;
  readonly skills?: readonly { readonly id: string; readonly name: string; readonly description: string; readonly disableModelInvocation: boolean }[];
  readonly extensionHostActive?: boolean;
  readonly mcpStatus?: Readonly<Record<string, { keys: string[]; oauth: string; status: string; message: string; discoveredAt: number; toolCount?: number }>>;
}

export interface RuntimeConfigurationUpdate {
  readonly name: string;
  readonly workspace: string;
  readonly host: string;
  readonly port: number;
  readonly permissionMode: "safe" | "trusted" | "dangerous";
  readonly approvalReviewer?: {readonly provider: string; readonly model: string} | null;
  readonly oauthPassword: SecretUpdate;
  readonly rememberSecrets: boolean;
  readonly network: {
    readonly provider: "cloudflare" | "frp" | "ngrok" | "tailscale";
    readonly publicUrl: string;
    readonly options: Readonly<Record<string, string>>;
    readonly secretUpdates: Readonly<Record<string, SecretUpdate>>;
  };
}

export type SecretUpdate =
  | { readonly action: "unchanged" }
  | { readonly action: "set"; readonly value: string }
  | { readonly action: "clear" };

export interface RuntimeTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly pluginId: string;
}

export interface RuntimeControl {
  listOAuthClients?(): unknown;
  removeOAuthClient?(id: string): Promise<void>;
  pruneOAuthClients?(): Promise<number>;
  frpcStatus?(): Promise<NgrokStatus>;
  installFrpc?(): Promise<NgrokStatus>;
  tailscaleStatus?(): Promise<TailscaleStatus>;
  ngrokStatus?(): Promise<NgrokStatus>;
  installNgrok?(): Promise<NgrokStatus>;
  cloudflaredStatus?(): Promise<CloudflaredStatus>;
  checkCloudflaredUpdate?(): Promise<CloudflaredStatus>;
  updateCloudflared?(version: string): Promise<CloudflaredStatus>;
  previewSkillImport?(path: string, replaceSourceId?: string): Promise<{
    path: string;
    candidates: readonly { id: string; name: string; description: string; path: string; status: "new" | "existing" | "conflict"; warnings: readonly string[] }[];
    diagnostics: readonly { path: string; message: string }[];
  }>;
  importSkills?(path: string, selectedPaths: readonly string[], replaceSourceId?: string): Promise<number>;
  computerStreamStatus?(preview: boolean, after?: string): ComputerStreamView | null | Promise<ComputerStreamView | null>;
  computerStreamTargets?(): Promise<ComputerStreamTarget[]>;
  computerStreamCommand?(command: unknown): Promise<void>;
  computerUseStatus?(): BuiltinComputerUseStatus;
  configureComputerUseBrowser?(value: unknown): Promise<void>;
  computerUseBrowserExtensionStatus?(browser: unknown):Promise<BrowserExtensionStatus>;
  prepareComputerUseBrowserExtension?(browser: unknown):Promise<BrowserExtensionStatus>;
  setComputerUseEnabled?(enabled: boolean, mode?: ComputerUseMode): Promise<void>;
  checkComputerUsePermissions?(request: boolean): Promise<BuiltinComputerUseStatus>;
  computerUseConnection?(): McpConnectionConfig;
  snapshot(): RuntimeSnapshot;
  start(): Promise<void>;
  stop(): Promise<void>;
  configure(update: RuntimeConfigurationUpdate): Promise<void>;
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<void>;
  setWorkspace?(workspace: string): Promise<void>;
  setPermissionMode?(mode: "safe" | "trusted" | "dangerous"): Promise<void>;
  setProjectMemoryEnabled?(workspace: string, enabled: boolean): Promise<void>;
  configureExtensions?(value: ExtensionConfiguration): Promise<void>;
  createSkill?(id: string, description: string, instructions: string): Promise<void>;
  setMcpCredentials?(id: string, updates: unknown): Promise<void>;
  readMcpCredentials?(id: string): Readonly<Record<string, string>>;
  saveMcpConnection?(value: McpConnectionConfig, updates: unknown): Promise<void>;
  runtimeSecrets?(): { oauth_password: string; provider: string; options: Readonly<Record<string,string>> };
  beginMcpLogin?(id: string): Promise<{ url: string }>;
  beginMcpDraftLogin?(value: McpConnectionConfig, updates: unknown): Promise<{url:string}>;
  cancelMcpLogin?(id: string): Promise<void>;
  logoutMcp?(id: string): Promise<void>;
  connectMcp?(id:string):Promise<unknown>;
  pauseMcp?(id:string):Promise<unknown>;
  refreshMcpTools?(id: string): Promise<void>;
  skillDocuments?(): Promise<readonly { id: string; description: string }[]>;
  skillSourceDiagnostics?(): Promise<readonly { path: string; message: string }[]>;
  readSkill?(id: string): Promise<{ id: string; document: string; revision: string; files: readonly { path: string; size: number }[] }>;
  editSkill?(id: string, document: string, revision: string): Promise<void>;
  testMcpConnection?(value: McpConnectionConfig, updates?: unknown): Promise<{ readonly tools: readonly string[] }>;
}

export interface TailscaleStatus {
  version: string;
  installed: boolean;
  ready: boolean;
  dnsName: string;
  error: string;
}

export interface NgrokStatus {
  readonly version: string;
  readonly installed: boolean;
  readonly supported: boolean;
  readonly phase: "idle" | "updating";
  readonly runtimeBusy: boolean;
  readonly error: string;
}

export interface CloudflaredStatus {
  readonly runtimeBusy: boolean;
  readonly version: string;
  readonly executable: string;
  readonly source: "bundled" | "updated" | "custom";
  readonly supported: boolean;
  readonly phase: "idle" | "checking" | "updating";
  readonly latestVersion: string;
  readonly checkedAt: number;
  readonly updateAvailable: boolean;
  readonly error: string;
}

export interface ControlPlaneOptions {
  readonly chat?: import("./chat.js").ChatControl;
  readonly appName: string;
  readonly version: string;
  readonly host: string;
  readonly port: number;
  readonly runtime: RuntimeControl;
  readonly logs: LogStore;
  readonly approvals?: ApprovalControl;
  readonly webAssets?: Readonly<Record<string, { readonly contentType: string; readonly bodyBase64: string }>>;
}

export interface ApprovalRequestSnapshot {
  readonly requestId: string;
  readonly toolName: string;
  readonly permission: string;
  readonly reason: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly context: {
    readonly clientId?: string;
    readonly clientName?: string;
    readonly subjectId: string;
    readonly sessionId: string;
    readonly authentication: "anonymous" | "static_bearer" | "oauth";
  };
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface ApprovalControl {
  requests(): readonly ApprovalRequestSnapshot[];
  respond(requestId: string, decision: "deny" | "once" | "session"): boolean;
}

export interface LogEntry {
  readonly id: number;
  readonly time: number;
  readonly message: string;
}

export interface LogStore {
  entries(after: number): { readonly cursor: number; readonly entries: readonly LogEntry[] };
  clear(): number;
}
