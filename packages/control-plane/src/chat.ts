export interface ChatModel {
  provider: string;
  model: string;
}

export interface ChatThread extends ChatModel {
  id: string;
  title: string;
  updated: number;
}

export interface ChatTurn extends ChatModel {
  id: string;
  prompt: string;
  answer: string;
  tools: string[];
  status: "complete" | "stopped" | "error" | "length";
  error?: string;
}

export interface ChatInput extends ChatModel {
  workspace: string;
  thread: string;
  previous: string | null;
  retry: boolean;
  prompt: string;
  readWorkspace: boolean;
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
}
