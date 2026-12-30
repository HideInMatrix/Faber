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

const DEFAULT_CONTEXT_WINDOW = 128000;
const MIN_CONTEXT_WINDOW = 2048;
const DEFAULT_MAX_OUTPUT_CAP = 32768;

export interface OpenAIModelLimits {
  contextWindow?: number;
  maxTokens?: number;
}

function positiveInt(value: unknown, min = 1): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min ? value : undefined;
}

function firstPositiveInt(values: readonly unknown[], min = 1): number | undefined {
  for (const value of values) {
    const parsed = positiveInt(value, min);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

function extractModelLimits(payload: unknown): Map<string, OpenAIModelLimits> {
  const limits = new Map<string, OpenAIModelLimits>();
  const items = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray(Reflect.get(payload, "data"))
      ? (Reflect.get(payload, "data") as unknown[])
      : [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const id = Reflect.get(item, "id");
    if (typeof id !== "string" || !id.trim()) continue;
    const topProvider = Reflect.get(item, "top_provider");
    const topObj = topProvider && typeof topProvider === "object" ? topProvider : undefined;
    const contextWindow = firstPositiveInt([
      Reflect.get(item, "context_length"),
      Reflect.get(item, "context_window"),
      Reflect.get(item, "max_model_len"),
      Reflect.get(item, "loaded_context_length"),
      Reflect.get(item, "max_context_length"),
      Reflect.get(item, "max_context_tokens"),
      Reflect.get(item, "n_ctx"),
      Reflect.get(item, "input_token_limit"),
      topObj ? Reflect.get(topObj, "context_length") : undefined,
    ], 1024);
    const maxTokens = firstPositiveInt([
      Reflect.get(item, "max_completion_tokens"),
      Reflect.get(item, "max_output_tokens"),
      Reflect.get(item, "output_token_limit"),
      topObj ? Reflect.get(topObj, "max_completion_tokens") : undefined,
      Reflect.get(item, "max_tokens"),
    ], 1);
    if (contextWindow !== undefined || maxTokens !== undefined) {
      limits.set(id, {
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(maxTokens !== undefined ? { maxTokens } : {}),
      });
    }
  }
  return limits;
}

function toModelLimits(entry: { contextWindow?: unknown; maxTokens?: unknown }): OpenAIModelLimits | undefined {
  const contextWindow = positiveInt(entry.contextWindow, 1024);
  const maxTokens = positiveInt(entry.maxTokens, 1);
  if (contextWindow === undefined && maxTokens === undefined) return undefined;
  return {
    ...(contextWindow !== undefined ? { contextWindow } : {}),
    ...(maxTokens !== undefined ? { maxTokens } : {}),
  };
}

function lookupBuiltinModelLimits(baseUrl: string, model: string): OpenAIModelLimits | undefined {
  const endpoint = baseUrl.replace(/\/v1$/i, "");
  const target = model.trim().toLowerCase();
  const shortTarget = target.includes("/") ? target.slice(target.lastIndexOf("/") + 1) : target;

  let endpointFuzzy: OpenAIModelLimits | undefined;
  let globalExact: OpenAIModelLimits | undefined;
  let globalFuzzy: OpenAIModelLimits | undefined;

  for (const provider of getBuiltinProviders()) {
    for (const entry of getBuiltinModels(provider)) {
      const entryId = entry.id.toLowerCase();
      const normalizedName = entry.name.toLowerCase().replace(/\s+/g, "-");
      const exactId = entryId === target;
      const fuzzyMatch = normalizedName === target || entryId === shortTarget || entryId.endsWith(`/${shortTarget}`);
      if (!exactId && !fuzzyMatch) continue;
      const found = toModelLimits(entry);
      if (!found) continue;
      const sameEndpoint = entry.baseUrl.replace(/\/v1\/?$/i, "") === endpoint;
      if (sameEndpoint && exactId) return found;
      if (sameEndpoint && !endpointFuzzy) endpointFuzzy = found;
      if (exactId && !globalExact) globalExact = found;
      if (!globalFuzzy) globalFuzzy = found;
    }
  }
  return endpointFuzzy ?? globalExact ?? globalFuzzy;
}

export function resolveOpenAIModelLimits(
  baseUrl: string,
  model: string,
  discovered?: OpenAIModelLimits,
): { contextWindow: number; maxTokens: number } {
  const catalog = lookupBuiltinModelLimits(baseUrl, model);
  const contextWindow = Math.max(
    MIN_CONTEXT_WINDOW,
    discovered?.contextWindow ?? catalog?.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
  );
  const maxTokens = discovered?.maxTokens
    ?? catalog?.maxTokens
    ?? Math.min(DEFAULT_MAX_OUTPUT_CAP, Math.floor(contextWindow / 2));
  return { contextWindow, maxTokens };
}

export class OpenAICompatibleProvider implements ChatProvider {
  readonly id: string;
  readonly name: string;
  readonly #baseUrl: string;
  readonly #apiKey: string | undefined;
  readonly #manualModels: string[];
  readonly #discoverModels: boolean;
  readonly #vision: boolean;
  readonly #discoveredLimits = new Map<string, OpenAIModelLimits>();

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
        const hint = body ? sanitizeSecret(body, this.#apiKey) : "";
        throw new Error(hint
          ? `拉取模型列表失败（HTTP ${response.status}）：${hint}`
          : `拉取模型列表失败（HTTP ${response.status}），请检查接口地址和 API Key。`);
      }
      const payload = await response.json();
      for (const [id, limits] of extractModelLimits(payload)) {
        this.#discoveredLimits.set(id, limits);
      }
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
    const { contextWindow, maxTokens } = resolveOpenAIModelLimits(this.#baseUrl, name, this.#discoveredLimits.get(name));
    const model: Model<"openai-completions"> = {
      id: name,
      name,
      provider: this.id,
      baseUrl: this.#baseUrl,
      api: "openai-completions",
      input: this.#vision ? ["text", "image"] : ["text"],
      reasoning: false,
      contextWindow,
      maxTokens,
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
      stream: (_, context, options, onFailure) => streamSimple(model, context, {
        ...options,
        apiKey: this.#apiKey || "unused",
        maxRetries: 0,
        fetch: streamingFetch(options?.fetch, onFailure),
        onPayload: (payload, currentModel) => {
          const next: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
          if (options?.maxTokens === undefined) {
            delete next.max_tokens;
            delete next.max_completion_tokens;
          }
          if (wireEffort !== "default") {
            next.reasoning_effort = wireEffort;
          }
          return options?.onPayload ? options.onPayload(next, currentModel) : next;
        },
      }),
    };
  }
}
