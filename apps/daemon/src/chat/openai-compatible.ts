import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";
import type { ChatThinkingEffort } from "@micromatrix/control-plane";
import type { Model } from "@earendil-works/pi-ai";
import { normalizeBaseUrl, sanitizeSecret, streamingFetch, uniqueStrings, type ChatProvider, type PiModelBinding } from "./provider.js";

export interface OpenAICompatibleProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  models: readonly string[];
  discoverModels: boolean;
  vision: boolean;
}

function normalizeOpenAIBaseUrl(raw: string): string {
  const normalized = normalizeBaseUrl(raw, "接口地址");
  return normalized
    .replace(/\/chat\/completions$/i, "")
    .replace(/\/models$/i, "")
    .replace(/\/+$/, "");
}

// Keep custom providers independent of their display names. Some APIs use
// "max" for the top level and silently interpret "xhigh" as ordinary high.
function extraHighEffort(baseUrl: string, model: string) {
  const endpoint = baseUrl.replace(/\/v1$/i, "");
  for (const provider of getBuiltinProviders()) {
    const match = getBuiltinModels(provider).find(entry =>
      entry.api === "openai-completions" && entry.baseUrl.replace(/\/v1\/?$/i, "") === endpoint &&
      (entry.id === model || entry.name.toLowerCase().replace(/\s+/g, "-") === model));
    if (match) return match.thinkingLevelMap?.xhigh ?? match.thinkingLevelMap?.max ?? "xhigh";
  }
  return "xhigh";
}

function extractModelIds(payload: unknown): string[] {
  if (Array.isArray(payload)) {
    return payload.map(item => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object" && typeof Reflect.get(item, "id") === "string") {
        return String(Reflect.get(item, "id"));
      }
      return "";
    });
  }
  if (payload && typeof payload === "object") {
    const data = Reflect.get(payload, "data");
    if (Array.isArray(data)) return extractModelIds(data);
  }
  return [];
}

export class OpenAICompatibleProvider implements ChatProvider {
  readonly id: string;
  readonly name: string;
  readonly #baseUrl: string;
  readonly #apiKey: string | undefined;
  readonly #manualModels: string[];
  readonly #discoverModels: boolean;
  readonly #vision: boolean;

  constructor(config: OpenAICompatibleProviderConfig) {
    this.id = config.id.trim();
    this.name = config.name.trim() || this.id;
    this.#baseUrl = normalizeOpenAIBaseUrl(config.baseUrl);
    this.#apiKey = config.apiKey?.trim() || undefined;
    this.#manualModels = uniqueStrings(config.models);
    this.#discoverModels = config.discoverModels;
    this.#vision = config.vision;
  }

  async models(signal: AbortSignal): Promise<string[]> {
    if (!this.#discoverModels) return [...this.#manualModels];
    const headers: Record<string, string> = { accept: "application/json" };
    if (this.#apiKey) headers.authorization = `Bearer ${this.#apiKey}`;
    try {
      const response = await fetch(`${this.#baseUrl}/models`, { signal, headers });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        const hint = body ? sanitizeSecret(body.replace(/\s+/g, " "), this.#apiKey) : "";
        throw new Error(hint
          ? `拉取模型列表失败（HTTP ${response.status}）：${hint}`
          : `拉取模型列表失败（HTTP ${response.status}），请检查接口地址和 API Key。`);
      }
      const payload = await response.json();
      const discovered = extractModelIds(payload);
      return uniqueStrings([...this.#manualModels, ...discovered]);
    } catch (error) {
      if (this.#manualModels.length) return [...this.#manualModels];
      if (error instanceof Error) {
        throw new Error(sanitizeSecret(error.message, this.#apiKey) || "无法连接模型端点，请检查接口地址和网络状态。");
      }
      throw new Error("无法连接模型端点，请检查接口地址和网络状态。");
    }
  }

  async resolve(name: string, _withTools: boolean, _signal: AbortSignal, thinkingEffort: ChatThinkingEffort = "default"): Promise<PiModelBinding> {
    const wireEffort = thinkingEffort === "xhigh" ? extraHighEffort(this.#baseUrl, name) : thinkingEffort;
    const model: Model<"openai-completions"> = {
      id: name,
      name,
      provider: this.id,
      baseUrl: this.#baseUrl,
      api: "openai-completions",
      input: this.#vision ? ["text", "image"] : ["text"],
      reasoning: false,
      contextWindow: 128000,
      maxTokens: 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: {
        supportsStore: false,
        supportsDeveloperRole: false,
        maxTokensField: "max_tokens",
        supportsReasoningEffort: false,
        requiresToolResultName: false,
      },
    };
    return {
      model,
      stream: (_, context, options) => streamSimple(model, context, {
        ...options,
        apiKey: this.#apiKey || "unused",
        maxRetries: 0,
        fetch: streamingFetch(options?.fetch),
        maxTokens: model.maxTokens,
        ...(wireEffort !== "default" ? { onPayload: (payload: unknown) => ({ ...(payload as object), reasoning_effort: wireEffort }) } : {}),
      }),
    };
  }
}
