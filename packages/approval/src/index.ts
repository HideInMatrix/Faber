import { randomUUID } from "node:crypto";

export type ApprovalMode = "safe" | "trusted" | "dangerous";
export type ComputerPermission = "computer_control";
export type ApprovalDecision = "deny" | "once" | "session";
export type ApprovalReviewDecision = "allow" | "deny" | "ask";
export type ApprovalReviewer = (request: ToolApprovalRequest, signal: AbortSignal) => Promise<ApprovalReviewDecision>;

export interface ToolExecutionContext {
  readonly authentication: "anonymous" | "static_bearer" | "oauth";
  readonly subjectId: string;
  readonly sessionId: string;
  readonly clientId?: string;
  readonly clientName?: string;
}

export interface ToolApprovalRequest {
  readonly requestId: string;
  readonly toolName: string;
  readonly permission: "workspace_write" | "shell_execute" | "open_world" | ComputerPermission;
  readonly reason: string;
  readonly canGrantSession: boolean;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly context: ToolExecutionContext;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface ToolExecutionGate {
  authorize(
    toolName: string,
    args: Readonly<Record<string, unknown>>,
    context?: ToolExecutionContext,
    signal?: AbortSignal,
  ): Promise<void>;
}

type ApprovalOutcome = "allowed" | "denied" | "timed_out" | "cancelled" | "stopped";

export interface ApprovalEvent {
  readonly requestId: string;
  readonly toolName: string;
  readonly permission: ToolApprovalRequest["permission"];
  readonly sessionId: string;
  readonly outcome: "reviewing" | "queued" | ApprovalOutcome;
  readonly source?: "ai";
}

interface PendingApproval {
  readonly request: ToolApprovalRequest;
  readonly settle: (outcome: ApprovalOutcome) => void;
}

const READ_ONLY = new Set(["read", "grep", "find", "ls", "capabilities_search"]);
const WRITES = new Set(["edit", "write"]);
const LOCAL_CONTEXT: ToolExecutionContext = Object.freeze({
  authentication: "anonymous",
  subjectId: "local-anonymous",
  sessionId: "local-anonymous",
  clientName: "Local client",
});

export class ApprovalPolicy implements ToolExecutionGate {
  #mode: ApprovalMode;
  readonly #timeoutMs: number;
  readonly #pending = new Map<string, PendingApproval>();
  readonly #sessionAllowed = new Set<string>();
  readonly #computerAllowed = new Set<string>();
  #reviewLifetime = new AbortController();
  #computerReviewLifetime = new AbortController();
  readonly #onEvent: ((event: ApprovalEvent) => void) | undefined;

  constructor(mode: ApprovalMode = "safe", timeoutMs = 120_000, onEvent?: (event: ApprovalEvent) => void) {
    this.#mode = mode;
    this.#timeoutMs = timeoutMs;
    this.#onEvent = onEvent;
  }

  readonly #listeners = new Set<(event: ApprovalEvent) => void>();

  observe(listener: (event: ApprovalEvent) => void) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get mode(): ApprovalMode {
    return this.#mode;
  }

  setMode(mode: ApprovalMode): void {
    if (this.#mode === mode) return;
    this.#mode = mode;
    this.resetSession();
  }

  resetComputer(): void {
    this.#computerReviewLifetime.abort();
    this.#computerReviewLifetime = new AbortController();
    this.#computerAllowed.clear();
    for (const pending of this.#pending.values()) {
      if (pending.request.permission.startsWith("computer_")) pending.settle("stopped");
    }
  }

  requests(): readonly ToolApprovalRequest[] {
    return [...this.#pending.values()].map(({ request }) => request);
  }

  respond(requestId: string, decision: ApprovalDecision): boolean {
    if (!["deny", "once", "session"].includes(decision)) return false;
    const pending = this.#pending.get(requestId);
    if (!pending) return false;
    if (Date.now() / 1_000 >= pending.request.expiresAt) {
      pending.settle("timed_out");
      return false;
    }
    if (decision === "session") {
      if (!pending.request.canGrantSession) return false;
      const {permission, context} = pending.request;
      const grants = permission.startsWith("computer_") ? this.#computerAllowed : this.#sessionAllowed;
      const key = this.#sessionKey(context, permission);
      grants.add(key);
      if (permission.startsWith("computer_")) {
        for (const other of this.#pending.values()) {
          if (other !== pending && other.request.permission === permission &&
              this.#sessionKey(other.request.context, permission) === key) other.settle("allowed");
        }
      }
    }
    pending.settle(decision === "deny" ? "denied" : "allowed");
    return true;
  }

  async authorize(
    toolName: string,
    args: Readonly<Record<string, unknown>>,
    context: ToolExecutionContext = LOCAL_CONTEXT,
    signal?: AbortSignal,
    // Only the owner of the built-in connection may supply this classification.
    computer?: ComputerPermission,
    reviewer?: ApprovalReviewer,
  ): Promise<void> {
    if (signal?.aborted) throw new Error(`Tool approval cancelled: ${toolName} (client disconnected or cancelled)`);
    const permission = computer ?? this.#permission(toolName);
    if (!permission || this.#allowed(permission, context)) return;
    let request: ToolApprovalRequest = {
      requestId: randomUUID(),
      toolName,
      permission,
      reason: this.#reason(permission),
      // Anonymous MCP and static bearer credentials share a principal across
      // clients. Only local chat threads and individual OAuth sessions are scoped.
      canGrantSession: Boolean(context.sessionId && (
        (context.authentication === "anonymous" && context.subjectId === "faber-local") ||
        (context.authentication === "oauth" && context.clientId)
      )),
      arguments: this.#redact(args),
      context: Object.freeze({ ...context }),
      createdAt: Date.now() / 1_000,
      expiresAt: (Date.now() + this.#timeoutMs) / 1_000,
    };
    // AI review is separate from a human's explicit session grant. AI can
    // decide this one invocation, but cannot create a durable blanket grant.
    if (this.#mode === "trusted" && reviewer) {
      this.#event(request, "reviewing", "ai");
      const lifetime = permission === "computer_control" ? this.#computerReviewLifetime.signal : this.#reviewLifetime.signal;
      const timeout = AbortSignal.timeout(20_000);
      const reviewSignal = AbortSignal.any([lifetime, timeout, ...(signal ? [signal] : [])]);
      let decision: ApprovalReviewDecision = "ask";
      let onAbort: (() => void) | undefined;
      try {
        decision = await Promise.race([
          Promise.resolve().then(() => reviewer(request, reviewSignal)),
          new Promise<ApprovalReviewDecision>(resolve => {
            onAbort = () => resolve("ask");
            if (reviewSignal.aborted) onAbort();
            else reviewSignal.addEventListener("abort", onAbort, { once: true });
          }),
        ]);
      } catch { /* Unavailable or malformed reviewer: ask the human. */ }
      finally { if (onAbort) reviewSignal.removeEventListener("abort", onAbort); }
      if (lifetime.aborted || signal?.aborted) {
        this.#event(request, "cancelled", "ai");
        throw new Error(`Tool approval cancelled: ${toolName} (approval scope changed)`);
      }
      if (!timeout.aborted && decision === "allow") { this.#event(request, "allowed", "ai"); return; }
      if (!timeout.aborted && decision === "deny") {
        this.#event(request, "denied", "ai");
        throw new Error(`Tool approval denied by AI review: ${toolName}`);
      }
      if (this.#allowed(permission, context)) return;
      // Give the human the full normal response window after AI review.
      request = {...request, createdAt: Date.now() / 1_000, expiresAt: (Date.now() + this.#timeoutMs) / 1_000};
    }
    const outcome = await new Promise<ApprovalOutcome>((resolve) => {
      const settle = (result: ApprovalOutcome) => {
        if (!this.#pending.has(request.requestId)) return;
        this.#pending.delete(request.requestId);
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        this.#event(request, result);
        resolve(result);
      };
      const cancel = () => settle("cancelled");
      const timer = setTimeout(() => settle("timed_out"), this.#timeoutMs);
      this.#pending.set(request.requestId, { request, settle });
      signal?.addEventListener("abort", cancel, { once: true });
      this.#event(request, "queued");
    });
    if (outcome === "allowed") return;
    const details: Record<Exclude<ApprovalOutcome, "allowed">, string> = {
      denied: "denied by the user",
      timed_out: "timed out waiting for desktop approval; open the desktop app and retry",
      cancelled: "cancelled by the client or connection; retry and keep the call open",
      stopped: "cancelled because the runtime stopped",
    };
    throw new Error(`Tool approval ${details[outcome]}: ${toolName}`);
  }

  dispose(): void {
    this.resetSession();
  }

  resetSession(): void {
    this.#reviewLifetime.abort();
    this.#reviewLifetime = new AbortController();
    for (const pending of this.#pending.values()) {
      pending.settle("stopped");
    }
    this.#pending.clear();
    this.#sessionAllowed.clear();
    this.resetComputer();
  }

  #event(request: ToolApprovalRequest, outcome: ApprovalEvent["outcome"], source?: "ai"): void {
    // Audit metadata only: never send command contents or secrets to logs.
    const event: ApprovalEvent = { requestId: request.requestId, toolName: request.toolName,
      permission: request.permission, sessionId: request.context.sessionId, outcome, ...(source ? { source } : {}) };
    this.#onEvent?.(event);
    for (const listener of this.#listeners) {
      try { listener(event); } catch { /* Presentation cannot change an approval decision. */ }
    }
  }

  #reason(permission: ToolApprovalRequest["permission"]): string {
    if (permission === "computer_control") return "会话授权允许 AI 发现、启动、切换并操作应用窗口及屏幕。完整控制模式下，Faber 会在本机实时预览主屏幕，直到操控结束。移动鼠标可接管，双按 Esc 急停。";
    if (permission === "shell_execute") return "模型请求执行本地 shell 命令。";
    if (permission === "workspace_write") return "模型请求修改 Workspace 文件。";
    return "模型请求执行可访问外部环境的操作。";
  }

  #permission(toolName: string): ToolApprovalRequest["permission"] | undefined {
    if (READ_ONLY.has(toolName)) return undefined;
    if (WRITES.has(toolName)) return "workspace_write";
    if (toolName === "bash") return "shell_execute";
    return "open_world";
  }

  #allowed(permission: ToolApprovalRequest["permission"], context: ToolExecutionContext): boolean {
    if (this.#mode === "dangerous") return true;
    if (permission.startsWith("computer_")) return this.#computerAllowed.has(this.#sessionKey(context, permission));
    if (this.#sessionAllowed.has(this.#sessionKey(context, permission))) return true;
    return false;
  }

  #sessionKey(context: ToolExecutionContext, permission: ToolApprovalRequest["permission"]): string {
    return JSON.stringify([context.authentication, context.subjectId, context.clientId, context.sessionId, permission]);
  }

  #redact(args: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
    return this.#redactValue(args) as Readonly<Record<string, unknown>>;
  }

  #redactValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.#redactValue(item));
    if (typeof value === "string" && /(?:bearer\s+|(?:passw(?:or)?d|token|secret|api[-_]?key|authorization|cookie|credential)\b["']?\s*[:=\s]|(?:sk-|gh[pousr]_|AKIA)[\w-]{8,}|-----BEGIN|:\/\/[^\s/]+@|[A-Za-z0-9+/]{128,}|(?:<|&lt;)think(?:ing)?(?:>|&gt;))/i.test(value)) return "[REDACTED]";
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      /token|password|passwd|secret|key|authorization|cookie|credential|signature|base64/i.test(key) ? "[REDACTED]" : this.#redactValue(item),
    ]));
  }
}
