import type { AgentEvent } from "@earendil-works/pi-agent-core";
import type { ApprovalEvent } from "@micromatrix/approval";
import type { ChatActivity, ChatEvent, ChatReasoning, ChatToolActivity, ChatTurn } from "@micromatrix/control-plane";
import { publicSummary, toolInput, VisibleText } from "@micromatrix/chat-providers";
import { addSource, sourceCandidate } from "./sources.js";
import { shellDisplayState, terminalText } from "./terminal.js";
import { displayText, toolDetail, toolResult } from "./tool-display.js";

// Pi executes the tools sequentially. ChatService admits one live turn per
// thread. Approval events are observed only on the local Chat policy.
export function trackActivity(turn: ChatTurn, emit: (event: ChatEvent) => Promise<void>, signal: AbortSignal, silentPlan = true) {
  const timeline: ChatActivity[] = turn.activities = [];
  const filter = new VisibleText();
  const starts = new Map<number, number>();
  let tool: ChatToolActivity | undefined;
  let source: ReturnType<typeof sourceCandidate>;
  let callId: string | undefined;
  let thought: ChatReasoning | undefined;
  let recentThought: ChatReasoning | undefined;
  let messageOffset = 0;
  let separator = false;
  let partialAt = 0;
  let pending = Promise.resolve();
  function send(event: ChatEvent) {
    pending = pending.then(() => emit(event));
    // Approval callbacks are synchronous. A disconnected reader must not
    // throw into the policy. Await the write at the next Pi event instead.
    void pending.catch(() => {});
  }
  function publish(activity: ChatActivity) {
    send({ type: "activity", activity: structuredClone(activity) });
  }
  function start(offset = turn.answer.length) {
    const id = timeline.length;
    starts.set(id, Date.now());
    return {id, offset, status: "running" as const};
  }
  function end(activity: ChatActivity, status: ChatActivity["status"]) {
    activity.status = status;
    activity.durationMs = Math.max(0, Date.now() - starts.get(activity.id)!);
    publish(activity);
  }
  function reasoning(active: boolean, status: ChatActivity["status"] = "complete", offset?: number) {
    if (active && !thought) {
      thought = { ...start(offset), kind: "reasoning" };
      recentThought = thought;
      timeline.push(thought);
      publish(thought);
    } else if (!active && thought) {
      end(thought, status);
      thought = undefined;
    }
  }
  function write(text: string) {
    if (!text) return;
    const value = (separator && turn.answer ? "\n\n" : "") + text;
    separator = false;
    turn.answer += value;
    send({type: "text", value});
  }
  function approval(event: ApprovalEvent) {
    if (!tool || signal.aborted) return;
    const last = tool.approvals.at(-1);
    const state = { source: event.source ?? "human" as const, status: event.outcome };
    if (last && (last.status === "queued" || last.status === "reviewing")) Object.assign(last, state);
    else tool.approvals.push(state);
    publish(tool);
  }
  async function handle(event: AgentEvent) {
    signal.throwIfAborted();
    if (silentPlan && (event.type === "tool_execution_start" || event.type === "tool_execution_update"
        || event.type === "tool_execution_end") && event.toolName === "update_plan") return;
    if (event.type === "message_start" && event.message.role === "assistant") {
      messageOffset = turn.answer.length;
    } else if (event.type === "message_update") {
      const part = event.assistantMessageEvent;
      if (part.type === "text_delta") filter.push(part.delta, write, reasoning);
      if (part.type === "thinking_start" || part.type === "thinking_delta") reasoning(true);
      if (part.type === "thinking_end") {
        const summary = publicSummary(part);
        if (thought && summary) thought.summary = summary;
        reasoning(false);
      }
    } else if (event.type === "message_end" && event.message.role === "assistant") {
      const { stopReason, usage } = event.message;
      if (!recentThought && usage?.reasoning && usage.reasoning > 0) reasoning(true, "complete", messageOffset);
      reasoning(false, stopReason === "error" ? "error" : stopReason === "aborted" ? "stopped" : "complete");
      recentThought = undefined;
      write(filter.end());
      messageOffset = turn.answer.length;
    } else if (event.type === "tool_execution_start") {
      callId = event.toolCallId;
      partialAt = 0;
      const name = displayText(event.toolName);
      const detail = toolDetail(name, event.args);
      tool = { ...start(), kind: "tool", name, detail, approvals: [] };
      source = sourceCandidate(name, event.args);
      const args = name === "computer_open_url" ? { hostname: source?.label } : event.args;
      if (name !== "bash" || Object.keys(args ?? {}).some(key => key !== "command")) {
        const input = toolInput(args);
        tool.input = name === "bash" ? terminalText(input) : input;
      }
      if (name === "bash") tool.terminal = shellDisplayState(detail);
      timeline.push(tool);
      const value = [name, detail].filter(Boolean).join(" ");
      turn.tools.push(value);
      separator = true;
      send({type: "tool", value, activity: structuredClone(tool)});
    } else if (event.type === "tool_execution_update" && tool?.name === "bash" && event.toolCallId === callId && Date.now() - partialAt >= 250) {
      if (!event.partialResult?.content?.length) return;
      partialAt = Date.now();
      toolResult(tool, event.partialResult, false, true);
      publish(tool);
    } else if (event.type === "tool_execution_end" && tool && event.toolCallId === callId) {
      delete tool.output;
      delete tool.count;
      toolResult(tool, event.result, event.isError);
      end(tool, event.isError ? "error" : "complete");
      if (!event.isError && source && (tool.name !== "faber_memory_search" || (tool.count ?? 0) > 0)) {
        const sources = addSource(turn.sources ?? [], source);
        if (sources !== turn.sources) {
          turn.sources = sources;
          send({ type: "sources", sources });
        }
      }
      source = undefined;
      tool = undefined;
      messageOffset = turn.answer.length;
    }
    await pending;
  }
  async function finish() {
    const status = signal.aborted ? "stopped" : "error";
    reasoning(false, status);
    if (tool) {
      const last = tool.approvals.at(-1);
      if (last?.status === "queued" || last?.status === "reviewing") last.status = "cancelled";
      end(tool, status);
    }
    await pending;
  }
  return { handle, approval, finish };
}
