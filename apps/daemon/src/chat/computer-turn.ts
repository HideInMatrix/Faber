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
  // A turn holds only a pointer. The SDK owns snapshots, validates the actual
  // element and consumes its ID. Never reconstruct a handle from chat history.
  #latest: string | undefined;
  readonly web: boolean;
  readonly followPage: boolean;
  readonly newTabOnly: boolean;
  constructor(readonly prompt = "") {
    this.web = browserTask(prompt);
    const instruction = prompt.replace(/https?:\/\/[^\s，。；]+/gi, "");
    // A restriction on other tabs still allows reading the requested new tab.
    const otherTabs = /(?:不要|禁止|不得)(?:操作|查看|读取|访问|切换到)(?:其他|其它|别的)标签(?:页)?/;
    this.newTabOnly = this.web && /新(?:开|建)[^，。；\n]{0,40}标签/.test(instruction) && otherTabs.test(instruction);
    this.followPage = !/只(?:要|需)?打开|仅打开|不要(?:读取|查看|操作)|\bjust open\b/i.test(instruction.replace(otherTabs, "")) &&
      /搜索|查找|查询|输入|点击|填写|浏览内容|阅读|提取|总结|查看|分析|操作页面|\b(search|find|type|click|fill|read|summarize|extract)\b/i.test(instruction);
  }

  visible(name: string) {
    if (["computer_targets","computer_observe","computer_inspect","computer_act","computer_open_url"].includes(name)) return true;
    if (name.startsWith("computer_stream_")) return !this.web && /实时流|视频流|实时操控|\bstream\b|computer_stream_/i.test(this.prompt);
    if (this.prompt.includes(name)) return true;
    if (name === "computer_session") return /会话|恢复控制|暂停|接管|退出控制|停止控制|控制状态|\b(session|resume|handoff)\b/i.test(this.prompt);
    if (name === "computer_trace" || name === "computer_capabilities") return /检查电脑|日志|诊断|能力|调试|\b(trace|diagnostics|capabilities)\b/i.test(this.prompt);
    if (name === "computer_permissions") return /权限|授权|permission/i.test(this.prompt);
    if (name === "computer_wait") return /等待|等到|\bwait\b/i.test(this.prompt);
    if (name === "computer_validate") return /校验|验证操作|\bvalidate\b/i.test(this.prompt);
    if (name === "computer_batch") return !this.web && /批量|批处理|\bbatch\b/i.test(this.prompt);
    return !this.web;
  }

  bind(name: string, args: Record<string, unknown>) {
    if (name === "computer_targets" && this.web && args.adapter === undefined) return { ...args, adapter: "browser" };
    if (name === "computer_observe" && typeof args.target === "string" &&
        /^(page:|browser:)/.test(args.target) &&
        (args.adapter === undefined || args.adapter === "dom" || args.adapter === "webmcp")) return { ...args, adapter: "browser" };
    if ((name === "computer_act" || name === "computer_inspect") && args.observation_id === undefined) {
      if (!this.#latest) throw new Error(JSON.stringify({ error: "STALE_OBSERVATION",
        message: "Call computer_observe on the intended target first. Do not guess an ID.",
        recovery: {action_outcome:"not_dispatched",automatic_retry:false} }));
      return { ...args, observation_id: this.#latest };
    }
    return args;
  }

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
    // Invalidate before dispatch, including uncertain writes and target switches.
    if (name !== "computer_trace" && name !== "computer_capabilities") this.#latest = undefined;
    const result = await run();
    if ((name === "computer_session" && args.operation === "end") || name === "computer_stream_close") {
      this.#needsEnd = false;
      this.#session = undefined;
    } else if (["computer_observe", "computer_act", "computer_inspect", "computer_batch", "computer_wait",
      "computer_stream_act", "computer_stream_batch", "computer_session"].includes(name)) {
      const part = result.content[0];
      if (part?.type === "text") {
        try {
          const data = JSON.parse(part.text);
          const meta = (name === "computer_observe" ? data : data.observation)?.meta;
          if (name === "computer_inspect") {
            // Inspection may confirm a replacement ID. A rejected write alone
            // never promotes the new snapshot to the current action target.
            if (typeof data.observation_id === "string" && data.observation_id === args.observation_id &&
                data.target !== "browser:session") this.#latest = data.observation_id;
          } else if (!name.startsWith("computer_stream_") && typeof meta?.observation_id === "string" && typeof meta.target === "string" &&
              meta.target !== "browser:session" && typeof meta.adapter === "string") {
            this.#latest = meta.observation_id;
          }
          const id = name === "computer_session" ? data.session_id : meta?.control_session_id;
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
      this.#latest = undefined;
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
