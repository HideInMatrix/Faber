import { randomUUID } from "node:crypto";
import type { ChatControl, ChatEvent, ChatInput, ChatTurn } from "@micromatrix/control-plane";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ChatProvider } from "./provider.js";
import type { ChatStore } from "./store.js";
import { runAgent } from "./agent.js";

function threadId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)) throw new Error("Invalid chat ID");
  return value;
}

export class ChatService implements ChatControl {
  readonly #active = new Map<string, AbortController>();
  constructor(private readonly providers: ChatProvider[], private readonly store: ChatStore,
    private readonly workspace: () => string, private readonly tools: (workspace: string, thread: string) => AgentTool[]) {}

  async models() {
    const results = await Promise.allSettled(this.providers.map(async provider =>
      (await provider.models(AbortSignal.timeout(5000))).map(model => ({ provider: provider.id, model }))));
    if (results.length && results.every(r => r.status === "rejected")) throw results[0]!.reason;
    return results.flatMap(r => r.status === "fulfilled" ? r.value : []);
  }

  list() {
    const workspace = this.workspace();
    return { workspace, threads: this.store.list(workspace) };
  }

  history(thread: unknown) { return this.store.history(this.workspace(), threadId(thread)); }
  stop(thread: unknown) { this.#active.get(threadId(thread))?.abort(); }
  shutdown() { for (const active of this.#active.values()) active.abort(); }

  remove(thread: unknown) {
    if (this.#active.has(threadId(thread))) throw new Error("请先停止生成");
    this.store.remove(this.workspace(), threadId(thread));
  }

  async stream(input: unknown, disconnected: AbortSignal, emit: (event: ChatEvent) => Promise<void>): Promise<void> {
    const data = input as ChatInput;
    const thread = threadId(data?.thread);
    const workspace = this.workspace();
    const provider = this.providers.find(p => p.id === data.provider);
    if (!provider || typeof data.model !== "string" || typeof data.prompt !== "string" || !data.prompt.trim()
      || data.prompt.length > 6000 || typeof data.readWorkspace !== "boolean" || typeof data.retry !== "boolean") {
      throw new Error("Invalid chat request");
    }
    if (this.#active.has(thread)) throw new Error("请先停止生成");
    const history = this.store.history(workspace, thread, 64);
    const last = history.at(-1);
    if (workspace !== data.workspace || (last?.id ?? null) !== data.previous ||
      (data.retry && last?.prompt !== data.prompt)) throw new Error("对话已变更，请重新打开。");
    if (data.retry) history.pop();
    const stop = new AbortController();
    const timeout = AbortSignal.timeout(300000);
    const signal = AbortSignal.any([stop.signal, disconnected, timeout]);
    const turn: ChatTurn = { id: randomUUID(), prompt: data.prompt, answer: "", tools: [],
      provider: provider.id, model: data.model, status: "stopped" };
    this.#active.set(thread, stop);
    try {
      await emit({ type: "start", id: turn.id });
      const models = await provider.models(AbortSignal.any([signal, AbortSignal.timeout(5000)]));
      if (!models.includes(data.model)) throw new Error("模型不可用，请刷新模型列表。");
      const binding = await provider.resolve(data.model, data.readWorkspace, signal);
      signal.throwIfAborted();
      await runAgent(binding, turn, history, data.readWorkspace ? this.tools(workspace, thread) : [], signal, emit);
    } catch (error) {
      if (!disconnected.aborted && !stop.signal.aborted) {
        turn.status = "error";
        turn.error = timeout.aborted ? "生成超时，请重试。" : error instanceof Error ? error.message : "模型生成失败";
      }
    } finally {
      this.#active.delete(thread);
      // Do not discard the original answer on a failed or cancelled regeneration.
      if (!data.retry || turn.status === "complete" || turn.status === "length") {
        this.store.save(workspace, thread, turn, data.retry ? data.previous : null);
      }
    }
    await emit({ type: "finish", status: turn.status, ...(turn.error ? { error: turn.error } : {}) });
  }
}
