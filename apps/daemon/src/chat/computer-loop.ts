import { isDeepStrictEqual } from "node:util";

function readIdentity(name: string, text: string) {
  // Compare stable state for identical queries, ignoring capture IDs and times.
  if (name === "computer_observe" || name === "computer_inspect") {
    try {
      const data = JSON.parse(text);
      const meta = data.meta ?? data;
      if (typeof data.revision === "string" && typeof meta.target === "string") {
        return JSON.stringify([meta.adapter, meta.target, data.revision]);
      }
    } catch { /* Fall back to the exact response. */ }
  }
  return text;
}

function writeIdentity(name: string, args: Record<string, unknown>) {
  // An explicit ID and the host shortcut can identify the same write.
  if ((name === "computer_act" || name === "computer_batch") && args) {
    const { observation_id: _id, expect_observation: _check, ...input } = args;
    return input;
  }
  return args;
}

// Pi validates before its dispatch hook. Count execution events so malformed
// arguments count too. Keep comparisons local to this turn, never in history.
export class ComputerLoop {
  #last: { name: string; args: Record<string, unknown>; url?: string } | undefined;
  #failures = 0;
  #reads = 0;
  #lastRead: string | undefined;
  #uncertain: { name: string; args: unknown }[] = [];
  #opened = new Set<string>();

  start(name: string, args: Record<string, unknown>) {
    // An observation can justify a new action with fresh arguments. It
    // cannot establish that an old, unconfirmed write is safe to replay.
    if (this.#uncertain.some(call => call.name === name && isDeepStrictEqual(call.args, writeIdentity(name, args)))) {
      throw new Error("上次电脑操作结果未确认，已阻止重复执行。");
    }
    let url: URL | null = null;
    if (name === "computer_open_url" && typeof args?.url === "string") {
      const raw = args.url.trim();
      url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw);
      if (url && this.#opened.has(url.href)) throw new Error("该网页已经打开，已阻止重复打开。");
    }
    if (this.#last?.name !== name || !isDeepStrictEqual(this.#last.args, args)) {
      this.#failures = this.#reads = 0;
    }
    this.#last = { name, args: structuredClone(args), ...(url ? { url: url.href } : {}) };
  }

  finish(name: string, failed: boolean, text: string) {
    if (!name.startsWith("computer_")) return;
    if (failed) {
      this.#reads = 0;
      let data: {error?: string; recovery?: {action_outcome?: string}} | undefined;
      try { data = JSON.parse(text); } catch { /* Pi validation errors are plain text. */ }
      const code = data?.error;
      if (this.#last && ["computer_act", "computer_batch", "computer_stream_push", "computer_stream_act", "computer_stream_batch", "computer_application"].includes(name)
          && !text.startsWith("Validation failed for tool ") && data?.recovery?.action_outcome !== "not_dispatched") {
        this.#uncertain.push({ name, args: writeIdentity(name, this.#last.args) });
      }
      if (code === "BROWSER_USER_PAUSED" || code === "STALE_PAUSE" || code === "USER_RESUME_REQUIRED") {
        throw new Error("浏览器控制已暂停，本轮已停止。");
      }
      if (code === "BROWSER_EXTENSION_NOT_CONNECTED" || code === "BROWSER_RECOVERY_REQUIRED") {
        throw new Error("浏览器连接不可用，本轮已停止。请检查扩展连接。");
      }
      if (++this.#failures >= 2) throw new Error("相同的电脑工具调用连续失败两次，本轮已停止。");
      return;
    }
    this.#failures = 0;
    if (this.#last?.url) this.#opened.add(this.#last.url);
    if (["computer_trace", "computer_capabilities", "computer_targets", "computer_observe", "computer_inspect"].includes(name) ||
        (name === "computer_session" && this.#last?.args?.operation === "status")) {
      const identity = readIdentity(name, text);
      this.#reads = identity === this.#lastRead ? this.#reads + 1 : 1;
      this.#lastRead = identity;
      if (this.#reads >= 4) throw new Error("电脑状态查询重复过多，本轮已停止。");
    }
  }
}
