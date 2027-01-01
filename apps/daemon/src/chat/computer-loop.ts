import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

// Capture IDs and timestamps rotate even when nothing on screen changes.
function receiptIdentity(text: string) {
  try {
    const data = JSON.parse(text);
    const view = data.observation ?? data;
    const meta = view.meta ?? view;
    if (typeof meta.target === "string" && typeof view.revision === "string") {
      // Switching tabs renews the extension attachment and DOM handles.
      // Compare full DOM reads only for loop detection. Never substitute this
      // digest for the revision used for clicks, freshness or approval.
      const env = view.environment;
      let readKey: string | undefined;
      if (meta.adapter === "browser" && env?.image_capture === "none" &&
          typeof env.browser_document_time === "number" && typeof env.browser_document_id === "string" &&
          Array.isArray(view.interactive_elements)) {
        const {browser_document_id, browser_control_epoch, browser_snapshot_id, ...content} = env;
        const prefix = "dom:" + browser_document_id + ":";
        const elements = view.interactive_elements.map((el: {id: string}) =>
          typeof el.id === "string" && el.id.startsWith(prefix) ? {...el, id: el.id.slice(prefix.length)} : el);
        readKey = createHash("sha256").update(JSON.stringify([view.app_state, content, elements, view.navigation])).digest("hex");
      }
      return { adapter: meta.adapter, target: meta.target, revision: view.revision, readKey, empty: view.total_matches === 0, inspectionId: view.observation_id };
    }
  } catch { /* Plain text and validation errors have no page evidence. */ }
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
  #staleWrite: unknown;
  #reads = 0;
  #emptyInspections = new Map<string, number>();
  #lastRead: string | undefined;
  #uncertain: { name: string; args: unknown }[] = [];
  // Track unchanged browser pages across intervening discovery and inspection.
  // Observation IDs rotate on each capture. Pagination and different roots
  // are useful new reads, so compare their query arguments separately.
  #pages = new Map<string, { revision: string; readKey?: string | undefined; reads: {name: string; query: unknown}[]; clicks: Set<string> }>();
  #currentPage: string | undefined;
  #opened = new Set<string>();

  start(name: string, args: Record<string, unknown>) {
    // An observation can justify a new action with fresh arguments. It
    // cannot establish that an old, unconfirmed write is safe to replay.
    if (this.#uncertain.some(call => call.name === name && isDeepStrictEqual(call.args, writeIdentity(name, args)))) {
      throw new Error("上次电脑操作结果未确认，已阻止重复执行。");
    }
    if (name === "computer_act" && this.#currentPage && typeof args?.target === "string" &&
        (args.params as {operation?: string} | undefined)?.operation === "click" &&
        this.#pages.get(this.#currentPage)?.clicks.has(args.target)) {
      throw new Error("点击后页面没有变化，已阻止重复点击同一控件。");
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
      let data: {error?: string; recovery?: {action_outcome?: string}; details?: {outcome?: string}} | undefined;
      try { data = JSON.parse(text); } catch { /* Pi validation errors are plain text. */ }
      const code = data?.error;
      // Re-observation can change the page revision and capture ID without
      // advancing a failed DOM write. Permit one correction, never a loop.
      if (name === "computer_act" && code === "STALE_OBSERVATION" &&
          (data?.recovery?.action_outcome ?? data?.details?.outcome) === "not_dispatched" &&
          typeof this.#last?.args?.target === "string" && this.#last.args.target.startsWith("dom:")) {
        const write = writeIdentity(name, this.#last.args);
        if (isDeepStrictEqual(this.#staleWrite, write)) {
          throw new Error("重新观察后同一控件仍然失效，已停止重复操作。两次输入均未发出。");
        }
        this.#staleWrite = write;
      }
      if (this.#last && ["computer_act", "computer_batch", "computer_stream_push", "computer_stream_act", "computer_stream_batch", "computer_application"].includes(name)
          && !text.startsWith("Validation failed for tool ") && (data?.recovery?.action_outcome ?? data?.details?.outcome) !== "not_dispatched") {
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
    if (name === "computer_act" || name === "computer_batch") this.#staleWrite = undefined;
    const page = ["computer_observe", "computer_inspect", "computer_open_url", "computer_act", "computer_batch", "computer_wait"].includes(name)
      ? receiptIdentity(text) : undefined;
    if (page?.adapter === "browser" && page.target.startsWith("page:") && this.#last?.name === name) {
      const args = this.#last.args;
      // A different guessed tag is still a miss on the same cached snapshot.
      // Count only failed lookups with restrictive type/source filters.
      const id = page.inspectionId ?? args.observation_id;
      if (name === "computer_inspect" && typeof id === "string") {
        if (!page.empty) this.#emptyInspections.delete(id);
        else if (args.type || args.source) {
          const count = (this.#emptyInspections.get(id) ?? 0) + 1;
          this.#emptyInspections.set(id, count);
          if (count >= 4) throw new Error("同一页面连续四次筛选无结果，已停止重复查询。");
        }
      }
      const prior = this.#pages.get(page.target);
      this.#currentPage = page.target;
      if (!prior || prior.revision !== page.revision) {
        const sameRead = name === "computer_observe" && page.readKey && prior?.readKey === page.readKey;
        this.#pages.set(page.target, {revision: page.revision, readKey: page.readKey,
          reads: sameRead ? prior.reads.filter(r => r.name === "computer_observe") : [], clicks: new Set()});
      } else if (name === "computer_act" && typeof args.target === "string" &&
                 (args.params as {operation?: string} | undefined)?.operation === "click") {
        prior.clicks.add(args.target);
      }
      if (name === "computer_observe" || name === "computer_inspect") {
        const { observation_id, adapter, target, ...rest } = args;
        const query = name === "computer_observe" ? rest : {target, ...rest};
        const reads = this.#pages.get(page.target)!.reads;
        if (reads.filter(r => r.name === name && isDeepStrictEqual(r.query, query)).length >= 2) {
          throw new Error("页面没有变化，已停止重复查询。");
        }
        reads.push({name, query: structuredClone(query)});
      }
    }
    if (this.#last?.url) this.#opened.add(this.#last.url);
    if (["computer_trace", "computer_capabilities", "computer_targets", "computer_observe", "computer_inspect"].includes(name) ||
        (name === "computer_session" && this.#last?.args?.operation === "status")) {
      const identity = page ? JSON.stringify(page) : text;
      this.#reads = identity === this.#lastRead ? this.#reads + 1 : 1;
      this.#lastRead = identity;
      if (this.#reads >= 4) throw new Error("电脑状态查询重复过多，本轮已停止。");
    }
  }
}
