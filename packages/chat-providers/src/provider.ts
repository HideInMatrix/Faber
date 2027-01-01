import { diagnosticText } from "./diagnostics.js";
import type { StreamFn } from "@earendil-works/pi-agent-core";
import type { ChatThinkingEffort } from "@micromatrix/control-plane";
import type { Api, AssistantMessageEvent, Model } from "@earendil-works/pi-ai";

type HttpFailure = (status: number, body: string) => void;

export interface PiModelBinding {
  model: Model<Api>;
  supportsTools?: boolean;
  compactBrowserObservations?: boolean;
  stream: (...args: [...Parameters<StreamFn>, onFailure?: HttpFailure]) => ReturnType<StreamFn>;
}

export interface ChatProvider {
  readonly id: string;
  readonly name?: string;
  models(signal: AbortSignal): Promise<string[]>;
  /** null when the endpoint does not advertise effort support. */
  thinkingEfforts?(name: string, signal: AbortSignal): Promise<ChatThinkingEffort[] | null>;
  resolve(name: string, withTools: boolean, signal: AbortSignal, thinkingEffort?: ChatThinkingEffort): Promise<PiModelBinding>;
}

export function normalizeBaseUrl(raw: string, label = "接口地址"): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) throw new Error(`${label}格式无效`);
  let url: URL;
  try { url = new URL(trimmed); }
  catch { throw new Error(`${label}格式无效`); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${label}仅支持 http 或 https`);
  if (url.username || url.password) throw new Error(`${label}不能包含用户名或密码`);
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/+$/, "");
}

export function uniqueStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const value = item.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

export function sanitizeSecret(text: string, secret?: string): string {
  let output = text;
  if (secret && secret.length >= 4) output = output.replaceAll(secret, "[REDACTED]");
  return diagnosticText(output);
}

// Some fetch implementations leave a pending SSE read after aborting a
// request whose headers have already arrived. Bind cancellation to the body
// as well, so a silent relay cannot hold Pi (or the chat thread) open.
export function streamingFetch(request: typeof fetch = fetch, onFailure?: HttpFailure): typeof fetch {
  return async (url, init) => {
    const response = await request(url, init);
    const signal = init?.signal;
    if (!response.body) return response;
    const readable = signal
      ? new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal }), response)
      : response;
    if (response.ok || !onFailure) return readable;
    // Pi normalizes provider errors and shortens their bodies. Keep the original
    // HTTP error for this turn only, without buffering successful SSE responses.
    const body = await readable.text();
    onFailure(response.status, body);
    return new Response(body, response);
  };
}

// Pi mixes summaries and private reasoning into thinking deltas. Only the
// completed Responses item distinguishes public summary_text from content.
export function publicSummary(event: Extract<AssistantMessageEvent, { type: "thinking_end" }>) {
  if (event.partial?.api !== "openai-responses") return "";
  const block = event.partial.content[event.contentIndex];
  if (block?.type !== "thinking" || block.redacted) return "";
  const signature = block.thinkingSignature;
  if (!signature) return "";
  try {
    const item = JSON.parse(signature);
    if (item?.type !== "reasoning" || !Array.isArray(item.summary)) return "";
    const text = item.summary.map((part: {type?: string; text?: unknown}) =>
      part?.type === "summary_text" && typeof part.text === "string" ? part.text : "").join("\n");
    return diagnosticText(text).trim().slice(0, 4096);
  } catch { return ""; }
}
