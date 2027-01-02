import { archiveFiles } from "./files.js";
import { ChatComputerTurn, previousComputerTask } from "./computer-turn.js";
import { chatAttachments } from "@micromatrix/control-plane/attachments";
import { randomUUID } from "node:crypto";
import type {
  ChatControl,
  ChatEvent,
  ChatInput,
  ChatPluginItem,
  ChatPluginStatus,
  ChatProviderTestResult,
  ChatProviderView,
  ChatToolMode,
  ChatThinkingEffort,
  ChatTurn,
} from "@micromatrix/control-plane";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { CapabilityEntry } from "../plugins/capabilities.js";
import type { ChatProvider, ChatProviderManager } from "@micromatrix/chat-providers";
import type { ChatStore } from "./store.js";
import { runAgent, type RunAgentOptions } from "./agent.js";
import type { ChooseBrowserProfile } from "./open-url.js";
import { displayText } from "./tool-display.js";
import { modelApprovalReviewer } from "./approval-reviewer.js";
import type { ApprovalReviewer } from "@micromatrix/approval";

function threadId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)) throw new Error("Invalid chat ID");
  return value;
}

function resolveToolMode(data: ChatInput): ChatToolMode {
  // A normal chat turn uses the configured Pi plugins. Respect explicit
  // restrictions from older clients, and reject malformed mode values.
  if (data.toolMode === undefined && data.readWorkspace === undefined) return "plugins";
  if (data.toolMode === "off" || data.toolMode === "readonly" || data.toolMode === "plugins") {
    return data.toolMode;
  }
  if (typeof data.readWorkspace === "boolean") {
    return data.readWorkspace ? "readonly" : "off";
  }
  throw new Error("Invalid chat request");
}

export interface ChatPluginHooks {
  observeApproval?: RunAgentOptions["observeApproval"];
  pluginTools?: (workspace: string, thread: string, reviewer?: ApprovalReviewer, chooseProfile?: ChooseBrowserProfile, computer?: ChatComputerTurn) => Promise<{
    tools: AgentTool[];
    capabilities: readonly CapabilityEntry[];
    plugins?: readonly ChatPluginItem[];
  }>;
  setWorkspace?: (workspace: string) => Promise<void>;
  setPermissionMode?: (mode: ChatPluginStatus["permissionMode"]) => Promise<void>;
  pluginStatus?: () => ChatPluginStatus;
  activatePlugins?: () => Promise<ChatPluginStatus>;
  deactivatePlugins?: () => Promise<ChatPluginStatus>;
}

export class ChatService implements ChatControl {
  readonly #choices = new Map<string, { id: string; count: number; resolve(index: number): void }>();
  readonly #active = new Map<string, { stop: AbortController; paths: string[]; deleted: boolean }>();
  readonly #providerManager: ChatProviderManager | undefined;
  readonly #staticProviders: ChatProvider[] | undefined;

  constructor(
    providers: ChatProvider[] | ChatProviderManager,
    private readonly store: ChatStore,
    private readonly workspace: () => string,
    private readonly tools: (workspace: string, thread: string) => AgentTool[],
    private readonly plugins: ChatPluginHooks = {},
  ) {
    if (Array.isArray(providers)) this.#staticProviders = providers;
    else this.#providerManager = providers;
  }

  #enabledProviders(): ChatProvider[] {
    return this.#providerManager ? this.#providerManager.enabledProviders() : (this.#staticProviders ?? []);
  }

  #findProvider(id: string): ChatProvider | undefined {
    return this.#providerManager
      ? this.#providerManager.findProvider(id)
      : this.#staticProviders?.find(provider => provider.id === id);
  }

  listProviders(): ChatProviderView[] {
    return this.#providerManager ? this.#providerManager.listViews() : [];
  }

  saveProvider(input: unknown): ChatProviderView {
    if (!this.#providerManager) throw new Error("模型配置不可用");
    return this.#providerManager.save(input);
  }

  removeProvider(id: unknown): void {
    if (!this.#providerManager) throw new Error("模型配置不可用");
    this.#providerManager.remove(id);
  }

  async testProvider(input: unknown): Promise<ChatProviderTestResult> {
    if (!this.#providerManager) throw new Error("模型测试不可用");
    return this.#providerManager.test(input);
  }

  async setWorkspace(workspace: string) {
    if (this.#active.size) throw new Error("请先停止生成");
    if (!this.plugins.setWorkspace) throw new Error("Invalid chat workspace");
    await this.plugins.setWorkspace(workspace);
  }

  async setPermissionMode(mode: ChatPluginStatus["permissionMode"]) {
    if (this.#active.size) throw new Error("请先停止生成");
    if (!this.plugins.setPermissionMode) throw new Error("Invalid chat permission");
    await this.plugins.setPermissionMode(mode);
  }

  pluginStatus(): ChatPluginStatus {
    if (!this.plugins.pluginStatus) throw new Error("插件状态不可用");
    return this.plugins.pluginStatus();
  }

  async activatePlugins(): Promise<ChatPluginStatus> {
    if (!this.plugins.activatePlugins) throw new Error("本地插件启用不可用");
    return this.plugins.activatePlugins();
  }

  async deactivatePlugins(): Promise<ChatPluginStatus> {
    if (!this.plugins.deactivatePlugins) throw new Error("本地插件停用不可用");
    return this.plugins.deactivatePlugins();
  }

  async thinkingEfforts(id: unknown, name: unknown) {
    if (typeof id !== "string" || typeof name !== "string" || !name.trim()) return null;
    return this.#findProvider(id)?.thinkingEfforts?.(name, AbortSignal.timeout(3000)) ?? null;
  }

  async models() {
    const enabled = this.#enabledProviders();
    const results = await Promise.allSettled(enabled.map(async provider =>
      (await provider.models(AbortSignal.timeout(8000))).map(model => ({
        provider: provider.id,
        providerName: provider.name ?? provider.id,
        model,
      }))));
    if (results.length && results.every(r => r.status === "rejected")) throw results[0]!.reason;
    return results.flatMap(r => r.status === "fulfilled" ? r.value : []);
  }

  list(query?: string) {
    const workspace = this.workspace();
    return { workspace, threads: this.store.list(workspace, query) };
  }

  chooseBrowserProfile(thread: unknown, id: unknown, index: unknown) {
    const key = threadId(thread);
    const pending = this.#choices.get(key);
    if (!pending || pending.id !== id || typeof index !== "number" || !Number.isInteger(index)
      || index < 0 || index >= pending.count) return false;
    this.#choices.delete(key);
    pending.resolve(index);
    return true;
  }

  history(thread: unknown) { return this.store.history(this.workspace(), threadId(thread)); }
  stop(thread: unknown) { this.#active.get(threadId(thread))?.stop.abort(); }
  shutdown() { for (const active of this.#active.values()) active.stop.abort(); }

  remove(thread: unknown) {
    const id = threadId(thread);
    const active = this.#active.get(id);
    this.store.remove(this.workspace(), id, active?.paths);
    if (active) {
      active.deleted = true;
      active.stop.abort();
    }
  }

  async stream(input: unknown, disconnected: AbortSignal, emit: (event: ChatEvent) => Promise<void>): Promise<void> {
    const data = input as ChatInput;
    const thread = threadId(data?.thread);
    const workspace = this.workspace();
    const provider = this.#findProvider(data.provider);
    if (!provider || typeof data.model !== "string" || !data.model.trim() || typeof data.prompt !== "string" || !data.prompt.trim()
      || typeof data.retry !== "boolean" || (data.edit !== undefined && typeof data.edit !== "boolean")) {
      throw new Error("Invalid chat request");
    }
    const requestedMode = resolveToolMode(data);
    if (this.#active.has(thread)) throw new Error("请先停止生成");
    const isEdit = Boolean(data.edit);
    const isReplace = data.retry || isEdit;
    const fullHistory = this.store.history(workspace, thread);
    if (workspace !== data.workspace) throw new Error("对话已变更，请重新打开。");
    let targetTurn: ChatTurn | undefined;
    let history: ChatTurn[];
    if (isReplace) {
      const replaceIndex = fullHistory.findIndex(item => item.id === data.previous);
      if (replaceIndex < 0) throw new Error("对话已变更，请重新打开。");
      targetTurn = fullHistory[replaceIndex]!;
      if (data.retry && !isEdit && targetTurn.prompt !== data.prompt) throw new Error("对话已变更，请重新打开。");
      history = fullHistory.slice(0, replaceIndex);
    } else {
      const last = fullHistory.at(-1);
      if ((last?.id ?? null) !== data.previous) throw new Error("对话已变更，请重新打开。");
      targetTurn = last;
      history = fullHistory;
    }
    const sameModel = targetTurn?.provider === data.provider && targetTurn.model === data.model;
    const thinkingEffort: ChatThinkingEffort = data.thinkingEffort === undefined
      ? (isReplace && sameModel ? targetTurn?.thinkingEffort ?? "default" : "default")
      : data.thinkingEffort;
    if (!["default", "none", "low", "medium", "high", "xhigh"].includes(thinkingEffort)) throw new Error("Invalid thinking effort");
    // Regeneration and edit reuse the original attachments, irrespective of client input.
    const attachments = isReplace ? targetTurn?.attachments ?? [] : chatAttachments(data.attachments);
    if (!isReplace && attachments.length) archiveFiles(workspace, thread, attachments, data.originals);
    const stop = new AbortController();
    const signal = AbortSignal.any([stop.signal, disconnected]);
    const startedAt = Date.now();
    const turn: ChatTurn = { id: randomUUID(), prompt: data.prompt, answer: "", tools: [],
      ...(attachments.length ? { attachments } : {}),
      createdAt: startedAt,
      provider: provider.id, model: data.model, thinkingEffort, status: "stopped" };
    const computer = new ChatComputerTurn(previousComputerTask(history, turn.prompt)?.previous_user_task ?? turn.prompt);
    const active = { stop, deleted: false, paths: attachments.flatMap(file => file.path ? [file.path] : []) };
    this.#active.set(thread, active);
    try {
      await emit({ type: "start", id: turn.id, ...(attachments.length ? { paths: attachments.map(file => file.path ?? "") } : {}) });
      const models = await provider.models(AbortSignal.any([signal, AbortSignal.timeout(8000)]));
      if (!models.includes(data.model)) throw new Error("模型不可用，请刷新模型列表。");
      const binding = await provider.resolve(data.model, requestedMode !== "off", signal, thinkingEffort);
      if (binding.model.contextWindow >= 65536) computer.observationChars = Math.min(96_000, binding.model.contextWindow);
      if (!binding.model.input.includes("image") && attachments.some(file => "data" in file)) {
        throw new Error("当前模型不支持图片，请选择支持视觉输入的模型。");
      }
      const toolMode = binding.supportsTools === false ? "off" : requestedMode;
      signal.throwIfAborted();
      let tools: AgentTool[] = [];
      let capabilities: readonly CapabilityEntry[] = [];
      let plugins: readonly ChatPluginItem[] = [];
      if (toolMode === "readonly") {
        tools = this.tools(workspace, thread);
      } else if (toolMode === "plugins") {
        if (!this.plugins.pluginTools) throw new Error("对话插件不可用");
        // Only the local Chat client gets this one-use choice. No titles, URLs or
        // connection IDs are stored in history or sent to the model to decide.
        const chooseProfile: ChooseBrowserProfile = async tabCounts => {
          signal.throwIfAborted();
          const id = randomUUID();
          const choice = Promise.withResolvers<number>();
          const abort = () => choice.resolve(-1);
          this.#choices.set(thread, { id, count: tabCounts.length, resolve: choice.resolve });
          signal.addEventListener("abort", abort, { once: true });
          try {
            await emit({ type: "browser_profiles", id, tabCounts });
            const index = await choice.promise;
            signal.throwIfAborted();
            return index;
          } finally {
            signal.removeEventListener("abort", abort);
            this.#choices.delete(thread);
          }
        };
        const loaded = await this.plugins.pluginTools(workspace, thread, modelApprovalReviewer(binding, turn.prompt, thread), chooseProfile, computer);
        tools = loaded.tools;
        capabilities = loaded.capabilities;
        plugins = loaded.plugins ?? [];
      }
      signal.throwIfAborted();
      await runAgent(binding, turn, history, tools, signal, emit, { toolMode, workspace, capabilities, plugins,
        ...(toolMode === "plugins" && this.plugins.pluginStatus ? { builtinStatus: this.plugins.pluginStatus() } : {}),
        ...(this.plugins.observeApproval ? {observeApproval: this.plugins.observeApproval, thread} : {}),
      });
    } catch (error) {
      if (!disconnected.aborted && !stop.signal.aborted) {
        turn.status = "error";
        turn.error = error instanceof Error ? displayText(error.message) : "模型生成失败";
      }
    } finally {
      // Hold the thread until release settles, even on stop, disconnect or a tool limit.
      try { await computer.finish(); }
      catch {
        const warning = "未能确认电脑控制已退出，请检查电脑控制状态。";
        turn.error = turn.error ? turn.error + " " + warning : warning;
        if (turn.status !== "stopped") turn.status = "error";
      }
      turn.durationMs = Math.max(0, Date.now() - startedAt);
      this.#active.delete(thread);
      // Do not discard the original turns on a failed or cancelled regeneration or edit.
      if (!active.deleted && (!isReplace || turn.status === "complete" || turn.status === "length")) {
        this.store.save(workspace, thread, turn, isReplace ? data.previous : null);
      }
    }
    await emit({ type: "finish", status: turn.status, durationMs: turn.durationMs, ...(turn.error ? { error: turn.error } : {}),
      ...(turn.errorDetail ? { errorDetail: turn.errorDetail } : {}) });
  }
}
