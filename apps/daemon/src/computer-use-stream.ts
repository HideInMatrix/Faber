import { randomUUID } from "node:crypto";
import {
  DesktopStreamSession, actionConfirm, sessionInput, streamConfig, streamOffer, streamOpenInput,
  type StreamSessionEvent, type ActionReceipt, type StreamAction,
} from "@hideinmatrix/computer-use";
import type { ComputerStreamTarget, ComputerStreamView } from "@micromatrix/control-plane";
import type { McpExtensionController } from "@micromatrix/plugin-mcp";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";

type Call = McpExtensionController["call"];
type OpenOptions = ReturnType<typeof streamOpenInput.parse>;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const terminal = new Set(["closed", "scope_invalidated", "emergency_stopped"]);
const exclusive = new Set(["computer_act", "computer_run", "computer_batch"]);
const pushTool: Tool = {
  name: "computer_stream_push",
  description: "Submit one action using the latest ready computer_stream_status image and security_epoch. Coordinates are image pixels. " +
    "Use a unique action_id and batch_id. Params: move/click {x,y}, drag {x,y,to_x,to_y}, scroll {x,y,delta}, key {key,modifiers?}, type_text {text}. " +
    "Accepted means queued only. Check status for receipts and fresh evidence. Never replay interrupted actions. Only the local user can confirm.",
  inputSchema: { type: "object", additionalProperties: false,
    required: ["stream_id", "action_id", "batch_id", "security_epoch", "op", "params"],
    properties: {
      stream_id: { type: "string" }, action_id: { type: "string" }, batch_id: { type: "string" },
      security_epoch: { type: "integer", minimum: 0 },
      op: { type: "string", enum: ["move", "click", "drag", "scroll", "key", "type_text"] },
      params: { type: "object" }, expect_window_change: { type: "boolean" }, requires_confirm: { type: "boolean" },
    },
  },
};

function result(value: unknown, jpeg?: Buffer): CallToolResult {
  const content: CallToolResult["content"] = [{ type: "text", text: JSON.stringify(value) }];
  if (jpeg) content.push({ type: "image", mimeType: "image/jpeg", data: jpeg.toString("base64") });
  return { content, structuredContent: { result: value } };
}

function output(response: CallToolResult) {
  if (response.isError) {
    const part = response.content[0];
    let code = "COMPUTER_USE_FAILED";
    if (part?.type === "text") {
      try {
        const parsed = JSON.parse(part.text);
        if (typeof parsed.error === "string" && /^[A-Z_]{1,64}$/.test(parsed.error)) code = parsed.error;
      } catch { /* Only expose a typed failure, never a raw offer or endpoint. */ }
    }
    throw new Error(code);
  }
  return response.structuredContent?.result;
}

function summary(action: StreamAction | undefined) {
  if (!action) return "—";
  if (action.op === "type_text") return `type_text (×${String(action.params.text).length})`;
  return action.op + " " + JSON.stringify(action.params);
}

// One object per attempt, including discovery. A late offer belongs to this
// attempt only, and must be released even if cancellation beat authentication.
class LiveStream {
  readonly view: ComputerStreamView;
  readonly abort = new AbortController();
  readonly receipts: ActionReceipt[] = [];
  session?: DesktopStreamSession;
  #jpeg: Buffer | undefined;
  #closing?: Promise<void>;
  #unsubscribe?: () => void;
  #opening: Promise<void>;

  constructor(readonly upstream: Call, options: OpenOptions, source: ComputerStreamView["source"],
    discover: (scope: string, signal: AbortSignal) => Promise<ComputerStreamTarget>) {
    this.view = { id: randomUUID(), target: { scope: options.scope, label: "" }, source,
      state: "connecting", fps: options.max_fps, quality: options.jpeg_quality };
    this.#opening = this.#connect(options, discover);
  }

  get active() { return !terminal.has(this.view.state); }

  async #connect(options: OpenOptions, discover: (scope: string, signal: AbortSignal) => Promise<ComputerStreamTarget>) {
    const signal = this.abort.signal;
    this.view.target = await discover(options.scope, signal);
    signal.throwIfAborted();
    // Do not abandon a successful native open before receiving its ID.
    const raw = output(await this.upstream("computer_stream_open", options, AbortSignal.timeout(10_000)));
    try {
      signal.throwIfAborted();
      this.session = new DesktopStreamSession({
        offer: streamOffer.parse(raw),
        closeSignaling: id => this.#release(id),
        onListenerError: () => { void this.close("Stream event failed"); },
      });
      this.#unsubscribe = this.session.subscribe(event => this.#event(event));
    } catch {
      if (isRecord(raw) && typeof raw.stream_id === "string") await this.#release(raw.stream_id);
      throw new Error("Stream authentication failed");
    }
  }

  async #release(stream_id: string) {
    try { output(await this.upstream("computer_stream_close", { stream_id }, AbortSignal.timeout(2500))); }
    catch { this.view.error ??= "Stream close was not acknowledged"; }
  }

  async ready(signal?: AbortSignal) {
    const cancel = () => { void this.close(); };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      signal?.throwIfAborted();
      await this.#opening;
      this.abort.signal.throwIfAborted();
      await this.session!.waitForReady(this.abort.signal);
      this.abort.signal.throwIfAborted();
    } catch (error) {
      const message = error instanceof Error && /^[A-Z_]{1,64}$/.test(error.message) ? error.message : "Stream could not start";
      await this.close(message);
      throw new Error(this.view.error ?? "Stream cancelled");
    } finally { signal?.removeEventListener("abort", cancel); }
  }

  #clearFrame() {
    this.#jpeg?.fill(0);
    this.#jpeg = undefined;
    delete this.view.frame;
  }

  #sync() {
    const session = this.session!;
    this.view.state = session.state;
    if (!["ready", "confirm_required"].includes(session.state)) this.#clearFrame();
    const pending = session.pendingConfirm;
    if (pending && session.state === "confirm_required") {
      this.view.confirmation = { action_id: pending.action_id, security_epoch: pending.security_epoch,
        summary: summary(pending.action), ...(pending.reason ? { reason: pending.reason } : {}) };
    } else delete this.view.confirmation;
  }

  #event(event: StreamSessionEvent) {
    if (this.abort.signal.aborted) return;
    if (event.type === "takeover_paused" || event.type === "emergency_stopped") {
      this.view.released = { keys: event.unwound_keys, buttons: event.unwound_buttons };
    }
    if (event.type === "emergency_stopped" || event.type === "scope_invalidated") {
      this.view.state = event.type;
      void this.close();
      return;
    }
    if (event.type === "closed") {
      // Socket errors can contain the local path. Keep protocol diagnostics only.
      const reason = event.error?.message;
      const safe = ["Stream authentication timeout", "Stream backpressure", "Invalid stream data"];
      void this.close(reason && safe.includes(reason) ? reason : event.error ? "Stream transport disconnected" : undefined);
      return;
    }
    if (event.type === "receipt") {
      this.receipts.push(event.receipt);
      if (this.receipts.length > 16) this.receipts.shift();
    }
    this.#sync();
    if (event.type === "frame" && ["ready", "confirm_required"].includes(this.view.state)) {
      this.#clearFrame();
      this.#jpeg = Buffer.from(event.jpeg);
      this.view.frame = event.meta.frame_seq;
      delete this.view.released;
    }
  }

  snapshot(preview: boolean, after?: string): ComputerStreamView {
    const changed = after !== `${this.view.id}:${this.view.frame}`;
    return { ...this.view, ...(preview && changed && this.#jpeg ? { jpeg: this.#jpeg.toString("base64") } : {}) };
  }

  status() {
    const { id: stream_id, state, target, error } = this.view;
    return result({ stream_id, scope: target.scope, state, error, can_push: state === "ready",
      security_epoch: this.session?.securityEpoch, frame_seq: this.view.frame,
      block_reason: this.active ? this.session?.snapshot().block_reason : state, receipts: this.receipts },
      state === "ready" ? this.#jpeg : undefined);
  }

  control(command: Record<string, unknown>) {
    const session = this.session;
    if (!session || !this.active) throw new Error("Stream unavailable");
    if (command.operation === "confirm") {
      const decision = actionConfirm.parse({ action_id: command.action_id, security_epoch: command.security_epoch, allow: command.allow });
      if (session.state !== "confirm_required") throw new Error("Confirmation expired");
      const sent = session.confirm(decision.allow, decision);
      if (!sent.accepted) throw new Error(sent.message);
    } else if (command.operation === "configure") {
      const config = streamConfig.parse(command.config);
      if (session.state !== "ready" && !(session.state === "paused" && config.paused === false)) throw new Error("Stream not ready");
      const sent = session.configure(config);
      if (!sent.accepted) throw new Error(sent.message);
      this.view.fps = config.max_fps ?? this.view.fps;
      this.view.quality = config.jpeg_quality ?? this.view.quality;
    } else throw new Error("Unknown stream command");
    this.#sync();
  }

  close(error?: string): Promise<void> {
    if (this.#closing) return this.#closing;
    if (this.active) this.view.state = "closed";
    if (error) this.view.error = error;
    this.#clearFrame();
    delete this.view.confirmation;
    this.#unsubscribe?.();
    this.abort.abort();
    this.#closing = this.#opening.catch(() => {}).then(async () => {
      try { await this.session?.close(); }
      catch { this.view.error ??= "Stream close failed"; }
    });
    return this.#closing;
  }
}

/** Only installed on Faber's built-in connection. The native offer never enters Pi. */
export class ComputerStreamHost {
  #current?: LiveStream;
  #operations = 0;
  #disposed = false;
  constructor(readonly upstream: Call, readonly enabled: () => boolean) {}

  tools(tools: readonly Tool[]): readonly Tool[] {
    if (!tools.some(tool => tool.name === "computer_stream_open")) return tools;
    const catalog = tools.map(tool => {
      if (tool.name === "computer_stream_open") return { ...tool, description:
        "After computer_targets, start a continuous session for an explicitly authorized scope. Returns a hosted stream_id and first image. " +
        "Use computer_stream_status and computer_stream_push instead of act/run/batch. Always computer_stream_close when done or handing back." };
      if (tool.name === "computer_stream_status") return { ...tool, description:
        "Get the latest ready image, security_epoch, frame_seq, state and recent action receipts for your hosted stream_id. After any interruption inspect a fresh frame before deciding." };
      return tool;
    });
    return [...catalog, pushTool];
  }

  async #list(adapter: string, signal?: AbortSignal): Promise<ComputerStreamTarget[]> {
    const raw = output(await this.upstream("computer_targets", { adapter }, signal));
    const rows = isRecord(raw) ? raw[adapter] : undefined;
    if (!Array.isArray(rows)) throw new Error("Target discovery failed");
    return rows.flatMap(row => {
      if (!isRecord(row) || typeof row.target !== "string" || !streamOpenInput.safeParse({ scope: row.target }).success) return [];
      const label = [row.name, row.title].filter(v => typeof v === "string" && v).join(" · ").slice(0, 180);
      return [{ scope: row.target, label }];
    });
  }

  async targets() {
    if (this.#disposed || !this.enabled()) throw new Error("Computer Use unavailable");
    const groups = await Promise.allSettled(["desktop-visual", "remote-desktop"].map(adapter => this.#list(adapter)));
    const targets = groups.flatMap(group => group.status === "fulfilled" ? group.value : []);
    const failure = groups.find(group => group.status === "rejected");
    if (!targets.length && failure) throw failure.reason;
    return targets;
  }

  snapshot(preview: boolean, after?: string) {
    return this.#current?.snapshot(preview, after) ?? null;
  }

  async #open(input: unknown, source: ComputerStreamView["source"], signal?: AbortSignal) {
    const options = streamOpenInput.parse(input);
    if (this.#current?.active || this.#operations) throw new Error("Computer Use busy");
    await this.#current?.close();
    signal?.throwIfAborted();
    if (this.#disposed || !this.enabled()) throw new Error("Computer Use unavailable");
    if (this.#current?.active || this.#operations) throw new Error("Computer Use busy");
    const stream = this.#current = new LiveStream(this.upstream, options, source, async (scope, discoverySignal) => {
      const adapter = scope.startsWith("display:") ? "remote-desktop" : "desktop-visual";
      const target = (await this.#list(adapter, discoverySignal)).find(item => item.scope === scope);
      if (!target) throw new Error("TARGET_GONE");
      return target;
    });
    await stream.ready(signal);
    return stream;
  }

  async command(input: unknown) {
    if (!isRecord(input)) throw new Error("Invalid stream command");
    if (input.operation === "open") {
      await this.#open({ scope: input.scope }, "local");
      return;
    }
    const stream = this.#current;
    if (!stream || stream.view.id !== input.id) throw new Error("Stream changed");
    if (input.operation === "close") await stream.close();
    else stream.control(input);
  }

  async call(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<CallToolResult> {
    signal?.throwIfAborted();
    if (this.#disposed) throw new Error("Computer Use stopped");
    if (name === "computer_stream_open") return (await this.#open(args, "agent", signal)).status();
    const stream = this.#current;
    if (name.startsWith("computer_stream_")) {
      if (!stream || stream.view.source !== "agent" || stream.view.id !== args.stream_id) throw new Error("Unknown hosted stream");
      if (name === "computer_stream_close") await stream.close();
      else if (name === "computer_stream_push") {
        if (!this.enabled() || !stream.active || !stream.session) throw new Error("Stream closed");
        const { stream_id, ...action } = args;
        const sent = stream.session.pushAction(action);
        return result(sent.accepted ? { accepted: true, action_id: sent.action.action_id } : sent);
      } else if (name !== "computer_stream_status") throw new Error("Unsupported stream tool");
      return stream.status();
    }
    if (name === "computer_session" && args.operation === "end") {
      // End also closes the helper's streams. Drain the media channel first,
      // without letting a stale session ID tear down a newer attempt.
      this.#operations++;
      try {
        if (stream?.active) {
          sessionInput.parse(args);
          if (args.session_id) {
            const current = output(await this.upstream(name, { operation: "status" }, signal));
            if (!isRecord(current) || current.session_id !== args.session_id) throw new Error("STALE_SESSION");
          }
        }
        await stream?.close();
        return await this.upstream(name, args, signal);
      } finally { this.#operations--; }
    }
    if (!exclusive.has(name)) return this.upstream(name, args, signal);
    if (stream?.active) throw new Error("Close the realtime stream before using act, run or batch");
    this.#operations++;
    try {
      await stream?.close();
      return await this.upstream(name, args, signal);
    } finally { this.#operations--; }
  }

  async disconnect() { await this.#current?.close("Computer Use disconnected"); }
  async dispose() {
    this.#disposed = true;
    await this.#current?.close();
  }
}
