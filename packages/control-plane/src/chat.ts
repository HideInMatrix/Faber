import type { SecretUpdate } from "./types.js";

export type ChatProviderKind = "ollama" | "openai-compatible";
export type ChatToolMode = "off" | "readonly" | "plugins";
export type ChatThinkingEffort = "default" | "none" | "low" | "medium" | "high";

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

export type ChatAttachment =
  | { name: string; text: string }
  | { name: string; mimeType: "image/jpeg"; data: string };

export interface ChatTurn extends ChatModel {
  thinkingEffort?: ChatThinkingEffort;
  attachments?: ChatAttachment[];
  id: string;
  prompt: string;
  answer: string;
  tools: string[];
  status: "complete" | "stopped" | "error" | "length";
  error?: string;
}

export interface ChatInput extends ChatModel {
  thinkingEffort?: ChatThinkingEffort;
  attachments?: ChatAttachment[];
  workspace: string;
  thread: string;
  previous: string | null;
  retry: boolean;
  prompt: string;
  /** Legacy clients can still explicitly restrict a turn. New clients omit both fields. */
  readWorkspace?: boolean;
  toolMode?: ChatToolMode;
}

export type ChatEvent =
  | { type: "start"; id: string }
  | { type: "text" | "tool"; value: string }
  | { type: "finish"; status: ChatTurn["status"]; error?: string };

export interface ChatControl {
  models(): Promise<ChatModel[]>;
  list(): { workspace: string; threads: ChatThread[] };
  history(thread: unknown): ChatTurn[];
  remove(thread: unknown): void;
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
