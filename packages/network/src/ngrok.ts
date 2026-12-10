import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { isSea } from "node:sea";
import type { Session, Listener, SessionBuilder } from "@ngrok/ngrok";
import { providerResult, type NetworkProvider, type NetworkProviderContext, type NetworkProviderResult, type NgrokProviderOptions } from "./types.js";

type Sdk = { SessionBuilder: new () => SessionBuilder };
export function loadNgrokSdk(): Sdk {
  const require = createRequire(import.meta.url);
  if (!isSea()) return require("@ngrok/ngrok") as Sdk;
  const dir = dirname(process.execPath);
  const resources = basename(dir) === "MacOS" ? join(dir, "../Resources") : basename(dir) === "binaries" ? join(dir, "../resources") : dir;
  const platform = ({ "darwin-arm64": "darwin-arm64", "darwin-x64": "darwin-x64", "win32-x64": "win32-x64-msvc", "linux-x64": "linux-x64-gnu" } as Record<string, string>)[`${process.platform}-${process.arch}`];
  if (!platform) throw new Error("Unsupported packaged ngrok platform");
  // Directly load the pinned SDK's N-API binding. Its JS entry point otherwise
  // searches parent node_modules (including for a universal macOS binary).
  return require(join(resources, "automation/ngrok-sdk", `ngrok.${platform}.node`)) as Sdk;
}

function httpsOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port)
    throw new Error("ngrok requires an HTTPS public origin without a path or custom port");
  return url.origin;
}

// Do not expose SDK errors containing credentials or request details.
function sdkError(error: unknown, stage: string): Error {
  const code = /\bERR_NGROK_\d+\b/.exec(error instanceof Error ? error.message : String(error))?.[0];
  return new Error(`ngrok ${stage} failed${code ? ` (${code})` : ""}; check Auth Token, domain and network connectivity`);
}
type Attempt = { abort: AbortController; session?: Session; listener?: Listener; closing?: Promise<void>; };

export class NgrokNetworkProvider implements NetworkProvider {
  readonly key = "ngrok";
  #attempt: Attempt | undefined;
  constructor(private readonly options: NgrokProviderOptions, private readonly load: () => Sdk = loadNgrokSdk) {}

  async preflight(): Promise<void> {
    if (!(this.options.authToken || process.env.NGROK_AUTHTOKEN)?.trim()) throw new Error("ngrok Auth Token is required");
    if (this.options.publicUrl) httpsOrigin(this.options.publicUrl);
    try { this.load(); } catch { throw new Error("Bundled ngrok SDK could not be loaded"); }
  }

  async start(context: NetworkProviderContext): Promise<NetworkProviderResult> {
    context.signal?.throwIfAborted();
    if (this.#attempt) throw new Error("ngrok is already starting or running");
    await this.preflight();
    context.signal?.throwIfAborted();
    if (this.#attempt) throw new Error("ngrok is already starting or running");
    const attempt: Attempt = { abort: new AbortController() };
    this.#attempt = attempt;
    const abort = () => attempt.abort.abort(context.signal?.reason);
    context.signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => attempt.abort.abort(new Error("ngrok startup timed out")), 30000);
    let rejectAbort: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      rejectAbort = () => reject(attempt.abort.signal.reason);
      attempt.abort.signal.addEventListener("abort", rejectAbort, { once: true });
      if (attempt.abort.signal.aborted) rejectAbort();
    });
    const open = async () => {
      const builder = new (this.load().SessionBuilder)();
      builder.authtoken((this.options.authToken || process.env.NGROK_AUTHTOKEN)!.trim());
      builder.clientInfo("faber", "1");
      // SDK reconnects after transient loss; the existing public health monitor
      // reports outages. A terminal forwarding exit is handled below.
      builder.handleStopCommand(() => {
        if (!attempt.abort.signal.aborted && this.#attempt === attempt)
          context.onUnexpectedExit(new Error("ngrok session stopped remotely"));
      });
      const session = await builder.connect().catch(error => { throw sdkError(error, "session connection"); });
      if (attempt.abort.signal.aborted) {
        await session.close().catch(() => {});
        attempt.abort.signal.throwIfAborted();
      }
      attempt.session = session;
      const endpoint = session.httpEndpoint().scheme("HTTPS");
      const requested = this.options.publicUrl ? httpsOrigin(this.options.publicUrl) : undefined;
      if (requested) endpoint.domain(new URL(requested).hostname);
      const listener = await endpoint.listenAndForward(context.localBaseUrl).catch(error => { throw sdkError(error, "endpoint creation"); });
      if (attempt.abort.signal.aborted) {
        await listener.close().catch(() => {});
        attempt.abort.signal.throwIfAborted();
      }
      attempt.listener = listener;
      const url = httpsOrigin(listener.url() ?? "");
      if (requested && url !== requested) throw new Error("ngrok returned a different public domain");
      const ended = () => {
        if (!attempt.abort.signal.aborted && this.#attempt === attempt)
          context.onUnexpectedExit(new Error("ngrok forwarding stopped unexpectedly"));
      };
      void listener.join().then(ended, ended);
      context.logger.log("info", "Owned ngrok SDK endpoint connected");
      return providerResult(this.key, url, "ngrok");
    };
    try {
      return await Promise.race([open(), cancelled]);
    } catch (error) {
      if (this.#attempt === attempt) await this.stop().catch(() => {});
      throw error;
    } finally {
      clearTimeout(timeout);
      context.signal?.removeEventListener("abort", abort);
      if (rejectAbort) attempt.abort.signal.removeEventListener("abort", rejectAbort);
    }
  }

  async stop(_force = false): Promise<void> {
    const attempt = this.#attempt;
    if (!attempt) return;
    attempt.abort.abort();
    // Close only the owned session, never global disconnect()/kill().
    if (!attempt.closing) {
      attempt.closing = (async () => {
        // Closing the listener also drops the SDK's global listener reference.
        // Close the session even when the listener RPC fails.
        const listener = attempt.listener;
        const session = attempt.session;
        if (listener || session) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const close = async () => {
            const failures: unknown[] = [];
            await Promise.all([
              listener?.close().catch(error => { failures.push(error); }),
              session?.close().catch(error => { failures.push(error); }),
            ]);
            if (failures.length) throw sdkError(failures[0], "session close");
          };
          try {
            await Promise.race([close(), new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("ngrok session close timed out")), 5000);
            })]);
          } finally { clearTimeout(timer); }
        }
      })();
    }
    try { await attempt.closing; }
    finally { if (this.#attempt === attempt) this.#attempt = undefined; }
  }
}
