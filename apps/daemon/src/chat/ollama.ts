import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import type { ChatThinkingEffort, ChatThinkingLevel } from "@micromatrix/control-plane";
import type { Model } from "@earendil-works/pi-ai";
import { normalizeBaseUrl, sanitizeSecret, streamingFetch, uniqueStrings, type ChatProvider, type PiModelBinding } from "./provider.js";

const DEFAULT_ORIGIN = "http://127.0.0.1:11434";

// /api/show may declare named levels, a boolean toggle, or no metadata.
// Only advertise levels we can send back under their exact wire names.
function namedLevels(values: unknown): Partial<Record<ChatThinkingLevel, string>> | undefined {
  if (!Array.isArray(values)) return undefined;
  const levels: Partial<Record<ChatThinkingLevel, string>> = {};
  for (const level of ["low", "medium", "high", "xhigh"] as const) {
    if (values.includes(level)) levels[level] = level;
  }
  if (!levels.xhigh && values.includes("max")) levels.xhigh = "max";
  return levels;
}

export interface OllamaProviderConfig {
  id?: string;
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  models?: readonly string[];
  discoverModels?: boolean;
  vision?: boolean;
}

function normalizeOllamaOrigin(raw?: string): string {
  if (!raw || !raw.trim()) return DEFAULT_ORIGIN;
  const normalized = normalizeBaseUrl(raw, "Ollama 地址");
  return normalized.replace(/\/v1$/i, "").replace(/\/+$/, "");
}

export class OllamaProvider implements ChatProvider {
  readonly id: string;
  readonly name: string;
  readonly #origin: string;
  readonly #apiKey: string | undefined;
  readonly #manualModels: string[];
  readonly #discoverModels: boolean;
  readonly #vision: boolean;

  constructor(config: OllamaProviderConfig = {}) {
    this.id = config.id?.trim() || "Ollama";
    this.name = config.name?.trim() || this.id;
    this.#origin = normalizeOllamaOrigin(config.baseUrl);
    this.#apiKey = config.apiKey?.trim() || undefined;
    this.#manualModels = uniqueStrings(config.models ?? []);
    this.#discoverModels = config.discoverModels ?? true;
    this.#vision = Boolean(config.vision);
  }

  async #request(path: string, signal: AbortSignal, body?: object): Promise<unknown> {
    const headers: Record<string, string> = {};
    if (body) headers["content-type"] = "application/json";
    if (this.#apiKey) headers.authorization = `Bearer ${this.#apiKey}`;
    const response = await fetch(`${this.#origin}/api/${path}`, {
      redirect: "error",
      signal,
      headers,
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    }).catch((error: unknown) => {
      const detail = error instanceof Error ? sanitizeSecret(error.message, this.#apiKey) : "";
      throw new Error(detail ? `无法连接 Ollama（${this.#origin}），请检查服务地址和网络状态。` : "无法连接 Ollama，请启动 Ollama 后刷新。");
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Ollama 请求失败（HTTP ${response.status}），请检查模型和工具支持情况。`);
    }
    return response.json();
  }

  async models(signal: AbortSignal): Promise<string[]> {
    if (!this.#discoverModels) return [...this.#manualModels];
    try {
      const data = await this.#request("tags", signal) as { models?: Array<{ name?: string }> };
      const discovered = Array.isArray(data?.models)
        ? data.models.map(item => typeof item?.name === "string" ? item.name : "")
        : [];
      return uniqueStrings([...this.#manualModels, ...discovered]);
    } catch (error) {
      if (this.#manualModels.length) return [...this.#manualModels];
      throw error;
    }
  }

  async #capabilities(name: string, signal: AbortSignal) {
    try {
      const info = await this.#request("show", AbortSignal.any([signal, AbortSignal.timeout(8000)]), { model: name }) as {
        capabilities?: string[]; thinking?: { values?: unknown };
      };
      const capabilities = Array.isArray(info?.capabilities) ? info.capabilities : undefined;
      const levels = namedLevels(info?.thinking?.values) ?? (capabilities && !capabilities.includes("thinking") ? {} : undefined);
      return { capabilities, levels };
    } catch {
      // Remote/proxied Ollama models may not support /api/show.
    }
    return { capabilities: undefined, levels: undefined };
  }

  async thinkingEfforts(name: string, signal: AbortSignal): Promise<ChatThinkingEffort[] | null> {
    const { levels } = await this.#capabilities(name, signal);
    return levels ? ["default", "none", ...Object.keys(levels) as ChatThinkingLevel[]] : null;
  }

  async resolve(name: string, _withTools: boolean, signal: AbortSignal, thinkingEffort: ChatThinkingEffort = "default"): Promise<PiModelBinding> {
    const { capabilities, levels } = await this.#capabilities(name, signal);
    const supportsVision = this.#vision || Boolean(capabilities?.includes("vision"));
    let wireEffort: string | undefined;
    if (thinkingEffort === "none") {
      if (!capabilities || capabilities.includes("thinking")) wireEffort = "none";
    } else if (thinkingEffort !== "default") {
      wireEffort = levels ? levels[thinkingEffort] : thinkingEffort;
      if (!wireEffort) throw new Error("当前模型不支持所选思考强度，请刷新模型列表。");
    }
    const model: Model<"openai-completions"> = {
      id: name,
      name,
      provider: this.id,
      baseUrl: `${this.#origin}/v1`,
      api: "openai-completions",
      input: supportsVision ? ["text", "image"] : ["text"],
      reasoning: false,
      contextWindow: 32768,
      maxTokens: 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: {
        supportsStore: false,
        supportsDeveloperRole: false,
        maxTokensField: "max_tokens",
        supportsReasoningEffort: false,
        requiresToolResultName: true,
      },
    };
    return {
      model,
      ...(capabilities ? { supportsTools: capabilities.includes("tools") } : {}),
      stream: (_, context, options) => streamSimple(model, context, {
        ...options,
        apiKey: this.#apiKey || "ollama",
        maxRetries: 0,
        maxTokens: model.maxTokens,
        fetch: streamingFetch((url, init) => (options?.fetch ?? fetch)(url, { ...init, redirect: "error" })),
        onPayload: payload => ({
          ...(payload as object),
          ...(wireEffort ? { reasoning_effort: wireEffort } : {}),
        }),
      }),
    };
  }
}
