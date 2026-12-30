import { convertToLlm, runAgentLoop, type AgentLoopConfig } from "@earendil-works/pi-agent-core";

type Loop = Parameters<typeof runAgentLoop>;
export interface InferenceOptions {
  prompts: Loop[0];
  context: Loop[1];
  model: AgentLoopConfig["model"];
  beforeToolCall?: NonNullable<AgentLoopConfig["beforeToolCall"]>;
  onEvent: Loop[3];
  signal: AbortSignal;
  stream: Loop[5];
  maxCallsPerReply: number;
  idleMs?: number;
}

export async function runInference(options: InferenceOptions) {
  const { prompts, context, model, signal: parent, stream, maxCallsPerReply, idleMs = 180_000 } = options;
  // The model deadline is per inference, never per turn. Pi emits message_end
  // before approvals, tool execution and any interactive browser choice.
  const idle = new AbortController();
  const signal = AbortSignal.any([parent, idle.signal]);
  let timer: NodeJS.Timeout | undefined;
  let received = false;
  function beginInference() {
    received = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      idle.abort(new Error(received ? `模型连续 ${idleMs / 1000} 秒未返回新内容，请重试。` : `等待模型首次输出超过 ${idleMs / 1000} 秒，请重试。`));
    }, idleMs);
  }
  try {
    const messages = await runAgentLoop(prompts, context, {
      model, convertToLlm, toolExecution: "sequential",
      ...(options.beforeToolCall && { beforeToolCall: options.beforeToolCall }),
      prepareRequest() {
        signal.throwIfAborted();
        beginInference();
        return undefined;
      },
    }, async event => {
      signal.throwIfAborted();
      if (event.type === "message_update") {
        const part = event.assistantMessageEvent;
        if (("delta" in part && part.delta) || part.type === "toolcall_start") {
          received = true;
          timer?.refresh();
        }
      } else if (event.type === "message_end" && event.message.role === "assistant") {
        clearTimeout(timer);
        timer = undefined;
        // Check before Pi validates or dispatches any member of a batch.
        const calls = event.message.content.filter(part => part.type === "toolCall");
        if (calls.length > maxCallsPerReply) throw new Error("单次回复请求的工具过多，已停止执行。");
      }
      await options.onEvent(event);
    }, signal, stream);
    signal.throwIfAborted();
    return messages;
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
