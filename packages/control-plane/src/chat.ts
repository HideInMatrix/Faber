import type { SecretUpdate } from "./types.js";

export type ChatProviderKind = "ollama" | "openai-compatible" | "anthropic-messages" | "google-generative-ai" | "openai-responses";
export type ChatToolMode = "off" | "readonly" | "plugins";
// Keep the legacy wire values for old turns, retries and clients.
export type ChatThinkingLevel = "low" | "medium" | "high" | "xhigh";
export type ChatThinkingEffort = "default" | "none" | ChatThinkingLevel;

export interface ChatModel {
  provider: string;
  providerName?: string;
  model: string;
}

export interface ChatProviderView {
  id: string;
  name: string;
  kind: ChatProviderKind;
  baseUrl: string;
  hasApiKey: boolean;
  models: string[];
  discoverModels: boolean;
  enabled: boolean;
  vision: boolean;
}

export interface ChatProviderSaveInput {
  id?: string;
  name: string;
  kind: ChatProviderKind;
  baseUrl: string;
  apiKey?: SecretUpdate;
  models: string[];
  discoverModels: boolean;
  enabled: boolean;
  vision?: boolean;
}

export interface ChatProviderTestResult {
  models: string[];
}

export interface ChatPluginItem {
  id: string;
  kind: "computer" | "mcp" | "skill";
  name: string;
  mention: string;
  aliases: string[];
  description: string;
  enabled: boolean;
  available: boolean;
  /** Discoverable before the local Pi host or an on-demand service starts. */
  canLoad: boolean;
  status: "started" | "stopped";
}

export interface ChatPluginStatus {
  runtimeRunning: boolean;
  pluginsActive: boolean;
  permissionMode: "safe" | "trusted" | "dangerous";
  toolCount: number;
  pluginCount: number;
  plugins: ChatPluginItem[];
  shellEnabled: boolean;
  computerUseEnabled: boolean;
  computerUseConnected: boolean;
  mcpEnabledCount: number;
  skillCount: number;
}

export interface ChatThread extends ChatModel {
  id: string;
  title: string;
  updated: number;
}

export type ChatAttachment = { path?: string; missing?: boolean } & (
  | { name: string; kind: "file" | "video"; poster?: string }
  | { name: string; text: string }
  | { name: string; mimeType: `image/${string}`; data: string });

export interface ChatApproval {
  source: "human" | "ai";
  status: "reviewing" | "queued" | "allowed" | "denied" | "cancelled" | "timed_out" | "stopped";
}

// An offset into the public answer keeps prose interleaved with operations
// without duplicating text or storing provider messages and private reasoning.
interface Activity {
  id: number;
  offset: number;
  status: "running" | "complete" | "error" | "stopped";
  durationMs?: number;
}

export interface ChatToolActivity extends Activity {
  kind: "tool";
  computerSetup?: "browser" | "desktop";
  name: string;
  detail: string;
  input?: string;
  output?: string;
  terminal?: { truncated: boolean; redacted: boolean };
  count?: number;
  error?: string;
  approvals: ChatApproval[];
}

export interface ChatReasoning extends Activity {
  kind: "reasoning";
  summary?: string;
  /** Legacy stored turns only. */
  tokens?: number;
}

export type ChatActivity = ChatToolActivity | ChatReasoning;

export type ChatPlanStepStatus = "pending" | "in_progress" | "done" | "failed" | "skipped";
export interface ChatPlanStep {
  id: string;
  title: string;
  status: ChatPlanStepStatus;
}
export interface ChatPlan {
  title: string;
  steps: ChatPlanStep[];
}

export type ChatSourceKind = "file" | "web" | "memory" | "skill";
export interface ChatSource {
  kind: ChatSourceKind;
  label: string;
  target?: string;
  action?: "read" | "write" | "visit";
}
export interface ChatContextUsage {
  usedTokens: number;
  contextWindow: number;
  ratio: number;
  truncatedTurns?: number;
}

export interface ChatTurn extends ChatModel {
  sources?: ChatSource[];
  contextUsage?: ChatContextUsage;
  plan?: ChatPlan;
  activities?: ChatActivity[];
  thinkingEffort?: ChatThinkingEffort;
  attachments?: ChatAttachment[];
  createdAt?: number;
  id: string;
  prompt: string;
  answer: string;
  tools: string[];
  status: "complete" | "stopped" | "error" | "length";
  durationMs?: number;
  error?: string;
  errorDetail?: string;
}

export interface ChatInput extends ChatModel {
  /** Images already contain their original bytes in data. */
  originals?: (string | null)[];
  thinkingEffort?: ChatThinkingEffort;
  attachments?: ChatAttachment[];
  workspace: string;
  thread: string;
  previous: string | null;
  retry: boolean;
  edit?: boolean;
  prompt: string;
  /** Legacy clients can still explicitly restrict a turn. New clients omit both fields. */
  readWorkspace?: boolean;
  toolMode?: ChatToolMode;
}

export interface ChatBuiltinRequest {
  target: "shell" | "browser" | "desktop";
  reason: string;
}

export type ChatEvent =
  | { type: "context"; usage: ChatContextUsage }
  | { type: "sources"; sources: ChatSource[] }
  | { type: "plan"; plan: ChatPlan }
  | { type: "builtin_request"; request: ChatBuiltinRequest }
  | { type: "heartbeat" }
  | { type: "browser_profiles"; id: string; tabCounts: number[] }
  | { type: "start"; id: string; paths?: string[] }
  | { type: "text"; value: string }
  | { type: "tool"; value: string; activity?: ChatToolActivity }
  | { type: "activity"; activity: ChatActivity }
  | { type: "finish"; status: ChatTurn["status"]; durationMs?: number; error?: string; errorDetail?: string };

export interface ChatControl {
  models(): Promise<ChatModel[]>;
  thinkingEfforts?(provider: unknown, model: unknown): Promise<ChatThinkingEffort[] | null>;
  list(query?: string): { workspace: string; threads: ChatThread[] };
  history(thread: unknown): ChatTurn[];
  remove(thread: unknown): void;
  chooseBrowserProfile?(thread: unknown, id: unknown, index: unknown): boolean;
  stop(thread: unknown): void;
  stream(input: unknown, signal: AbortSignal, emit: (event: ChatEvent) => Promise<void>): Promise<void>;
  listProviders?(): ChatProviderView[];
  saveProvider?(input: unknown): ChatProviderView;
  removeProvider?(id: unknown): void;
  testProvider?(input: unknown): Promise<ChatProviderTestResult>;
  setWorkspace?(workspace: string): Promise<void>;
  setPermissionMode?(mode: ChatPluginStatus["permissionMode"]): Promise<void>;
  pluginStatus?(): ChatPluginStatus;
  activatePlugins?(): Promise<ChatPluginStatus>;
  deactivatePlugins?(): Promise<ChatPluginStatus>;
}
