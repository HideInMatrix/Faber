import type { ChatToolActivity } from "@micromatrix/control-plane";

import { shellCommand, shellResult } from "./terminal.js";
import { openUrlError } from "./open-url.js";

type Fields = Record<string, unknown>;
function fields(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

// The transcript is also persisted. Do not copy complete tool inputs, returned
// documents, screen contents, environment variables or links with credentials.
const sensitive = /(?:password|passwd|secret|token|api[-_ ]?key|private[-_ ]?key|authorization|cookie|bearer|credential|\.env\b|sk-|gh[pousr]_|AKIA|[\w+=-]{40,}|[<>]|&lt;|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069])/i;
export function displayText(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  if (sensitive.test(value) || /:\/\/|[^\s]+@[^\s]+/.test(value)) return "[REDACTED]";
  return value.length > 160 ? value.slice(0, 159) + "…" : value.trim();
}

export function toolDetail(name: string, args: unknown) {
  const input = fields(args);
  if (name === "bash") return shellCommand(input.command);
  if (name === "mcp_call") return [input.id, input.tool].map(displayText).filter(Boolean).join("/");
  if (name === "skills_read" || name === "mcp_connect") return displayText(input.id);
  if (name === "capabilities_search" || name === "faber_memory_search") return displayText(input.query);
  if (name.startsWith("faber_memory_")) return displayText(input.title);
  if (name.startsWith("computer_")) {
    const url = input.url ?? fields(input.params).url;
    let host = "";
    if (typeof url === "string") {
      try { host = displayText(new URL(url.includes("://") ? url : "https://" + url).hostname); } catch { /* omit */ }
    }
    const steps = Array.isArray(input.actions) ? input.actions : input.steps;
    const actions = Array.isArray(steps) ? steps.slice(0, 6).map(step => fields(step).action_type ?? fields(step).type) : [];
    return [input.operation, input.action_type, fields(input.params).operation, input.adapter, input.target, host, ...actions]
      .map(displayText).filter(Boolean).join(" · ").slice(0, 180);
  }
  return [input.pattern, input.path].map(displayText).filter(Boolean).join(" · ").slice(0, 180);
}

export function toolResult(item: ChatToolActivity, result: unknown, failed: boolean, partial = false) {
  const parts = fields(result).content;
  const raw = Array.isArray(parts) ? parts.filter(part => part?.type === "text" && typeof part.text === "string")
    .map(part => part.text as string).join("\n") : "";
  const text = raw.slice(0, 24000);
  if (item.name === "bash" && !text.startsWith("Tool approval ")) {
    const truncated = raw.length > text.length || !!fields(fields(result).details).truncation;
    shellResult(item, text, partial, truncated);
  }
  if (failed) {
    item.error = text.startsWith("Tool approval ") ? "操作未获批准"
      : item.name === "computer_open_url" ? openUrlError(text)
      : /ENOENT|not found|no such file/i.test(text) ? "未找到文件或命令"
      : /EACCES|permission denied/i.test(text) ? "权限不足"
      : /timed? out/i.test(text) ? "执行超时" : "工具执行失败";
    return;
  }
  if (item.name.startsWith("computer_")) {
    try {
      const data = JSON.parse(text);
      const observation = data.observation ?? data;
      const list = item.name === "computer_targets" ? data.targets : observation.interactive_elements;
      if (Array.isArray(list)) item.count = list.length;
    } catch { /* Never show a raw observation, image or partial response. */ }
  } else if (item.name === "faber_memory_search" || item.name === "capabilities_search") {
    try {
      const data = JSON.parse(text);
      const results = data.notes ?? data.results;
      if (Array.isArray(results)) item.count = results.length;
    } catch { /* A truncated response cannot establish a count. */ }
  } else if (["read","ls","grep","find"].includes(item.name) && text && text !== "(no output)") {
    item.count = text.trimEnd().split("\n").length;
  }
}
