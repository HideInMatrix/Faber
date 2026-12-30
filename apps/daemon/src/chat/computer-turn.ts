import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { PluginRegistry } from "@micromatrix/plugin-kit";
import type { ChatTurn } from "@micromatrix/control-plane";

// Preview preference follows the Chat call, including initial capabilities
// and scripts without an adapter argument. It grants no access.
export const browserChat = new AsyncLocalStorage<boolean>();

// Local Chat threads share a plugin host. Hold ownership across model calls,
// including the private targets/observe/act sequence inside computer_open_url.
const owners = new WeakMap<PluginRegistry, ChatComputerTurn>();
export class ChatComputerTurn {
  // Keep more detail for large models. The final per-request budget is computed
  // separately after Pi has collected all tool results for this step.
  observationChars = 24_000;
  #registry?: PluginRegistry;
  #end?: AgentTool;
  #current?: () => boolean;
  #session: string | undefined;
  #needsEnd = false;

  async execute(registry: PluginRegistry, isCurrent: () => boolean, name: string,
    args: Record<string, unknown>, run: () => Promise<AgentToolResult>) {
    const owner = owners.get(registry);
    if (owner && owner !== this) throw new Error("另一轮对话正在控制电脑，请等待其结束。");
    if (!this.#registry) {
      this.#registry = registry;
      this.#current = isCurrent;
      const end = registry.getTool("computer_session");
      if (end && registry.ownerOf(end.name) === "mcp:computer_use") this.#end = end;
      owners.set(registry, this);
    }
    // Mark before dispatch. Cancellation can race the first tool receipt.
    if (name !== "computer_session" || args.operation === "resume") this.#needsEnd = true;
    const result = await run();
    if ((name === "computer_session" && args.operation === "end") || name === "computer_stream_close") {
      this.#needsEnd = false;
      this.#session = undefined;
    } else if (["computer_observe", "computer_act", "computer_batch", "computer_wait",
      "computer_stream_act", "computer_stream_batch", "computer_session"].includes(name)) {
      const part = result.content[0];
      if (part?.type === "text") {
        try {
          const data = JSON.parse(part.text);
          const id = name === "computer_session" ? data.session_id :
            (name === "computer_observe" ? data : data.observation)?.meta?.control_session_id;
          if (typeof id === "string" && id) this.#session = id;
        } catch { /* A missing receipt still requires host cleanup. */ }
      }
    }
    return result;
  }

  async finish() {
    const registry = this.#registry;
    if (!registry || owners.get(registry) !== this) return;
    try {
      if (!this.#needsEnd || !this.#current?.()) return;
      const end = this.#end;
      if (!end || registry.getTool("computer_session") !== end || registry.ownerOf(end.name) !== "mcp:computer_use") {
        throw new Error("Computer session changed");
      }
      // Host-only release of already granted control. Never prompt on abort,
      // resume a pause, reuse a cancelled signal, or retry a stale ID unbound.
      const result = await end.execute(randomUUID(), { operation: "end", ...(this.#session ? { session_id: this.#session } : {}) },
        AbortSignal.timeout(16000));
      const part = result.content[0];
      if (part?.type !== "text" || JSON.parse(part.text)?.active !== false) throw new Error("Release unconfirmed");
    } finally {
      owners.delete(registry);
    }
  }
}

const continuation = /^\s*(?:@(?:computer|电脑|浏览器|browser)\s*)?(?:请?继续(?:之前的|上次的|刚才的|刚才|之前|上次)?(?:浏览器|电脑|网页)?(?:操作|任务|执行|完成)?|continue(?: the previous (?:task|operation))?|resume|go on)[。.!！\s]*$/i;

// Reinsert only user text as user-level context. A stopped/failed turn has
// no trustworthy assistant answer. Never import tool output, approvals, old
// handles, attachment bodies or diagnostics into the next model request.
export function previousComputerTask(history: ChatTurn[], prompt: string) {
  if (!continuation.test(prompt)) return;
  let latest: ChatTurn | undefined;
  for (const turn of history.toReversed()) {
    if (!latest && turn.tools.some(tool => tool.startsWith("computer_"))) latest = turn;
    if (continuation.test(turn.prompt)) continue;
    if (!turn.tools.some(tool => tool.startsWith("computer_"))) return;
    const recent = latest?.activities?.flatMap(item =>
      item.kind === "tool" && item.name.startsWith("computer_") ? [[item.name, item.status]] : []).slice(-4);
    return { previous_user_task: turn.prompt, previous_turn: latest?.status, recent_tools: recent };
  }
}

export function browserTask(prompt: string) {
  return /浏览器|网页|网站|网址|https?:\/\/|\b(?:browser|website|webpage|youtube|www\.)/i.test(prompt)
    && !/视频流|实时操控|桌面|\b(?:stream|desktop)\b/i.test(prompt);
}
