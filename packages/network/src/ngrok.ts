import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertExecutable, ManagedProcess } from "./process.js";
import {
  providerResult,
  type NetworkProvider,
  type NetworkProviderContext,
  type NetworkProviderResult,
  type NgrokProviderOptions,
} from "./types.js";

function startedUrl(line: string): string | undefined {
  try {
    const event = JSON.parse(line);
    if (event.msg !== "started tunnel" || typeof event.url !== "string") return undefined;
    const url = new URL(event.url);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port) return undefined;
    return url.origin;
  } catch { return undefined; }
}

export class NgrokNetworkProvider implements NetworkProvider {
  readonly key = "ngrok";
  readonly #options: NgrokProviderOptions;
  #process: ManagedProcess | undefined;
  #directory: string | undefined;

  constructor(options: NgrokProviderOptions) {
    this.#options = options;
  }

  async preflight(): Promise<void> {
    if (!this.#options.executable) throw Error("请先在「关于」页面安装 ngrok 组件");
    if (!this.#options.authToken?.trim()) throw Error("ngrok Auth Token is required");
    if (this.#options.publicUrl) {
      const url = new URL(this.#options.publicUrl);
      if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port) throw Error("ngrok 公网域名必须是 HTTPS 地址");
    }
    await assertExecutable(this.#options.executable);
  }

  async start(context: NetworkProviderContext): Promise<NetworkProviderResult> {
    context.signal?.throwIfAborted();
    await this.preflight();
    context.signal?.throwIfAborted();
    const token = this.#options.authToken!.trim();
    this.#directory = await mkdtemp(join(tmpdir(), "faber-ngrok-"));
    const config = join(this.#directory, "ngrok.yml");
    await writeFile(config, 'version: "3"\nagent:\n  web_addr: false\n  update_check: false\n', { mode: 0o600 });
    context.signal?.throwIfAborted();
    this.#process = new ManagedProcess(context.logger);
    const args = ["http", "--log=stdout", "--log-format=json", "--inspect=false", "--config", config];
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^(NGROK_|NODE_AUTH_TOKEN$|MICROMATRIX_.*(?:TOKEN|PASSWORD|SECRET|KEY)|DYLD_|LD_)/i.test(key)) delete env[key];
    env.NGROK_AUTHTOKEN = token;
    if (this.#options.publicUrl) args.push("--url", this.#options.publicUrl);
    args.push(context.localBaseUrl);
    this.#process.start(this.#options.executable, args, "ngrok", { env, redact: token });
    const line = await this.#process.waitFor(candidate => {
      const url = startedUrl(candidate);
      return Boolean(url && (!this.#options.publicUrl || url === new URL(this.#options.publicUrl).origin));
    }, 30000, "ngrok started tunnel event", context.signal);
    const publicUrl = startedUrl(line)!;
    this.#process.monitorUnexpectedExit(context.onUnexpectedExit);
    return providerResult(this.key, publicUrl, "ngrok");
  }

  async stop(force = false): Promise<void> {
    const process = this.#process;
    this.#process = undefined;
    const directory = this.#directory;
    this.#directory = undefined;
    try { await process?.stop(force); }
    finally { if (directory) await rm(directory, { recursive: true, force: true }); }
  }
}
