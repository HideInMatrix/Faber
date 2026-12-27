import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import type { Model } from "@earendil-works/pi-ai";
import type { ChatProvider, PiModelBinding } from "./provider.js";

const origin = "http://127.0.0.1:11434";

async function request(path: string, signal: AbortSignal, body?: object) {
  const response = await fetch(origin + "/api/" + path, {
    redirect: "error", signal,
    ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  }).catch(() => { throw new Error("无法连接本机 Ollama，请启动 Ollama 后刷新。"); });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Ollama 请求失败，请检查模型和工具支持情况。");
  }
  return response.json();
}

export class OllamaProvider implements ChatProvider {
  readonly id = "Ollama";

  async models(signal: AbortSignal) {
    const data = await request("tags", signal) as { models: { name: string }[] };
    return data.models.map(m => m.name).filter(name => !name.endsWith(":cloud") && !name.endsWith("-cloud"));
  }

  async resolve(name: string, withTools: boolean, signal: AbortSignal): Promise<PiModelBinding> {
    const info = await request("show", signal, { model: name }) as {
      remote_model?: string; remote_host?: string; capabilities?: string[];
    };
    if (info.remote_model || info.remote_host) throw new Error("仅支持本机模型");
    if (withTools && !info.capabilities?.includes("tools")) throw new Error("当前模型不支持工具，请关闭工作区读取。");
    const model: Model<"openai-completions"> = {
      id: name, name, provider: this.id, baseUrl: origin + "/v1", api: "openai-completions",
      input: ["text"], reasoning: false, contextWindow: 8192, maxTokens: 2048,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: "max_tokens",
        supportsReasoningEffort: false, requiresToolResultName: true },
    };
    return {
      model,
      stream: (_, context, options) => streamSimple(model, context, {
        ...options, apiKey: "ollama", maxRetries: 0, maxTokens: model.maxTokens,
        fetch: (url, init) => fetch(url, { ...init, redirect: "error" }),
        onPayload: payload => ({ ...payload as object, ...(info.capabilities?.includes("thinking") ? { reasoning_effort: "none" } : {}) }),
      }),
    };
  }
}
