import { getSupportedThinkingLevels, type Model } from "@earendil-works/pi-ai";
import { streamSimple as anthropic } from "@earendil-works/pi-ai/api/anthropic-messages";
import { streamSimple as google } from "@earendil-works/pi-ai/api/google-generative-ai";
import { streamSimple as responses } from "@earendil-works/pi-ai/api/openai-responses";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import type { ChatProviderKind, ChatThinkingEffort } from "@micromatrix/control-plane";
import { sanitizeSecret, streamingFetch, uniqueStrings, type ChatProvider, type PiModelBinding } from "./provider.js";

type Protocol = Exclude<ChatProviderKind, "ollama" | "openai-compatible">;
const catalog = {
  "anthropic-messages": "anthropic",
  "google-generative-ai": "google",
  "openai-responses": "openai",
} as const satisfies Record<Protocol, string>;

interface NativeConfig {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  models: string[];
  discoverModels: boolean;
  vision: boolean;
}

export class NativeProvider implements ChatProvider {
  readonly id: string;
  readonly name: string;
  readonly #base: string;

  constructor(private readonly api: Protocol, private readonly config: NativeConfig) {
    this.id = config.id;
    this.name = config.name;
    this.#base = api === "anthropic-messages" ? config.baseUrl.replace(/\/v1$/, "") : config.baseUrl;
  }

  async models(signal: AbortSignal) {
    const { models, discoverModels, apiKey } = this.config;
    if (!discoverModels) return [...models];
    const headers = new Headers();
    if (this.api === "anthropic-messages") {
      headers.set("anthropic-version", "2023-06-01");
      if (apiKey) headers.set("x-api-key", apiKey);
    } else if (this.api === "google-generative-ai") {
      if (apiKey) headers.set("x-goog-api-key", apiKey);
    } else if (apiKey) headers.set("Authorization", "Bearer " + apiKey);
    const url = new URL(this.#base + (this.api === "anthropic-messages" ? "/v1/models" : "/models"));
    const found: string[] = [];
    try {
      const gemini = this.api === "google-generative-ai";
      const cursor = gemini ? "pageToken" : "after_id";
      for (let page = 0; page < 20; page++) {
        const response = await fetch(url, { headers, signal, redirect: "error" });
        if (!response.ok) throw new Error("HTTP " + response.status + " " + await response.text());
        const data = await response.json() as Record<string, unknown>;
        const rows = gemini ? data.models : data.data;
        if (!Array.isArray(rows)) throw new Error("模型列表格式无效");
        for (const row of rows) {
          if (gemini && Array.isArray(row?.supportedGenerationMethods) &&
              !row.supportedGenerationMethods.includes("generateContent")) continue;
          const id = gemini ? row?.name : row?.id;
          if (typeof id === "string") found.push(gemini ? id.replace(/^models\//, "") : id);
        }
        const next = gemini ? data.nextPageToken : data.has_more && data.last_id;
        if (typeof next !== "string" || !next || url.searchParams.get(cursor) === next) break;
        url.searchParams.set(cursor, next);
      }
      return uniqueStrings([...models, ...found]);
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(sanitizeSecret(error instanceof Error ? error.message : "连接测试失败", apiKey));
    }
  }

  #model(name: string): Omit<Model<Protocol>, "compat"> {
    const provider = catalog[this.api];
    const known = getBuiltinModels(provider).find(m => m.id === name && m.api === this.api);
    return {
      id: name, name, provider, api: this.api, baseUrl: this.#base,
      input: this.config.vision && (!known || known.input.includes("image")) ? ["text", "image"] : ["text"],
      reasoning: known?.reasoning ?? false,
      ...(known?.thinkingLevelMap && { thinkingLevelMap: known.thinkingLevelMap }),
      contextWindow: known?.contextWindow ?? 32768, maxTokens: known?.maxTokens ?? 8192,
      cost: known?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
  }

  async thinkingEfforts(name: string) {
    const levels = getSupportedThinkingLevels(this.#model(name));
    return (["low", "medium", "high", "xhigh"] as const).filter(level => levels.includes(level));
  }

  async resolve(name: string, _tools: boolean, signal: AbortSignal, effort: ChatThinkingEffort = "default"): Promise<PiModelBinding> {
    signal.throwIfAborted();
    const model = this.#model(name);
    const reasoning = effort === "default" || effort === "none" ? undefined : effort;
    if (reasoning && !getSupportedThinkingLevels(model).includes(reasoning)) {
      throw new Error("当前模型不支持所选思考强度，请刷新模型列表。");
    }
    // Never fall back to credentials from the daemon environment.
    const apiKey = this.config.apiKey || "unused";
    return {
      model,
      stream: (_, context, options, onFailure) => {
        const params = { ...options, apiKey, maxRetries: 0, ...(reasoning && { reasoning }) };
        // Pi's Gemini adapter uses the Google SDK transport and rejects custom fetch.
        if (this.api === "google-generative-ai") return google({ ...model, api: this.api }, context, params);
        const request = streamingFetch((url, init) => (options?.fetch ?? fetch)(url, { ...init, redirect: "error" }),
          (status, body) => onFailure?.(status, sanitizeSecret(body, apiKey)));
        const opts = { ...params, fetch: request };
        return this.api === "anthropic-messages"
          ? anthropic({ ...model, api: this.api }, context, opts)
          : responses({ ...model, api: this.api }, context, opts);
      },
    };
  }
}
