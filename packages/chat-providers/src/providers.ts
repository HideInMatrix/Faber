import { NativeProvider } from "./native.js";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type {
  ChatProviderKind,
  ChatProviderSaveInput,
  ChatProviderTestResult,
  ChatProviderView,
  SecretUpdate,
} from "@micromatrix/control-plane";
import { OllamaProvider } from "./ollama.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
import { normalizeBaseUrl, sanitizeSecret, uniqueStrings, type ChatProvider } from "./provider.js";

const LEGACY_OLLAMA_ID = "Ollama";
const LEGACY_OLLAMA_URL = "http://127.0.0.1:11434";

interface ChatProviderRecord {
  id: string;
  name: string;
  kind: ChatProviderKind;
  baseUrl: string;
  apiKey?: string;
  models: string[];
  discoverModels: boolean;
  enabled: boolean;
  vision: boolean;
}

export interface ChatProviderManager {
  listViews(): ChatProviderView[];
  enabledProviders(): ChatProvider[];
  findProvider(id: string): ChatProvider | undefined;
  save(input: unknown): ChatProviderView;
  remove(id: unknown): void;
  test(input: unknown, signal?: AbortSignal): Promise<ChatProviderTestResult>;
}

function parseSecretUpdate(value: unknown): SecretUpdate {
  if (value === undefined || value === null) return { action: "unchanged" };
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("API Key 更新格式无效");
  const action = Reflect.get(value, "action");
  if (action === "unchanged" || action === "clear") return { action };
  if (action !== "set") throw new Error("API Key 更新格式无效");
  const secret = Reflect.get(value, "value");
  if (typeof secret !== "string") throw new Error("API Key 格式无效");
  const trimmed = secret.trim();
  if (!trimmed) return { action: "clear" };
  if (trimmed.length > 4096) throw new Error("API Key 过长");
  return { action: "set", value: trimmed };
}

function isKind(kind: unknown): kind is ChatProviderKind {
  return kind === "ollama" || kind === "openai-compatible" || kind === "openai-responses" ||
    kind === "anthropic-messages" || kind === "google-generative-ai";
}

function parseInput(raw: unknown): ChatProviderSaveInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("模型配置格式无效");
  const input = raw as Record<string, unknown>;
  const id = typeof input.id === "string" && input.id.trim() ? input.id.trim() : undefined;
  if (id && id.length > 80) throw new Error("模型配置 ID 无效");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) throw new Error("请填写有效的配置名称（最多 80 个字符）。");
  const kind = input.kind;
  if (!isKind(kind)) throw new Error("不支持的协议类型");
  const rawBaseUrl = typeof input.baseUrl === "string" ? input.baseUrl : "";
  const baseUrl = normalizeBaseUrl(rawBaseUrl, "接口地址");
  if (typeof input.discoverModels !== "boolean" || typeof input.enabled !== "boolean") {
    throw new Error("模型配置格式无效");
  }
  const vision = input.vision === undefined ? false : Boolean(input.vision);
  if (!Array.isArray(input.models)) throw new Error("模型列表格式无效");
  const models = uniqueStrings(input.models.filter((item): item is string => typeof item === "string"));
  if (models.length > 200) throw new Error("自定义模型数量不能超过 200 个。");
  if (!input.discoverModels && models.length === 0) {
    throw new Error("请开启自动拉取模型列表，或至少填写一个自定义模型。");
  }
  const apiKey = parseSecretUpdate(input.apiKey);
  return {
    ...(id ? { id } : {}),
    name,
    kind,
    baseUrl,
    apiKey,
    models,
    discoverModels: input.discoverModels,
    enabled: input.enabled,
    vision,
  };
}

function applySecret(current: string | undefined, update: SecretUpdate | undefined): string | undefined {
  if (!update || update.action === "unchanged") return current;
  if (update.action === "clear") return undefined;
  return update.value;
}

function toView(record: ChatProviderRecord): ChatProviderView {
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    baseUrl: record.baseUrl,
    hasApiKey: Boolean(record.apiKey),
    models: [...record.models],
    discoverModels: record.discoverModels,
    enabled: record.enabled,
    vision: record.vision,
  };
}

function instantiate(record: ChatProviderRecord): ChatProvider {
  if (record.kind === "ollama") {
    return new OllamaProvider({
      id: record.id,
      name: record.name,
      baseUrl: record.baseUrl,
      ...(record.apiKey ? { apiKey: record.apiKey } : {}),
      models: record.models,
      discoverModels: record.discoverModels,
      vision: record.vision,
    });
  }
  if (record.kind !== "openai-compatible") return new NativeProvider(record.kind, record);
  return new OpenAICompatibleProvider({
    id: record.id,
    name: record.name,
    baseUrl: record.baseUrl,
    ...(record.apiKey ? { apiKey: record.apiKey } : {}),
    models: record.models,
    discoverModels: record.discoverModels,
    vision: record.vision,
  });
}

export class ChatProviderRegistry implements ChatProviderManager {
  #records?: ChatProviderRecord[];

  constructor(private readonly filePath: string) {}

  #load(): ChatProviderRecord[] {
    if (this.#records) return this.#records;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as unknown;
      if (Array.isArray(parsed)) {
        const loaded: ChatProviderRecord[] = [];
        for (const item of parsed) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const record = item as Record<string, unknown>;
          const id = typeof record.id === "string" ? record.id.trim() : "";
          const name = typeof record.name === "string" ? record.name.trim() : "";
          const kind = record.kind;
          const baseUrl = typeof record.baseUrl === "string" ? record.baseUrl.trim() : "";
          if (!id || !name || (!isKind(kind)) || !baseUrl) continue;
          try {
            const normalizedUrl = normalizeBaseUrl(baseUrl, "接口地址");
            const apiKey = typeof record.apiKey === "string" && record.apiKey.trim() ? record.apiKey.trim() : undefined;
            const models = Array.isArray(record.models)
              ? uniqueStrings(record.models.filter((m): m is string => typeof m === "string"))
              : [];
            // Older releases automatically inserted this exact Ollama preset.
            // Drop only the untouched preset. Keep customized entries (and
            // their IDs/credentials) as ordinary, editable providers.
            if (id === LEGACY_OLLAMA_ID && name === "Ollama" && kind === "ollama" &&
                normalizedUrl === LEGACY_OLLAMA_URL && !apiKey && !models.length &&
                record.discoverModels !== false && record.enabled !== false && !record.vision) continue;
            loaded.push({
              id,
              name,
              kind,
              baseUrl: normalizedUrl,
              ...(apiKey ? { apiKey } : {}),
              models,
              discoverModels: record.discoverModels !== false,
              enabled: record.enabled !== false,
              vision: Boolean(record.vision),
            });
          } catch {
            // Skip malformed entries rather than breaking startup.
          }
        }
        this.#records = loaded;
        return loaded;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        // Leave the list empty if the providers file is unreadable/corrupted.
      }
    }
    this.#records = [];
    return this.#records;
  }

  #persist(records: ChatProviderRecord[]): void {
    mkdirSync(dirname(this.filePath), { recursive: true, mode: 0o700 });
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(records, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.filePath);
    this.#records = records;
  }

  listViews(): ChatProviderView[] {
    return this.#load().map(toView);
  }

  enabledProviders(): ChatProvider[] {
    return this.#load().filter(record => record.enabled).map(instantiate);
  }

  findProvider(id: string): ChatProvider | undefined {
    const record = this.#load().find(item => item.id === id && item.enabled);
    return record ? instantiate(record) : undefined;
  }

  save(raw: unknown): ChatProviderView {
    const input = parseInput(raw);
    const records = this.#load().map(item => ({ ...item, models: [...item.models] }));
    const existingIndex = input.id ? records.findIndex(item => item.id === input.id) : -1;
    if (input.id && existingIndex < 0) throw new Error("未找到对应的模型配置");
    const duplicate = records.find((item, index) =>
      index !== existingIndex && item.name.toLowerCase() === input.name.toLowerCase());
    if (duplicate) throw new Error("配置名称已存在，请使用其他名称。");
    const existing = existingIndex >= 0 ? records[existingIndex] : undefined;
    const id = existing ? existing.id : randomUUID();
    const apiKey = applySecret(existing?.apiKey, input.apiKey);
    const record: ChatProviderRecord = {
      id,
      name: input.name,
      kind: input.kind,
      baseUrl: input.baseUrl,
      ...(apiKey ? { apiKey } : {}),
      models: [...input.models],
      discoverModels: input.discoverModels,
      enabled: input.enabled,
      vision: Boolean(input.vision),
    };
    if (existingIndex >= 0) records[existingIndex] = record;
    else records.push(record);
    this.#persist(records);
    return toView(record);
  }

  remove(rawId: unknown): void {
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (!id) throw new Error("模型配置 ID 无效");
    const records = this.#load();
    const target = records.find(item => item.id === id);
    if (!target) throw new Error("未找到对应的模型配置");
    this.#persist(records.filter(item => item.id !== id));
  }

  async test(raw: unknown, signal?: AbortSignal): Promise<ChatProviderTestResult> {
    const input = parseInput(raw);
    const existing = input.id ? this.#load().find(item => item.id === input.id) : undefined;
    const apiKey = applySecret(existing?.apiKey, input.apiKey);
    const probe: ChatProviderRecord = {
      id: existing?.id ?? "test",
      name: input.name,
      kind: input.kind,
      baseUrl: input.baseUrl,
      ...(apiKey ? { apiKey } : {}),
      models: [...input.models],
      discoverModels: input.discoverModels,
      enabled: true,
      vision: Boolean(input.vision),
    };
    const timeout = AbortSignal.timeout(10_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const models = await instantiate(probe).models(combined);
      if (!models.length) throw new Error("连接成功，但未发现可用模型。");
      return { models };
    } catch (error) {
      const msg = error instanceof Error ? sanitizeSecret(error.message, apiKey) : "连接测试失败";
      throw new Error(msg || "连接测试失败");
    }
  }
}
