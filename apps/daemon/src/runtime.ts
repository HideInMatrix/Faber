import { authorizeScript } from "@micromatrix/web-assets";
import {getBrowserExtensionStatus,prepareHostedBrowserExtension,extensionBrowser} from "./browser-extension.js";
import { stat } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import type { AgentTool } from "@earendil-works/pi-agent-core";
import { ApprovalPolicy, type ApprovalMode, type ApprovalReviewer, type ToolExecutionContext } from "@micromatrix/approval";
import type { ChatPluginItem, ChatPluginStatus, RuntimeConfigurationUpdate, RuntimeControl, RuntimeSnapshot, SecretUpdate, ComputerUseMode, BuiltinComputerUseStatus, ComputerUsePermissionStatus } from "@micromatrix/control-plane";
import { DesktopProxy, desktopPlatform } from "@hideinmatrix/computer-use";
import { parseComputerUseBrowser, computerUseBrowserDataDirectory } from "./computer-use-browser.js";
import { computerPermissionSnapshot, computerPermissionFailure } from "./computer-use-permissions.js";
import { ComputerStreamHost } from "./computer-use-stream.js";
import { computerUseHelperPath, createDisplayCapture } from "./computer-use-host.js";
import { McpHttpService } from "@micromatrix/mcp-server";
import {
  NetworkHealthMonitor, PublicRouteError, probePublicService, waitForPublicService, normalizeBaseUrl,
  CloudflareNetworkProvider,
  FrpNetworkProvider,
  NgrokNetworkProvider,
  TailscaleNetworkProvider,
  parseCloudflareProtocol,
  type NetworkProvider,
  type NetworkProviderResult,
} from "@micromatrix/network";
import { LocalOAuthServer, OAuthTokenStore, RegisteredClientStore } from "@micromatrix/oauth";
import { PluginRegistry, PROJECT_MEMORY, parseExtensions, resolveMcpInvocation, type ExtensionConfiguration, type McpConnectionConfig, type PluginLogger } from "@micromatrix/plugin-kit";
import { PiBodyHost, createPiBodyExtension } from "@micromatrix/pi-body";
import { createMcpExtension, McpSession, mcpTool, McpConnection, McpAuthStore, type McpExtensionController, type McpOptions } from "@micromatrix/plugin-mcp";
import { createSkillsExtension, createSkillFile, loadSkillCatalog, type LoadedSkill, removeCreatedSkill, validateSkillSource, readSkillDocument, editSkillDocument, discoverSkillFiles, inspectSkillSources, previewSkillImport, planSkillImport } from "@micromatrix/plugin-skills";
import { createShellPlugin } from "@micromatrix/plugin-shell";
import { createWorkspacePlugin } from "@micromatrix/plugin-workspace";

import { loadChatPreferences, saveChatPreferences } from "./chat/preferences.js";
import { saveConfig, type DaemonConfig } from "./config.js";
import { FrpcComponent } from "./frpc-component.js";
import { tailscaleExecutable, tailscaleStatus } from "./tailscale-component.js";
import { NgrokComponent } from "./ngrok-component.js";
import { CloudflaredUpdater } from "./cloudflared-update.js";
import { APP_VERSION } from "./version.js";
import { createCapabilitiesPlugin, searchCapabilities as searchCapabilityEntries, type CapabilityEntry, type CapabilityTool } from "./capabilities.js";
import { McpCatalogStore } from "./mcp-catalog.js";
import { createMcpManagementPlugin } from "./mcp-management.js";
import { builtinComputerUseConfiguration, computerUseConnection } from "./builtin-computer-use.js";
import { prepareProjectData } from "./project-data.js";
import { createProjectMemoryPlugin } from "./project-memory.js";

function projectMemoryKey(workspace: string): string {
  let canonical = resolve(workspace);
  try { canonical = realpathSync(canonical); } catch { /* The saved workspace can be unavailable while stopped. */ }
  return createHash("sha256").update(canonical).digest("hex");
}

export class RuntimeSupervisor implements RuntimeControl {
  readonly #cloudflared: CloudflaredUpdater;
  readonly #ngrok: NgrokComponent;
  readonly #frpc: FrpcComponent;

  async frpcStatus() {
    return { ...await this.#frpc.status(), runtimeBusy: Boolean(this.#running || this.#transition || this.#stopping) };
  }
  async installFrpc() {
    if (this.#running || this.#transition || this.#stopping) throw Error("请先停止 Runtime 与隧道，再安装或更新 frpc");
    return this.#exclusive(async () => {
      if (this.#failureCleanup) await this.#failureCleanup;
      const status = await this.#frpc.installOrUpdate();
      this.#provider = undefined;
      this.#logger.log("info", "frpc component ready", { version: status.version });
      return status;
    });
  }
  async tailscaleStatus() {
    return tailscaleStatus(this.#config.network.provider === "tailscale" ? this.#config.network.options.executable ?? "" : "");
  }

  async ngrokStatus() {
    return { ...await this.#ngrok.status(), runtimeBusy: Boolean(this.#running || this.#transition || this.#stopping) };
  }
  async installNgrok() {
    if (this.#running || this.#transition || this.#stopping) throw Error("请先停止 Runtime 与隧道，再安装或更新 ngrok");
    return this.#exclusive(async () => {
      if (this.#failureCleanup) await this.#failureCleanup;
      const status = await this.#ngrok.installOrUpdate();
      this.#provider = undefined;
      this.#logger.log("info", "ngrok component ready", { version: status.version });
      return status;
    });
  }
  readonly #oauthClients: RegisteredClientStore;
  readonly #oauthTokens: OAuthTokenStore;

  async cloudflaredStatus() {
    return { ...await this.#cloudflared.status(this.#cloudflaredCustomExecutable()),
      runtimeBusy: Boolean(this.#running || this.#transition || this.#stopping) };
  }
  async checkCloudflaredUpdate() {
    await this.#cloudflared.check(this.#cloudflaredCustomExecutable());
    return this.cloudflaredStatus();
  }
  async updateCloudflared(version: string) {
    // Reject immediately instead of letting an update silently run after a queued Start/Stop.
    if (this.#running || this.#transition || this.#stopping) throw new Error("请先停止 Runtime 与隧道，再更新 cloudflared");
    return this.#exclusive(async () => {
      if (this.#failureCleanup) await this.#failureCleanup;
      const status = await this.#cloudflared.install(version, this.#cloudflaredCustomExecutable());
      // Providers capture their executable at construction; rebuild on the next Start.
      this.#provider = undefined;
      this.#logger.log("info", "cloudflared updated", { version: status.version });
      return status;
    });
  }
  #cloudflaredCustomExecutable(): string {
    return this.#config.network.provider === "cloudflare" ? this.#config.network.options.executable ?? "" : "";
  }
  async computerUseBrowserExtensionStatus(browser: unknown) { return getBrowserExtensionStatus(this.#config.workspace, extensionBrowser(browser)); }
  async prepareComputerUseBrowserExtension(browser: unknown) {
    return this.#exclusive(async()=>{this.#assertBuiltinEditable();if(this.#failureCleanup)await this.#failureCleanup;return prepareHostedBrowserExtension(this.#config.workspace,extensionBrowser(browser));});
  }
  computerUseConnection(): McpConnectionConfig {
    return computerUseConnection(this.#config.workspace, true, "read-only", this.#config.computerUse);
  }
  #computerPermission: ComputerUsePermissionStatus | null = null;
  #computerPermissionCheckedAt = 0;
  #computerPermissionError = "";
  #stream: ComputerStreamHost | undefined;
  #visibleStream() {
    const chat = this.#chatHost;
    const local = chat ? chat.#stream : undefined;
    const view = local?.snapshot(false);
    if (view && !["closed", "scope_invalidated", "emergency_stopped"].includes(view.state)) return local;
    return this.#stream?.snapshot(false) ? this.#stream : local ?? this.#stream;
  }
  computerStreamStatus(preview: boolean, after?: string) {
    return this.#visibleStream()?.nextFrame(preview, after) ?? null;
  }
  async computerStreamTargets() {
    const stream = this.#visibleStream();
    if (!stream) throw new Error("Computer Use unavailable");
    return stream.targets();
  }
  async computerStreamCommand(command: unknown) {
    const stream = this.#visibleStream();
    if (!stream) throw new Error("Computer Use unavailable");
    await stream.command(command);
  }

  computerUseStatus(): BuiltinComputerUseStatus {
    const supported = process.platform === "darwin" || process.platform === "win32" || (process.platform === "linux" && process.arch === "x64");
    let helperPath = "";
    try { if (supported) helperPath = computerUseHelperPath(); } catch { /* Unsupported CPU. */ }
    const conflict = parseExtensions(this.#config.extensions).mcp.some(connection => connection.id === "computer_use");
    const mode = this.#config.computerUse?.mode ?? (this.#config.computerUse?.allowActions === false ? "read-only" : "full");
    return { enabled: this.#config.computerUse?.enabled ?? false, mode, allowActions: mode === "full",
      supported: supported && Boolean(helperPath), available: Boolean(helperPath && existsSync(helperPath)),
      platform: supported ? desktopPlatform().name : process.platform, helperPath,
      running: this.#running, connected: this.#pluginsActive && this.#mcpHealth.get("computer_use")?.status === "connected",
      permission: this.#computerPermission, checkedAt: this.#computerPermissionCheckedAt,
      error: this.#computerPermissionError, conflict, ...(this.#config.computerUse?.browser ? {browser: this.#config.computerUse.browser} : {}) };
  }
  async setComputerUseEnabled(enabled: boolean, requestedMode?: ComputerUseMode): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertBuiltinEditable();
      if (this.#failureCleanup) await this.#failureCleanup;
      const status = this.computerUseStatus();
      if (enabled && (!status.supported || !status.available)) throw new Error("Computer Use native helper unavailable; install a complete macOS, Windows or Linux X11 desktop build");
      if (enabled && status.conflict) throw new Error("Rename the custom MCP ID computer_use before enabling the built-in plugin");
      const mode = requestedMode ?? status.mode;
      if (!this.#running && this.#localPluginsActive) await this.#unloadHost();
      // Saving a builtin must not validate/start an unfinished Tunnel configuration.
      await this.#saveExtensions(parseExtensions(this.#config.extensions), { ...this.#config.computerUse, enabled, mode, allowActions: mode === "full" });
      this.#computerPermission = null; this.#computerPermissionCheckedAt = 0; this.#computerPermissionError = "";
    });
  }
  async configureComputerUseBrowser(value: unknown): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertBuiltinEditable();
      if (this.#failureCleanup) await this.#failureCleanup;
      const browser = value === null ? undefined : parseComputerUseBrowser(value);
      if (browser?.mode === "managed" || browser?.mode === "extension") computerUseBrowserDataDirectory(this.#config.workspace);
      const { browser: _previous, ...configuration } = this.#config.computerUse ?? {enabled: false, allowActions: true};
      if (!this.#running && this.#localPluginsActive) await this.#unloadHost();
      // Parse and persist only: no browser connection, profile discovery,
      // download, permission prompt or Runtime/Tunnel startup on Save.
      await this.#saveExtensions(parseExtensions(this.#config.extensions), {...configuration, ...(browser ? {browser} : {})});
    });
  }
  async checkComputerUsePermissions(request = false): Promise<BuiltinComputerUseStatus> {
    return this.#exclusive(() => this.#checkComputerUsePermissions(request));
  }
  async #checkComputerUsePermissions(request: boolean): Promise<BuiltinComputerUseStatus> {
    const status = this.computerUseStatus();
    if (status.mode === "browser-only") throw new Error("Desktop access disabled in browser-only mode");
    if (!status.enabled) throw new Error("Enable Computer Use before checking its system permission");
    if (!status.supported || !status.available) throw new Error("Computer Use native helper unavailable");
    if (request && (!status.allowActions || status.platform !== "macos")) throw new Error("Explicit Accessibility requests require enabled macOS control");
    const desktop = new DesktopProxy(desktopPlatform(), computerUseHelperPath());
    try {
      // Check only the fixed helper's trust/desktop status; never read app contents.
      const result = await desktop.permissions(request) as Record<string, unknown>;
      this.#computerPermission = computerPermissionSnapshot(result,status.platform as "macos" | "windows" | "linux",status.helperPath,"probe");
      this.#computerPermissionCheckedAt = Date.now(); this.#computerPermissionError = "";
      if (this.#computerPermission.accessibility && this.#computerPermission.screenRecording) {
        await this.#stream?.permissionsRestored();
        if (this.#chatHost) await this.#chatHost.#stream?.permissionsRestored();
      }
      return this.computerUseStatus();
    } catch (error) {
      this.#computerPermission = null; this.#computerPermissionCheckedAt = Date.now();
      this.#computerPermissionError = error instanceof Error ? error.message : String(error);
      throw error;
    } finally { await desktop.close(); }
  }
  #config: DaemonConfig;
  readonly #logger: PluginLogger;
  readonly approval: ApprovalPolicy;
  #registry: PluginRegistry;
  #host: PiBodyHost | undefined;
  #service: McpHttpService | undefined;
  #provider: NetworkProvider | undefined;
  #network: NetworkProviderResult | undefined;
  #networkHealth: NetworkHealthMonitor | undefined;
  #running = false;
  #localPluginsActive = false;
  #stopGeneration = 0;

  get #pluginsActive(): boolean {
    return Boolean(this.#host && !this.#stopping && (this.#running || this.#localPluginsActive));
  }
  #stopping: Promise<void> | undefined;
  #startingAbort: AbortController | undefined;
  #testingMcp: McpConnection | undefined;
  #transition: Promise<void> | undefined;
  #failureCleanup: Promise<void> | undefined;
  #exitReason = "";
  #networkWarning = "";
  readonly #mcpAuth: McpAuthStore;
  readonly #mcpDraftAuth = new Map<string,McpAuthStore>();
  readonly #mcpControllers = new Map<string, McpExtensionController>();
  readonly #mcpCatalogs = new Map<string, readonly string[]>();
  readonly #capabilityTools: McpCatalogStore;
  readonly #pausedMcp = new Set<string>();
  readonly #mcpHealth = new Map<string, { status: string; message: string; discoveredAt: number; toolCount?: number }>();
  #skills: readonly LoadedSkill[] = [];
  #projectMemoryRoot: string | undefined;
  #projectMemoryTools: readonly AgentTool[] = [];

  #chatHost?: RuntimeSupervisor;
  readonly #chatDirectory?: string;
  readonly #runtimeRunning: () => boolean;
  #runtimeReviewer?: (selection: {provider: string; model: string}) => ApprovalReviewer;

  setApprovalReviewerFactory(factory: (selection: {provider: string; model: string}) => ApprovalReviewer) {
    if (this.#chatDirectory) throw new Error("Chat uses its current model for approval review");
    this.#runtimeReviewer = factory;
  }

  #configuredReviewer(): ApprovalReviewer | undefined {
    const selection = this.#config.approvalReviewer;
    return !this.#chatDirectory && selection ? this.#runtimeReviewer?.(selection) : undefined;
  }

  /** Same Pi factories and plugin settings, distinct workspace-bound tools,
   * approval grants, child processes and shutdown lifetime. */
  createChatHost(directory: string) {
    if (this.#chatDirectory || this.#chatHost) throw new Error("Chat host already configured");
    let preferences;
    try {
      preferences = loadChatPreferences(directory, this.workspace);
    } catch {
      // A damaged or read-only Chat profile must not block Runtime or silently
      // give Chat access to a different project.
      this.#logger.log("warn", "Chat settings unavailable. Select the chat workspace again.");
      preferences = { workspace: "", permissionMode: "safe" } as const;
    }
    const config = { ...this.#config, ...preferences };
    const host = new RuntimeSupervisor(config, this.#logger, { owner: this, directory });
    this.#chatHost = host;
    return host as Pick<RuntimeSupervisor, "approval" | "workspace" | "setWorkspace" | "setPermissionMode"
      | "piToolScope" | "chatPluginStatus" | "ensureLocalPlugins" | "stopLocalPlugins" | "computerUseStatus">;
  }

  async #syncChatPlugins(force = false) {
    const chat = this.#chatHost;
    if (!chat) return;
    const { extensions, plugins, computerUse, disabledProjectMemory } = this.#config;
    await chat.#exclusive(async () => {
      const current = chat.#config;
      if (!force && current.extensions === extensions && current.plugins === plugins &&
          current.computerUse === computerUse && current.disabledProjectMemory === disabledProjectMemory) return;
      await chat.#unloadHost();
      chat.#config = { ...this.#config, workspace: current.workspace, permissionMode: current.permissionMode };
      const enabled = new Set(parseExtensions(extensions).mcp.filter(item => item.enabled).map(item => item.id));
      for (const id of chat.#pausedMcp) if (!enabled.has(id)) chat.#pausedMcp.delete(id);
    });
  }

  constructor(config: DaemonConfig, logger: PluginLogger, local?: { owner: RuntimeSupervisor; directory: string }) {
    const owner = local?.owner;
    this.#runtimeRunning = () => owner ? owner.#running : this.#running;
    if (local) this.#chatDirectory = local.directory;
    this.#cloudflared = owner ? owner.#cloudflared : new CloudflaredUpdater(config.configFile);
    this.#ngrok = owner ? owner.#ngrok : new NgrokComponent(config.configFile);
    this.#frpc = owner ? owner.#frpc : new FrpcComponent(config.configFile);
    this.#oauthClients = owner ? owner.#oauthClients : new RegisteredClientStore(config.configFile + ".oauth-clients.json");
    this.#oauthTokens = owner ? owner.#oauthTokens : new OAuthTokenStore(config.configFile + ".oauth-tokens.json");
    if (!owner && config.oauthPassword) this.#oauthTokens.bindPassword(config.oauthPassword);
    const builtin = builtinComputerUseConfiguration(config.computerUse, parseExtensions(config.extensions));
    this.#config = owner ? config : { ...config, computerUse: builtin.configuration, extensions: builtin.extensions };
    this.#logger = logger;
    this.#capabilityTools = owner ? owner.#capabilityTools : new McpCatalogStore(`${config.configFile}.mcp-catalog.json`,message=>logger.log("warn",message));
    this.#pruneMcpCatalog();
    this.#mcpAuth = owner ? owner.#mcpAuth : new McpAuthStore(`${config.configFile}.mcp-credentials.json`, config.rememberSecrets);
    this.approval = new ApprovalPolicy(config.permissionMode, 120_000, (event) => {
      const level = event.outcome === "queued" || event.outcome === "allowed" ? "info" : "warn";
      this.#logger.log(level, `Tool approval: ${event.outcome}`, { ...event });
    });
    // Do not construct providers or bind MCP while loading an unfinished config.
    this.#registry = this.#createRegistry(config);
  }

  listOAuthClients() {
    const active = this.#oauthTokens.countActiveByClient();
    return this.#oauthClients.list().map((client) => ({
      ...client,
      active_sessions: active.get(client.client_id) ?? 0,
    }));
  }
  removeOAuthClient(id: string) {
    return this.#exclusive(async () => {
      if (this.#running || this.#stopping || this.#failureCleanup) throw new Error("Stop Runtime before changing OAuth clients");
      this.#oauthClients.remove(id);
      this.#oauthTokens.revokeClient(id);
    });
  }
  pruneOAuthClients() {
    return this.#exclusive(async () => {
      if (this.#running || this.#stopping || this.#failureCleanup) throw new Error("Stop Runtime before changing OAuth clients");
      const removed = this.#oauthClients.pruneInactiveDuplicates(this.#oauthTokens.activeClientIds());
      for (const id of removed) this.#oauthTokens.revokeClient(id);
      if (removed.length) this.#logger.log("info", "Pruned duplicate OAuth clients", { count: removed.length });
      return removed.length;
    });
  }

  get workspace(): string { return this.#config.workspace; }

  /** Pin tool resolution to one workspace and registry across asynchronous approvals. */
  piToolScope(workspace: string, reviewer?: ApprovalReviewer) {
    const registry = this.#registry;
    const host = this.#host;
    const isCurrent = () => !this.#stopping && this.#host === host && this.#registry === registry && workspace === this.workspace;
    if (!isCurrent()) throw new Error("对话已变更，请重新打开。");
    return {
      registry,
      gate: {
        authorize: (name: string, args: Readonly<Record<string, unknown>>, context?: ToolExecutionContext, signal?: AbortSignal) =>
          this.authorizeTool(registry, name, args, context, signal, reviewer),
      },
      isCurrent,
      capabilities: () => this.#capabilityCatalog(),
      pluginsActive: this.#pluginsActive,
    };
  }

  chatPluginStatus(): ChatPluginStatus {
    const extensions = parseExtensions(this.#config.extensions);
    const active = this.#pluginsActive;
    const computerUseEnabled = this.#config.computerUse?.enabled ?? false;
    const computerUseConnected = active && this.#mcpHealth.get("computer_use")?.status === "connected";
    const shellEnabled = this.#config.plugins.shell;
    const catalog = this.#capabilityCatalog();

    // Discovery is side-effect free. Opening Chat can list enabled plugins
    // without executing stdio commands or starting any public network service.
    const plugins: ChatPluginItem[] = [{
      id: "computer", kind: "computer", name: "Computer", mention: "Computer",
      aliases: ["电脑", "computer", "computer-use", "computer_use", "浏览器", "browser"],
      description: "操控电脑窗口、截图与浏览器网页",
      enabled: computerUseEnabled,
      available: computerUseConnected,
      canLoad: !active && computerUseEnabled,
      status: computerUseConnected ? "started" : "stopped",
    }];
    for (const entry of catalog) {
      if (entry.kind !== "mcp" || entry.source_id === "computer_use") continue;
      plugins.push({
        id: entry.id, kind: "mcp", name: entry.name, mention: entry.source_id,
        aliases: [entry.name, entry.source_id], description: entry.description,
        enabled: entry.status !== "disabled",
        available: entry.available,
        canLoad: (!active && entry.status === "stopped") || (entry.status === "idle" && entry.can_connect === true),
        status: entry.available ? "started" : "stopped",
      });
    }

    const skills = this.#skills;
    const skillsAvailable = active && Boolean(this.#registry.getTool("skills_read"));
    for (const skill of skills) {
      if (skill.disableModelInvocation) continue;
      plugins.push({
        id: `skill:${encodeURIComponent(skill.name)}`, kind: "skill", name: skill.name,
        mention: skill.name, aliases: [skill.name], description: skill.description.slice(0, 1024),
        enabled: true, available: skillsAvailable, canLoad: false,
        status: skillsAvailable ? "started" : "stopped",
      });
    }

    return {
      runtimeRunning: this.#runtimeRunning(),
      pluginsActive: active,
      permissionMode: this.#config.permissionMode,
      toolCount: this.#registry.listTools().length,
      pluginCount: plugins.filter(item => item.available || item.canLoad).length,
      plugins,
      shellEnabled,
      computerUseEnabled,
      computerUseConnected,
      mcpEnabledCount: extensions.mcp.filter(item => item.enabled).length,
      skillCount: plugins.filter(item => item.kind === "skill").length,
    };
  }

  capabilitySummary(): readonly CapabilityEntry[] {
    return this.#capabilityCatalog();
  }

  async authorizeTool(
    registry: PluginRegistry,
    name: string,
    args: Readonly<Record<string, unknown>>,
    context?: ToolExecutionContext,
    signal?: AbortSignal,
    reviewer?: ApprovalReviewer,
  ): Promise<void> {
    reviewer ??= this.#configuredReviewer();
    if (registry.ownerOf(name) === PROJECT_MEMORY.owner
      && (name === PROJECT_MEMORY.search || name === PROJECT_MEMORY.record || name === PROJECT_MEMORY.save)) {
      signal?.throwIfAborted();
      if (context?.subjectId === "faber-local") {
        if (!this.#pluginsActive) throw new Error("Project memory is unavailable while plugins are inactive");
        return;
      }
      if (!context || context.authentication === "anonymous") throw new Error("Project memory requires an authenticated MCP session");
      if (!this.#running || this.#stopping) throw new Error("Project memory is unavailable while Runtime is stopped");
      return;
    }
    if (registry.ownerOf(name) === "mcp:computer_use") {
      if (!this.#stream) throw new Error("Computer Use unavailable");
      await this.approval.authorize(name, args, context, signal, this.#stream.permission(name, args), reviewer);
      return;
    }
    await this.approval.authorize(name, args, context, signal, undefined, reviewer);
  }

  async ensureLocalPlugins(): Promise<void> {
    const generation = this.#stopGeneration;
    return this.#exclusive(async () => {
      if (this.#stopping || generation !== this.#stopGeneration) throw new Error("Runtime 正在停止，请稍候再试。");
      if (this.#failureCleanup) await this.#failureCleanup;
      if (this.#stopping || generation !== this.#stopGeneration) throw new Error("Runtime 正在停止，请稍候再试。");
      if (this.#running || this.#localPluginsActive) return;
      const startup = new AbortController();
      this.#startingAbort = startup;
      try {
        const workspace = await stat(this.#config.workspace).catch(() => undefined);
        if (!workspace?.isDirectory()) throw new Error(`Workspace is not a directory: ${this.#config.workspace}`);
        const projectData = await prepareProjectData(this.#config.workspace);
        startup.signal.throwIfAborted();
        await this.#loadHost(projectData, startup.signal);
        startup.signal.throwIfAborted();
        this.#localPluginsActive = true;
        this.#logger.log("info", "Local plugin host ready", {
          workspace: this.#config.workspace,
          toolCount: this.#registry.listTools().length,
        });
      } catch (error) {
        await this.#unloadHost();
        throw error;
      } finally {
        if (this.#startingAbort === startup) this.#startingAbort = undefined;
      }
    });
  }

  async stopLocalPlugins(): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#running) return;
      if (!this.#localPluginsActive && !this.#host) return;
      await this.#unloadHost();
      this.#logger.log("info", "Local plugin host stopped");
    });
  }

  snapshot(): RuntimeSnapshot {
    const chat = this.#chatHost;
    const pi = !this.#running && !this.#host && chat && chat.#pluginsActive ? chat : this;
    return {
      runtimeId: "default",
      name: this.#config.name,
      workspace: this.#config.workspace,
      host: this.#config.host,
      port: this.#config.port,
      running: this.#running,
      stopping: Boolean(this.#stopping),
      publicMcpUrl: this.#running && !this.#stopping && !this.#networkWarning ? (this.#network?.publicMcpUrl ?? "") : "",
      networkWarning: this.#networkWarning,
      urlMode: this.#network?.modeLabel ?? "Local",
      exitReason: this.#exitReason,
      networkProvider: this.#config.network.provider,
      configuredPublicUrl: this.#config.network.publicUrl ?? "",
      networkOptions: this.#config.network.options,
      enableShell: this.#config.plugins.shell,
      oauthEnabled: Boolean(this.#config.oauthPassword),
      rememberSecrets: this.#config.rememberSecrets,
      projectMemoryEnabled: this.#projectMemoryEnabled(),
      permissionMode: this.#config.permissionMode,
      approvalReviewer: this.#config.approvalReviewer ?? null,
      pluginIds: ["workspace", "shell"],
      extensions: parseExtensions(this.#config.extensions),
      skills: pi.#skills.map(({ filePath: _path, canonical: _canonical, ...skill }) => skill),
      extensionHostActive: Boolean(pi.#host),
      mcpStatus: Object.fromEntries(parseExtensions(pi.#config.extensions).mcp.map(connection => {
        const authentication = (this.#mcpDraftAuth.get(connection.id) ?? this.#mcpAuth).summary(connection);
        const health = pi.#mcpHealth.get(connection.id) ?? { status: "stopped", message: "", discoveredAt: 0 };
        return [connection.id, { ...authentication, ...health, toolCount: pi.#pluginsActive ? pi.#registry.serviceTools(connection.id).length : health.toolCount ?? 0, message: authentication.message || health.message }];
      })),
      tools: pi.#registry.listTools().map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.parameters as Readonly<Record<string, unknown>>,
        pluginId: pi.#registry.ownerOf(tool.name) ?? "unknown",
      })),
    };
  }

  #capabilityIdentity(config: McpConnectionConfig): string {
    return createHash("sha256").update(JSON.stringify([config.transport,config.url,config.command,config.args,config.envRefs,config.headers,config.auth,config.credentialRef,config.apiKeyHeader,config.oauthClientId])).digest("hex");
  }
  #pruneMcpCatalog(): void {
    this.#capabilityTools.prune(new Map(parseExtensions(this.#config.extensions).mcp.map(config=>[config.id,this.#capabilityIdentity(config)])));
  }
  #capabilityCatalog(): readonly CapabilityEntry[] {
    const liveTools=this.#registry.listTools();
    const active=this.#pluginsActive;
    const entries: CapabilityEntry[]=[];
    const addMcp=(id: string,name: string,enabled: boolean,cached: {tools:readonly CapabilityTool[];discoveredAt:number}|undefined,identity: string,oauth = "not_required",fallback = "",startup: "on_start"|"on_demand" = "on_start") => {
      const health=this.#mcpHealth.get(id);
      const status=!enabled ? "disabled" : oauth === "pending" ? "authorizing" : !["not_required","authorized"].includes(oauth) ? "requires_auth"
        : this.#pausedMcp.has(id) ? "paused" : !active ? "stopped" : health?.status ?? (startup === "on_demand" ? "idle" : "stopped");
      const available=enabled && active && status === "connected";
      const current=(id==="computer_use" ? liveTools.filter(tool=>this.#registry.ownerOf(tool.name)==="mcp:computer_use") : this.#registry.serviceTools(id)).map(tool=>({name:tool.name,description:tool.description.slice(0,1024),
        schema_revision:createHash("sha256").update(JSON.stringify(tool.parameters)).digest("hex")}));
      const tools=available ? current : cached?.tools ?? [];
      entries.push({id:`mcp:${id}`,kind:"mcp",name,source_id:id,status,available,identity_revision:identity,startup,can_connect:enabled && active && !this.#pausedMcp.has(id) && id!=="computer_use" && ["not_required","authorized"].includes(oauth),
        description:fallback || tools.map(tool=>tool.description).filter(Boolean).slice(0,2).join("; ").slice(0,1024) || "Configured MCP service; no tool descriptions discovered yet.",
        metadata_source:available ? "live" : cached ? "cached" : "configuration",tools,discovered_at:health?.discoveredAt || cached?.discoveredAt || 0});
    };
    for (const config of parseExtensions(this.#config.extensions).mcp) {
      const cached=this.#capabilityTools.get(config.id);
      addMcp(config.id,config.name,config.enabled,cached?.identity===this.#capabilityIdentity(config) ? cached : undefined,
        this.#capabilityIdentity(config),config.auth === "oauth" ? this.#mcpAuth.summary(config).oauth : "not_required",config.description ?? "",config.startup);
    }
    if (!parseExtensions(this.#config.extensions).mcp.some(config=>config.id === "computer_use")) {
      addMcp("computer_use","Computer Use",this.#config.computerUse?.enabled ?? false,this.#capabilityTools.get("computer_use"),createHash("sha256").update(JSON.stringify(this.#config.computerUse ?? {})).digest("hex"),"not_required",
        "电脑交互、窗口、截图和浏览器操作工具。Desktop, window, screenshot and browser automation.");
    }
    for (const skill of this.#skills) {
      if (skill.disableModelInvocation) continue;
      const available=active && Boolean(this.#registry.getTool("skills_read"));
      entries.push({id:`skill:${encodeURIComponent(skill.id)}`,kind:"skill",name:skill.name,description:skill.description.slice(0,1024),
        source_id:skill.id,identity_revision:createHash("sha256").update(skill.filePath).digest("hex"),status:available ? "available" : "stopped",available,metadata_source:"loaded",tools:[],discovered_at:0});
    }
    return entries;
  }
  searchCapabilities(value: unknown = {}) { return searchCapabilityEntries(this.#capabilityCatalog(),value); }

  async #loadHost(projectData: Awaited<ReturnType<typeof prepareProjectData>>, signal: AbortSignal): Promise<void> {
    const context = { workspace: this.#config.workspace, logger: this.#logger };
    const extensions = parseExtensions(this.#config.extensions);
    const builtin = this.computerUseStatus();
    if (builtin.enabled && builtin.conflict) throw new Error("Custom MCP ID computer_use conflicts with the built-in plugin");
    if (builtin.enabled && builtin.mode !== "browser-only") await this.#checkComputerUsePermissions(false); // Never prompt on Start.
    signal.throwIfAborted();
    if (builtin.enabled) {
      this.#stream = new ComputerStreamHost((name, args, callSignal) => {
        const controller = this.#mcpControllers.get("computer_use");
        if (!controller) throw new Error("Computer Use disconnected");
        return controller.call(name, args, callSignal);
      }, () => builtin.allowActions && this.#pluginsActive && this.#mcpHealth.get("computer_use")?.status === "connected",
      () => this.approval.resetComputer(), builtin.mode, createDisplayCapture);
    }
    this.#skills = loadSkillCatalog(extensions.skills, this.#config.workspace);
    const connections = builtin.enabled ? [computerUseConnection(this.#config.workspace, true, builtin.mode, this.#config.computerUse)] : [];
    this.#projectMemoryRoot = this.#projectMemoryEnabled() ? projectData.root : undefined;
    const plugins = [createWorkspacePlugin(() => this.#config.workspace), createCapabilitiesPlugin(() => this.#capabilityCatalog(), () =>
      this.#pluginsActive && this.#registry.ownerOf(PROJECT_MEMORY.search) === PROJECT_MEMORY.owner
      && this.#registry.ownerOf(PROJECT_MEMORY.record) === PROJECT_MEMORY.owner
      && this.#registry.ownerOf(PROJECT_MEMORY.save) === PROJECT_MEMORY.owner), this.#managementPlugin(),
      createProjectMemoryPlugin(() => this.#projectMemoryRoot),
      ...(this.#config.plugins.shell ? [createShellPlugin(() => this.#config.workspace)] : [])];
    this.#host = await PiBodyHost.create(context, projectData.pi, [
      ...plugins.map((plugin) => ({ name: plugin.id, factory: createPiBodyExtension([plugin], context) })),
      ...connections.filter((connection) => connection.enabled).map((connection) => ({
        name: `mcp:${connection.id}`, factory: createMcpExtension(connection, this.#mcpOptions(connection), names => {
          this.#mcpCatalogs.set(connection.id, names);
          this.#host?.refreshTools(`mcp:${connection.id}`, names);
        }, controller => this.#mcpControllers.set(connection.id, controller)),
      })),
      { name: "skills", factory: createSkillsExtension(() => this.#skills) },
    ]);
    for (const [id, names] of this.#mcpCatalogs) this.#host.refreshTools(`mcp:${id}`, names);
    await this.#registry.dispose();
    this.#registry = this.#host.registry;
    await Promise.all(extensions.mcp.filter(config => config.enabled).map(config => this.#reloadMcp(config.id, config)));
    signal.throwIfAborted();
    this.#projectMemoryTools = this.#registry.listPlugins().find((loaded) => loaded.plugin.id === PROJECT_MEMORY.owner)?.tools ?? [];
    if (!this.#projectMemoryRoot) this.#registry.replaceTools(PROJECT_MEMORY.owner, []);
    this.#registry.subscribe(() => {
      this.approval.resetSession();
      void this.#stream?.stopVideo();
    });
  }

  async start(): Promise<void> {
    if (this.#chatDirectory) throw new Error("Chat cannot start a public service");
    const generation = this.#stopGeneration;
    return this.#exclusive(async () => {
      if (generation !== this.#stopGeneration) throw new DOMException("Runtime start cancelled", "AbortError");
      if (this.#failureCleanup) await this.#failureCleanup;
      if (generation !== this.#stopGeneration) throw new DOMException("Runtime start cancelled", "AbortError");
      if (this.#running) return;
      if (this.#localPluginsActive || this.#host) await this.#unloadHost();
      this.#exitReason = "";
      this.#networkWarning = "";
      const startup = new AbortController(); this.#startingAbort = startup;
      let startupStage = "配置检查";
      try {
        const workspace = await stat(this.#config.workspace).catch(() => undefined);
        if (!workspace?.isDirectory()) throw new Error(`Workspace is not a directory: ${this.#config.workspace}`);
        this.#assertSecuredExposure();
        startupStage = "准备项目数据目录";
        startup.signal.throwIfAborted();
        const projectData = await prepareProjectData(this.#config.workspace);
        startup.signal.throwIfAborted();
        startupStage = "隧道程序检查";
        if (this.#config.network.provider === "cloudflare") {
          await this.#cloudflared.refresh();
          this.#provider = undefined;
        }
        if (["ngrok", "frp", "tailscale"].includes(this.#config.network.provider)) this.#provider = undefined;
        const preview = this.#service ?? this.#createService(this.#config, this.#registry);
        const provider = this.#provider ?? this.#createProvider(this.#config, preview);
        this.#provider = provider;
        await provider.preflight?.();
        startup.signal.throwIfAborted();
        startupStage = "加载 MCP 工具";
        await this.#loadHost(projectData, startup.signal);
        const service = this.#createService(this.#config, this.#registry);
        this.#service = service;
        startup.signal.throwIfAborted();
        if (this.#config.network.publicUrl) service.setPublicBaseUrl(normalizeBaseUrl(this.#config.network.publicUrl));
        startupStage = "启动本地 MCP 服务";
        await service.start();
        startup.signal.throwIfAborted();
        let startingFailure: Error | undefined;
        let starting = true;
        startupStage = "建立公网隧道";
        this.#network = await provider.start({
          signal: startup.signal,
          localBaseUrl: service.localBaseUrl,
          logger: this.#logger,
          onUnexpectedExit: (error) => {
            if (starting) { startingFailure = error; startup.abort(error); }
            else this.#handleNetworkFailure(error);
          },
        });
        startup.signal.throwIfAborted();
        if (startingFailure) throw startingFailure;
        service.setPublicBaseUrl(this.#network.publicBaseUrl);
        startupStage = "验证公网服务";
        try { await waitForPublicService(this.#network.publicBaseUrl, service.instanceId, startup.signal); }
        catch (error) { throw startingFailure ?? error; }
        if (startingFailure) throw startingFailure;
        startup.signal.throwIfAborted();
        const publicBaseUrl = this.#network.publicBaseUrl;
        this.#networkHealth = new NetworkHealthMonitor(signal => probePublicService(publicBaseUrl, service.instanceId, signal), () => {}, 30000, {
          keepRunningOnFailure: true,
          onProbeResult: ({ ok, failures, error }) => {
            if (!this.#running) return;
            if (ok) {
              if (this.#networkWarning) this.#logger.log("info", "Public MCP route recovered; Runtime remained running");
              this.#networkWarning = "";
              return;
            }
            const code = error instanceof PublicRouteError ? error.code : "unknown";
            if (failures <= 3 || failures % 20 === 0) this.#logger.log(failures >= 3 ? "warn" : "debug", "Public MCP health probe failed", { failures, code, message: error?.message });
            if (failures >= 3) this.#networkWarning = `公网探活连续失败，本地 Runtime 和 Tunnel 保持运行，正在等待恢复。${error?.message ?? ""}`;
          },
        });
        this.#networkHealth.start();
        this.#running = true;
        starting = false;
        this.#logger.log("info", "Pi body ready", {
          workspace: this.#config.workspace,
          projectDataDirectory: projectData.root,
          mcpUrl: this.#network.publicMcpUrl,
          network: this.#network.modeLabel,
          oauth: Boolean(this.#config.oauthPassword),
          approvalMode: this.#config.permissionMode,
        });
      } catch (error) {
        await this.#networkHealth?.stop(); this.#networkHealth = undefined;
        await this.#provider?.stop().catch((stopError) => {
          this.#logger.log("warn", "Tunnel cleanup after failed start failed", { error: String(stopError) });
        });
        await this.#unloadHost();
        await this.#service?.stop().catch(() => undefined);
        this.#provider = undefined;
        this.#service = undefined;
        this.#network = undefined;
        this.#running = false;
        if (error instanceof Error && error.name === "AbortError") throw error;
        const detail = error && typeof error === "object" && "code" in error && error.code === "EADDRINUSE"
          ? `本地 MCP 端口 ${this.#config.port} 已被占用。请停止占用该端口的服务，或在 Runtime 设置中选择其他端口。`
          : error instanceof Error ? error.message : String(error);
        const failure = new Error(`启动失败 · ${startupStage}\n${detail}`, { cause: error });
        this.#exitReason = failure.message;
        this.#logger.log("error", "Runtime startup failed", {
          stage: startupStage,
          ...(["建立公网隧道", "验证公网服务"].includes(startupStage) ? { message: detail } : {}),
        });
        throw failure;
      } finally { if (this.#startingAbort === startup) this.#startingAbort = undefined; }
    });
  }

  stop(): Promise<void> {
    if (this.#stopping) return this.#stopping;
    const work = this.#stop(); this.#stopping = work;
    void work.finally(() => { if (this.#stopping === work) this.#stopping = undefined; }).catch(() => {});
    return work;
  }

  async #traceStop(stage: string, task: Promise<unknown> | undefined): Promise<void> {
    const started = performance.now();
    const waiting = setTimeout(() => this.#logger.log("warn", "Runtime Stop waiting for cleanup", {
      stage, elapsedMs: Math.round(performance.now() - started),
    }), 1500);
    try { await task; }
    finally {
      clearTimeout(waiting);
      this.#logger.log("debug", "Runtime Stop cleanup settled", { stage, elapsedMs: Math.round(performance.now() - started) });
    }
  }

  async #stop(): Promise<void> {
    const requested = performance.now();
    this.#logger.log("info", "Runtime Stop requested");
    // Stop must interrupt a hanging MCP handshake before waiting for the serial
    // lifecycle queue; desktop exit cannot leave an initializing npx tree alive.
    this.#stopGeneration++;
    this.#mcpAuth.cancelPending();
    for (const store of this.#mcpDraftAuth.values()) store.cancelPending();
    this.#startingAbort?.abort();
    this.#host?.cancel();
    this.approval.resetSession();
    const healthCleanup = this.#traceStop("network_health", this.#networkHealth?.stop()); this.#networkHealth = undefined;
    // Sever ingress and owned processes before waiting for lifecycle cleanup.
    const earlyCleanup = Promise.allSettled([
      this.#traceStop("mcp_ingress", this.#service?.stop()),
      this.#traceStop("tunnel", this.#provider?.stop(true).catch((error) => this.#logger.log("warn", "Tunnel stop failed", { error: String(error) }))),
      this.#traceStop("mcp_connections", this.#closeMcpConnections()),
      this.#traceStop("mcp_connection_test", this.#testingMcp?.close().catch(() => {})),
    ]);
    const queued = setTimeout(() => this.#logger.log("warn", "Runtime Stop waiting for lifecycle queue", {
      elapsedMs: Math.round(performance.now() - requested),
    }), 1500);
    return this.#exclusive(async () => {
      clearTimeout(queued);
      this.#logger.log("debug", "Runtime Stop entered lifecycle queue", { elapsedMs: Math.round(performance.now() - requested) });
      await healthCleanup;
      const results = await earlyCleanup;
      for (const result of results) if (result.status === "rejected") throw result.reason;
      if (this.#failureCleanup) await this.#traceStop("failure_cleanup", this.#failureCleanup);
      this.#mcpAuth.cancelPending();
      for (const store of this.#mcpDraftAuth.values()) store.cancelPending();
      this.#exitReason = "";
      if (!this.#running) {
        if (this.#localPluginsActive || this.#host) await this.#traceStop("extension_host", this.#unloadHost());
        this.approval.resetSession();
        return;
      }
      // A queued configuration/start may have created resources since the
      // immediate stop phase. Close those as well before unloading the host.
      await Promise.all([
        this.#service?.stop(),
        this.#provider?.stop(true).catch((error) => this.#logger.log("warn", "Tunnel stop failed", { error: String(error) })),
      ]);
      await this.#traceStop("extension_host", this.#unloadHost());
      this.#provider = undefined;
      this.#service = undefined;
      this.#running = false;
      this.#network = undefined;
      this.#networkWarning = "";
      this.#logger.log("info", "Pi body stopped", { elapsedMs: Math.round(performance.now() - requested) });
    });
  }

  async configure(update: RuntimeConfigurationUpdate): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#running) throw new Error("Stop the runtime before changing its configuration");
      if (this.#failureCleanup) await this.#failureCleanup;
      if (this.#localPluginsActive || this.#host) await this.#unloadHost();
      const workspace = await stat(update.workspace).catch(() => undefined);
      if (!workspace?.isDirectory()) throw new Error(`Workspace is not a directory: ${update.workspace}`);
      if (!Number.isInteger(update.port) || update.port < 1 || update.port > 65_535) throw new Error(`Invalid MCP port: ${update.port}`);
      if (update.port === this.#config.controlPort) throw new Error("MCP port must differ from the control port");
      const previous = this.#config;
      const mergedOptions = { ...previous.network.options };
      for (const [key, value] of Object.entries(update.network.options)) {
        mergedOptions[key] = value;
      }
      for (const [key, secretUpdate] of Object.entries(update.network.secretUpdates)) {
        const value = applySecretUpdate(mergedOptions[key], secretUpdate);
        if (value === undefined) delete mergedOptions[key];
        else mergedOptions[key] = value;
      }
      delete mergedOptions.outbound_proxy;
      delete mergedOptions.health_route;
      if (update.network.provider === "ngrok") delete mergedOptions.executable;
      const candidate: DaemonConfig = {
        ...previous,
        name: update.name || "Faber Runtime",
        workspace: update.workspace,
        host: update.host,
        port: update.port,
        permissionMode: update.permissionMode,
        approvalReviewer: update.approvalReviewer === undefined ? previous.approvalReviewer : update.approvalReviewer ?? undefined,
        oauthPassword: applySecretUpdate(previous.oauthPassword, update.oauthPassword),
        rememberSecrets: update.rememberSecrets,
        network: {
          provider: update.network.provider,
          publicUrl: update.network.publicUrl || undefined,
          options: mergedOptions,
        },
      };
      await this.#commitConfiguration(candidate);
      this.#oauthTokens.bindPassword(this.#config.oauthPassword);
      this.#logger.log("info", "Runtime configuration saved", {
        workspace: this.#config.workspace,
        network: this.#config.network.provider,
        permissionMode: this.#config.permissionMode,
      });
    });
  }

  async setPluginEnabled(pluginId: string, enabled: boolean): Promise<void> {
    return this.#exclusive(async () => {
      if (pluginId === "workspace" && !enabled) throw new Error("Workspace Tools is required");
      if (pluginId !== "shell") {
        if (pluginId === "workspace") return;
        throw new Error(`Unknown body plugin: ${pluginId}`);
      }
      if (this.#running) throw new Error("Stop the runtime before changing plugins");
      if (this.#failureCleanup) await this.#failureCleanup;
      if (this.#localPluginsActive || this.#host) await this.#unloadHost();
      await this.#commitConfiguration({ ...this.#config, plugins: { ...this.#config.plugins, shell: enabled } });
    });
  }

  #projectMemoryEnabled(workspace = this.#config.workspace): boolean {
    const disabled = this.#config.disabledProjectMemory;
    return !disabled?.length || !disabled.includes(projectMemoryKey(workspace));
  }

  #syncProjectMemoryTools(): void {
    if (!this.#pluginsActive || !this.#projectMemoryTools.length) return;
    this.#registry.replaceTools(PROJECT_MEMORY.owner, this.#projectMemoryRoot ? this.#projectMemoryTools : []);
  }

  async setWorkspace(workspace: string): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#stopping) throw new Error("Wait for Runtime Stop to finish before changing workspace");
      if (this.#failureCleanup) await this.#failureCleanup;
      const trimmed = workspace.trim();
      if (!trimmed) throw new Error("Workspace directory is required");
      const resolved = resolve(trimmed);
      const info = await stat(resolved).catch(() => undefined);
      if (!info?.isDirectory()) throw new Error(`Workspace is not a directory: ${resolved}`);
      if (resolved === this.#config.workspace) return;
      if (this.#chatDirectory) {
        const candidate = { ...this.#config, workspace: resolved };
        saveChatPreferences(this.#chatDirectory, candidate);
        await this.#unloadHost();
        this.#config = candidate;
        return;
      }
      const projectData = this.#pluginsActive ? await prepareProjectData(resolved) : undefined;
      const candidate: DaemonConfig = { ...this.#config, workspace: resolved };
      if (!this.#pluginsActive) {
        await this.#commitConfiguration(candidate);
      } else {
        saveConfig(candidate, candidate.rememberSecrets);
        this.#config = candidate;
        this.#projectMemoryRoot = this.#projectMemoryEnabled(resolved) ? projectData?.root : undefined;
        this.#syncProjectMemoryTools();
        this.approval.resetSession();
        // A running stdio child keeps its original working directory.
        const local = parseExtensions(candidate.extensions).mcp.filter(item => item.enabled && item.transport === "stdio");
        await Promise.all(local.map(item => this.#reloadMcp(item.id, item)));
      }
      this.#logger.log("info", "Workspace updated", { workspace: resolved, hot: this.#pluginsActive });
    });
  }

  async setPermissionMode(mode: ApprovalMode): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#stopping) throw new Error("Wait for Runtime Stop to finish before changing permission mode");
      if (this.#failureCleanup) await this.#failureCleanup;
      if (mode === this.#config.permissionMode) return;
      const candidate: DaemonConfig = { ...this.#config, permissionMode: mode };
      if (this.#chatDirectory) saveChatPreferences(this.#chatDirectory, candidate);
      else saveConfig(candidate, candidate.rememberSecrets);
      this.#config = candidate;
      this.approval.setMode(mode);
      await this.#stream?.stopVideo();
      this.#logger.log("info", "Permission mode updated", { permissionMode: mode, hot: this.#running });
    });
  }

  async setProjectMemoryEnabled(workspace: string, enabled: boolean): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#stopping) throw new Error("Wait for Runtime Stop to finish before changing project memory");
      if (this.#failureCleanup) await this.#failureCleanup;
      if (workspace !== this.#config.workspace) throw new Error("The active project changed; reload its memory setting");
      const disabled = new Set(this.#config.disabledProjectMemory);
      const key = projectMemoryKey(workspace);
      if (enabled) disabled.delete(key);
      else disabled.add(key);
      const candidate = { ...this.#config, disabledProjectMemory: [...disabled] };
      const projectData = this.#pluginsActive && enabled ? await prepareProjectData(workspace) : undefined;
      saveConfig(candidate, candidate.rememberSecrets);
      this.#config = candidate;
      await this.#syncChatPlugins();
      if (this.#pluginsActive) {
        this.#projectMemoryRoot = enabled ? projectData?.root : undefined;
        this.#syncProjectMemoryTools();
      }
    });
  }

  async dispose(): Promise<void> {
    const chat = this.#chatHost;
    if (chat) {
      chat.#startingAbort?.abort();
      await chat.stopLocalPlugins();
      chat.approval.dispose();
      await chat.#registry.dispose();
    }
    await this.stop();
    this.#mcpAuth.close();
    for (const store of this.#mcpDraftAuth.values()) store.close();
    this.#mcpDraftAuth.clear();
    this.approval.dispose();
    await this.#registry.dispose();
  }

  async configureExtensions(value: ExtensionConfiguration): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      if (this.#failureCleanup) await this.#failureCleanup;
      const extensions = parseExtensions(value);
      const builtin = builtinComputerUseConfiguration(undefined, extensions);
      if (builtin.extensions.mcp.some(connection => connection.id === "computer_use")) throw new Error("computer_use is reserved for the built-in plugin; use a different custom MCP ID");
      for (const source of extensions.skills) if (source.enabled) await validateSkillSource(source.path, this.#config.workspace);
      discoverSkillFiles(extensions.skills, this.#config.workspace, true);
      if (this.#running && builtin.extensions.mcp.length !== extensions.mcp.length) throw new Error("Stop Runtime before changing built-in Computer Use");
      // Compatibility for older desktop presets; migrate, do not duplicate a child.
      await this.#saveExtensions(builtin.extensions, builtin.extensions.mcp.length !== extensions.mcp.length ? builtin.configuration : this.#config.computerUse);
    });
  }

  async createSkill(id: string, description: string, instructions: string): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      if (this.#failureCleanup) await this.#failureCleanup;
      const previous = parseExtensions(this.#config.extensions);
      if (previous.skills.some((source) => source.id === id)) throw new Error("Skill ID already exists");
      const path = await createSkillFile(join(dirname(this.#config.configFile), "skills"), id, description, instructions);
      try {
        await validateSkillSource(path, this.#config.workspace);
        await this.#saveExtensions(parseExtensions({ ...previous, skills: [...previous.skills, { id, path, enabled: true }] }));
      } catch (error) { await removeCreatedSkill(path); throw error; }
    });
  }

  async previewSkillImport(path: string, replaceSourceId?: string): Promise<Awaited<ReturnType<typeof previewSkillImport>>> {
    return previewSkillImport(path, this.#config.workspace, parseExtensions(this.#config.extensions).skills, replaceSourceId);
  }
  async importSkills(path: string, selectedPaths: readonly string[], replaceSourceId?: string): Promise<number> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      if (this.#failureCleanup) await this.#failureCleanup;
      const previous = parseExtensions(this.#config.extensions);
      const skills = await planSkillImport(path, selectedPaths, this.#config.workspace, previous.skills, replaceSourceId);
      const extensions = parseExtensions({ ...previous, skills });
      for (const source of skills) if (selectedPaths.includes(source.path)) await validateSkillSource(source.path, this.#config.workspace);
      discoverSkillFiles(extensions.skills, this.#config.workspace, true);
      await this.#saveExtensions(extensions);
      return selectedPaths.length;
    });
  }

  async testMcpConnection(value: McpConnectionConfig, updates: unknown = {}): Promise<{ tools: readonly string[] }> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      const config = parseExtensions({ mcp: [value] }).mcp[0]!;
      if (config.id === "computer_use") throw new Error("computer_use is reserved for the built-in plugin");
      const store=this.#mcpDraftAuth.get(config.id) ?? this.#mcpAuth;
      if (config.auth === "oauth" && store.summary(config).oauth === "pending") throw new Error("Complete or cancel OAuth login before testing");
      const connection = new McpConnection(config, { ...this.#mcpOptions(config), values: store.temporaryValues(config, updates),
        ...(this.#pluginsActive ? { onStatus: () => {}, onTools: () => {} } : {}),
        ...(config.auth === "oauth" ? {authProvider:store.provider(config,undefined,store.temporaryValues(config,updates))} : {}) });
      this.#testingMcp = connection;
      try {
        const tools = (await connection.connect(this.#config.workspace)).map(tool => tool.name);
        if (!this.#pluginsActive) this.#mcpHealth.set(config.id, { status: "tested", message: `连接成功，发现 ${tools.length} 个工具；测试连接已关闭。`, discoveredAt: Date.now(), toolCount: tools.length });
        return { tools };
      } catch (error) {
        if (!this.#pluginsActive) this.#mcpHealth.set(config.id, { status: "test_failed", message: error instanceof Error ? error.message : "Connection test failed", discoveredAt: 0 });
        throw error;
      } finally { await connection.close(); if (this.#testingMcp === connection) this.#testingMcp = undefined; }
    });
  }

  #mcpOptions(config: McpConnectionConfig): McpOptions {
    const stream = config.id === "computer_use" ? this.#stream : undefined;
    return { values: this.#mcpAuth.values(config), ...(this.#startingAbort ? { signal: this.#startingAbort.signal } : {}), ...(config.transport !== "stdio" ? { fetch: this.#mcpAuth.fetchMcp } : {}),
      ...(config.auth === "oauth" ? { authProvider: this.#mcpAuth.provider(config) } : {}),
      ...(stream ? { toolAdapter: stream } : {}),
      ...(config.id === "computer_use" ? { onResult: (name, result) => {
        try {
          const text = result.content.find(part => part.type === "text");
          const raw = text?.type === "text" && text.text.length <= 65536 ? JSON.parse(text.text) as Record<string, unknown> : undefined;
          if (!raw) return;
          if (result.isError) {
            const failure = computerPermissionFailure(this.#computerPermission,raw.error);
            if (failure) { this.#computerPermission = failure.permission; this.#computerPermissionError = failure.error; this.#computerPermissionCheckedAt = Date.now(); }
          } else if (name === "computer_permissions") {
            this.#computerPermission = computerPermissionSnapshot(raw,desktopPlatform().name,computerUseHelperPath(),"runtime");
            this.#computerPermissionCheckedAt = Date.now(); this.#computerPermissionError = "";
          }
        } catch { /* untrusted/malformed tool content is not a permission proof */ }
      } } satisfies Pick<McpOptions,"onResult"> : {}),
      onTools: tools => {
        if (tools.length || this.#mcpHealth.get(config.id)?.status === "connected") this.#capabilityTools.set(config.id,{identity:this.#capabilityIdentity(config),discoveredAt:Date.now(),
          tools:tools.map(tool=>({name:tool.name,description:(tool.description ?? "").slice(0,1024),
            schema_revision:createHash("sha256").update(JSON.stringify(tool.inputSchema)).digest("hex")}))});
      },
      onStatus: (status, message) => {
        if (stream && ["disconnected", "error", "stopped", "paused"].includes(status)) void stream.disconnect();
        this.#mcpHealth.set(config.id, { status, message, discoveredAt: status === "connected" ? Date.now() : this.#mcpHealth.get(config.id)?.discoveredAt ?? 0 });
        if (status === "disconnected" || status === "reconnecting") this.#logger.log("warn", "MCP connection interrupted", {id:config.id,transport:config.transport,status,reason:message});
      } };
  }
  #connection(id: string): McpConnectionConfig {
    const config = parseExtensions(this.#config.extensions).mcp.find(connection => connection.id === id);
    if (!config) throw new Error("Unknown configured MCP ID"); return config;
  }
  async setMcpCredentials(id: string, updates: unknown): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      const config = this.#connection(id);
      this.#mcpAuth.update(config, updates);
      await this.#syncChatPlugins(true);
      if (this.#pluginsActive) await this.#reloadMcp(id, config);
    });
  }
  readMcpCredentials(id: string): Readonly<Record<string,string>> { return this.#mcpAuth.readValues(this.#connection(id)); }
  runtimeSecrets() {
    return { oauth_password: this.#config.oauthPassword ?? "", provider: this.#config.network.provider,
      options: Object.fromEntries(Object.entries(this.#config.network.options).filter(([name]) => /token|secret|password|key/i.test(name))) };
  }
  async saveMcpConnection(value: McpConnectionConfig, updates: unknown): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      if (this.#failureCleanup) await this.#failureCleanup;
      const connection = parseExtensions({mcp:[value]}).mcp[0]!;
      if (connection.id === "computer_use") throw new Error("computer_use is reserved for the built-in plugin");
      const pending=this.#mcpDraftAuth.get(connection.id);
      if (pending?.summary(connection).oauth === "pending") throw new Error("请先完成或取消 OAuth 授权，再保存配置。");
      const previous = parseExtensions(this.#config.extensions);
      const extensions = parseExtensions({...previous,mcp:[...previous.mcp.filter(item => item.id !== connection.id),connection]});
      await this.#mcpAuth.withUpdates(connection,updates,async () => {
        if (pending) this.#mcpAuth.adoptSession(connection, pending);
        await this.#saveExtensions(extensions, undefined, connection.id);
      });
      this.#mcpDraftAuth.get(connection.id)?.close(); this.#mcpDraftAuth.delete(connection.id);
    });
  }
  async beginMcpDraftLogin(value: McpConnectionConfig, updates: unknown): Promise<{url:string}> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      const config=parseExtensions({mcp:[value]}).mcp[0]!;
      this.#mcpDraftAuth.get(config.id)?.close();
      const store=new McpAuthStore(`${this.#config.configFile}.oauth-draft-${crypto.randomUUID()}`,false);
      store.update(config,this.#mcpAuth.temporaryValues(config,updates));
      store.adoptSession(config,this.#mcpAuth);
      this.#mcpDraftAuth.set(config.id,store);
      return store.begin(config);
    });
  }
  async beginMcpLogin(id: string): Promise<{ url: string }> {
    return this.#exclusive(async () => { this.#assertExtensionsEditable(); return this.#mcpAuth.begin(this.#connection(id)); });
  }
  async cancelMcpLogin(id: string): Promise<void> { this.#mcpAuth.cancel(id); this.#mcpDraftAuth.get(id)?.close(); this.#mcpDraftAuth.delete(id); }
  async logoutMcp(id: string): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      this.#mcpDraftAuth.get(id)?.close(); this.#mcpDraftAuth.delete(id);
      const config = this.#connection(id);
      this.#mcpAuth.logout(config);
      await this.#syncChatPlugins(true);
      if (this.#pluginsActive) await this.#reloadMcp(id, config);
    });
  }
  #managementPlugin() {
    return createMcpManagementPlugin({connect:id=>this.#connectMcp(id,false),call:async(value,signal)=>{
      const target=resolveMcpInvocation(this.#registry,value);
      await this.authorizeTool(this.#registry,target.name,target.arguments,undefined,signal);
      target.assertCurrent();
      return target.tool.execute(randomUUID(),target.arguments,signal);
    }});
  }
  /** Local UI may resume a pause; AI connection requests may not. */
  async connectMcp(id: string): Promise<unknown> {
    if (!this.#pluginsActive && this.#chatHost) return this.#chatHost.connectMcp(id);
    if (!this.#connection(id).enabled) throw new Error("MCP service is disabled; enable it in Faber first");
    if (!this.#pluginsActive) await this.ensureLocalPlugins();
    return this.#connectMcp(id, true);
  }
  async #connectMcp(id:string,resume:boolean):Promise<unknown> {
    if(!this.#pluginsActive)throw new Error("Pi plugin host is not active");
    const config=this.#connection(id);
    if(!config.enabled)throw new Error("MCP service is disabled; enable it in Faber first");
    if(this.#pausedMcp.has(id) && !resume)throw new Error("MCP service is paused by the user; resume it in Faber before connecting");
    if(config.auth === "oauth" && this.#mcpAuth.summary(config).oauth !== "authorized")throw new Error("Authorize this MCP service in Faber first");
    const controller=this.#mcpControllers.get(id);
    if(!controller)throw new Error("MCP controller is not available");
    if(resume)this.#pausedMcp.delete(id);
    const generation=this.#stopGeneration;
    await controller.start();
    if(!this.#pluginsActive || generation!==this.#stopGeneration || this.#mcpControllers.get(id)!==controller || this.#pausedMcp.has(id))throw new Error("MCP connection cancelled by pause or Runtime stop");
    const tools=this.#registry.serviceTools(id).map(tool=>({name:tool.name,description:tool.description,inputSchema:tool.parameters,
      schema_revision:createHash("sha256").update(JSON.stringify(tool.parameters)).digest("hex")}));
    return {id:`mcp:${id}`,status:"connected",available:true,revision:this.searchCapabilities({}).revision,tools};
  }
  async pauseMcp(id:string):Promise<unknown> {
    if (!this.#pluginsActive && this.#chatHost) return this.#chatHost.pauseMcp(id);
    if(!this.#pluginsActive)throw new Error("Pi plugin host is not active");
    this.#connection(id);
    const controller=this.#mcpControllers.get(id);if(!controller)throw new Error("MCP is not enabled");
    this.#pausedMcp.add(id);
    await controller.pause();
    return {id:`mcp:${id}`,status:"paused",available:false};
  }
  async refreshMcpTools(id: string): Promise<void> {
    if (!this.#pluginsActive && this.#chatHost) return this.#chatHost.refreshMcpTools(id);
    return this.#exclusive(async () => {
      if (!this.#pluginsActive) throw new Error("Pi plugin host is not active");
      if(this.#pausedMcp.has(id))throw new Error("Resume this MCP service in Faber before refreshing tools");
      const controller = this.#mcpControllers.get(id); if (!controller) throw new Error("MCP is not enabled");
      await controller.refresh();
    });
  }
  async skillDocuments(): Promise<readonly { id: string; description: string }[]> {
    return discoverSkillFiles(parseExtensions(this.#config.extensions).skills, this.#config.workspace).map(skill => ({ id: skill.name, description: skill.description }));
  }
  async skillSourceDiagnostics(): Promise<readonly { path: string; message: string }[]> {
    return inspectSkillSources(parseExtensions(this.#config.extensions).skills, this.#config.workspace).diagnostics.map(({ path, message }) => ({ path: path ?? "", message }));
  }
  async readSkill(id: string): Promise<Awaited<ReturnType<typeof readSkillDocument>>> {
    return readSkillDocument(parseExtensions(this.#config.extensions).skills, this.#config.workspace, id);
  }
  async editSkill(id: string, document: string, revision: string): Promise<void> {
    return this.#exclusive(async () => {
      this.#assertExtensionsEditable();
      const sources = parseExtensions(this.#config.extensions).skills;
      await editSkillDocument(sources, this.#config.workspace, id, document, revision);
      await this.#syncChatPlugins(true);
      if (this.#pluginsActive) this.#skills = loadSkillCatalog(sources, this.#config.workspace);
    });
  }

  #assertBuiltinEditable(): void {
    this.#assertExtensionsEditable();
    if (this.#running) throw new Error("Stop Runtime before changing built-in Computer Use");
  }

  #assertExtensionsEditable(): void {
    if (this.#stopping) throw new Error("Wait for Runtime Stop to finish before changing extensions");
  }

  async #reloadMcp(id: string, config?: McpConnectionConfig): Promise<void> {
    const previous = this.#mcpControllers.get(id);
    this.#mcpControllers.delete(id);
    this.#registry.setServiceTools(id, []);
    await previous?.close();
    this.#mcpHealth.delete(id);
    if (!config?.enabled) { this.#pausedMcp.delete(id); return; }
    const host = this.#host;
    if (!host || this.#stopping || this.#startingAbort?.signal.aborted) return;
    let options: McpOptions;
    try { options = this.#mcpOptions(config); }
    catch (error) {
      this.#mcpHealth.set(id, { status: "error", message: error instanceof Error ? error.message : "Invalid MCP configuration", discoveredAt: 0 });
      return;
    }
    const session = new McpSession(config, {
      ...options,
      onTools: tools => {
        if (this.#mcpControllers.get(id) !== session) return;
        host.registry.setServiceTools(id, tools.map(tool => host.wrapTool(mcpTool(config, tool, session))));
        options.onTools?.(tools);
      },
    }, this.#config.workspace);
    this.#mcpControllers.set(id, session);
    if (this.#pausedMcp.has(id)) { options.onStatus?.("paused", ""); return; }
    if (config.startup === "on_demand" || (config.auth === "oauth" && this.#mcpAuth.summary(config).oauth !== "authorized")) {
      options.onStatus?.("idle", "");
      return;
    }
    // A failed external connection reports its own status; keep the rest of Runtime available.
    await session.start().catch(() => {});
  }

  async #saveExtensions(extensions: ExtensionConfiguration, computerUse = this.#config.computerUse ?? { enabled: false, allowActions: true }, refreshId?: string): Promise<void> {
    const previous = parseExtensions(this.#config.extensions);
    const candidate = { ...this.#config, extensions, computerUse };
    const skills = this.#pluginsActive && JSON.stringify(previous.skills) !== JSON.stringify(extensions.skills)
      ? loadSkillCatalog(extensions.skills, candidate.workspace) : this.#skills;
    saveConfig(candidate, candidate.rememberSecrets);
    try { this.#mcpAuth.prune(extensions.mcp); }
    catch (error) { saveConfig(this.#config, this.#config.rememberSecrets); throw error; }
    this.#config = candidate;
    await this.#syncChatPlugins(!!refreshId);
    this.#pruneMcpCatalog();
    if (!this.#pluginsActive) return;
    this.#skills = skills;
    const before = new Map(previous.mcp.map(config => [config.id, config]));
    const after = new Map(extensions.mcp.map(config => [config.id, config]));
    const ids = new Set([...before.keys(), ...after.keys()]);
    await Promise.all([...ids].map(async id => {
      if (id === refreshId || JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id))) {
        await this.#reloadMcp(id, after.get(id));
      }
    }));
  }

  async #closeMcpConnections(): Promise<void> {
    await Promise.all([...this.#mcpControllers].map(async ([id, controller]) => {
      if (id === "computer_use") await this.#stream?.dispose();
      await controller.close().catch(() => {});
    }));
  }

  async #unloadHost(): Promise<void> {
    this.approval.resetSession();
    const host = this.#host;
    this.#host = undefined;
    this.#localPluginsActive = false;
    host?.cancel();
    // Close owned transports concurrently before Pi's sequential shutdown hooks.
    await this.#closeMcpConnections();
    this.#stream = undefined;
    this.#projectMemoryRoot = undefined;
    this.#projectMemoryTools = [];
    this.#skills = [];
    this.#mcpControllers.clear(); this.#mcpCatalogs.clear(); this.#mcpHealth.clear();
    if (!this.#chatDirectory) this.#pausedMcp.clear();
    if (!host) return;
    await host.close().catch(() => this.#logger.log("warn", "Pi extension shutdown failed"));
    this.#registry = this.#createRegistry(this.#config);
  }

  #exclusive<T>(action: () => Promise<T>): Promise<T> {
    const result = (this.#transition ?? Promise.resolve()).catch(() => undefined).then(action);
    const transition = result.then(() => undefined);
    this.#transition = transition;
    const clear = () => { if (this.#transition === transition) this.#transition = undefined; };
    void transition.then(clear, clear);
    return result;
  }

  async #commitConfiguration(config: DaemonConfig): Promise<void> {
    const registry = this.#createRegistry(config);
    let service: McpHttpService;
    let provider: NetworkProvider;
    try {
      service = this.#createService(config, registry);
      provider = this.#createProvider(config, service);
      // Disk failure must leave the live snapshot and old tools unchanged, too.
      saveConfig(config, config.rememberSecrets);
      try { this.#mcpAuth.setRemember(config.rememberSecrets); }
      catch (error) { saveConfig(this.#config, this.#config.rememberSecrets); throw error; }
    } catch (error) {
      await registry.dispose();
      throw error;
    }
    const previous = this.#registry;
    this.#config = config;
    await this.#syncChatPlugins();
    this.#registry = registry;
    this.#service = service;
    this.#provider = provider;
    this.approval.setMode(config.permissionMode);
    this.#exitReason = "";
    await previous.dispose().catch((error) => {
      this.#logger.log("warn", "Old plugin registry cleanup failed", { error: String(error) });
    });
  }

  #handleNetworkFailure(error: Error): void {
    if (!this.#running || this.#failureCleanup) return;
    this.#running = false;
    this.#network = undefined;
    this.#networkWarning = "";
    this.#exitReason = `Network provider stopped unexpectedly: ${error.message}`;
    this.approval.resetSession();
    this.#logger.log("error", this.#exitReason);
    void this.#stream?.dispose();
    this.#failureCleanup = (async () => {
      await this.#networkHealth?.stop(); this.#networkHealth = undefined;
      await this.#provider?.stop().catch((stopError) => {
        this.#logger.log("warn", "Tunnel cleanup after unexpected exit failed", { error: String(stopError) });
      });
      await this.#unloadHost();
      await this.#service?.stop().catch((stopError) => {
        this.#logger.log("warn", "MCP cleanup after unexpected tunnel exit failed", { error: String(stopError) });
      });
      this.#provider = undefined;
      this.#service = undefined;
    })().finally(() => { this.#failureCleanup = undefined; });
  }

  #createRegistry(config: DaemonConfig): PluginRegistry {
    const registry = new PluginRegistry({ workspace: config.workspace, logger: this.#logger });
    registry.register(createWorkspacePlugin(() => this.#config.workspace));
    registry.register(createCapabilitiesPlugin(()=>this.#capabilityCatalog()));
    registry.register(this.#managementPlugin());
    if (config.plugins.shell) registry.register(createShellPlugin(() => this.#config.workspace));
    return registry;
  }

  #createService(config: DaemonConfig, registry: PluginRegistry): McpHttpService {
    const authorization = new LocalOAuthServer({
      password: config.oauthPassword,
      pageScript: authorizeScript,
      staticBearerToken: config.authToken,
      registeredClients: this.#oauthClients,
      tokenStore: this.#oauthTokens,
      onEvent: (event) => {
        const level = event.type.endsWith("_rejected") ? "warn" : "info";
        const clientId = event.clientId
          ? (event.clientId.startsWith("faber_") ? `${event.clientId.slice(0, 14)}…` : event.clientId.slice(0, 80))
          : undefined;
        this.#logger.log(level, `OAuth ${event.type}`, {
          status: event.status,
          ...(clientId ? { clientId } : {}),
          ...(event.error ? { error: event.error } : {}),
          ...(event.detail ? { detail: event.detail } : {}),
          ...(event.count !== undefined ? { count: event.count } : {}),
        });
      },
    });
    return new McpHttpService({
      host: config.host,
      port: config.port,
      authorization,
      registry,
      logger: this.#logger,
      executionGate: {
        authorize: (name, args, context, signal) => this.authorizeTool(registry, name, args, context, signal),
      },
      serverInfo: { name: "Faber", version: APP_VERSION },
    });
  }

  #createProvider(config: DaemonConfig, service: McpHttpService): NetworkProvider {
    const options = config.network.options;
    const executable = options.executable;
    switch (config.network.provider) {
      case "cloudflare": return new CloudflareNetworkProvider({
        executable: this.#cloudflared.executable(executable),
        publicUrl: config.network.publicUrl,
        tunnelToken: options.tunnel_token || undefined,
        protocol: parseCloudflareProtocol(options.protocol),
      });
      case "frp": return new FrpNetworkProvider({
        executable: executable || this.#frpc.executableOrMissing(),
        configFile: options.config_file ?? "",
        publicUrl: config.network.publicUrl ?? "",
      });
      case "ngrok": return new NgrokNetworkProvider({
        executable: this.#ngrok.executableOrMissing(),
        publicUrl: config.network.publicUrl,
        authToken: options.auth_token || undefined,
      });
      case "tailscale": return new TailscaleNetworkProvider({
        executable: tailscaleExecutable(executable),
        publicUrl: config.network.publicUrl ?? "",
      });
    }
  }

  #assertSecuredExposure(): void {
    if (!this.#config.oauthPassword && !this.#config.authToken) {
      throw new Error("Public tunnel exposure requires an OAuth password or MICROMATRIX_AUTH_TOKEN");
    }
  }

}

export function applySecretUpdate(current: string | undefined, update: SecretUpdate): string | undefined {
  switch (update.action) {
    case "unchanged": return current;
    case "clear": return undefined;
    case "set": return update.value;
  }
}
