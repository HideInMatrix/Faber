import type { ChatToolActivity } from "@micromatrix/control-plane";

import { diagnosticText } from "./diagnostics.js";
import { shellCommand, shellResult } from "./terminal.js";
import { openUrlError } from "./open-url.js";

type Fields = Record<string, unknown>;
function fields(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

export function displayText(value: unknown): string {
  return diagnosticText(value).trim();
}

// A short label for the collapsed row. The expanded row retains all inputs.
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

export function classifyToolError(name: string, text: string): string {
  if (text.startsWith("Tool approval ")) return "操作未获批准";
  if (name === "computer_open_url") return openUrlError(text);
  if (text.startsWith("Validation failed for tool ")) return "工具参数无效";
  try {
    const data = fields(JSON.parse(text));
    const error = typeof data.error === "string" ? data.error : "";
    const details = fields(data.details);
    if (error === "BROWSER_EXTENSION_NOT_CONNECTED") return "浏览器扩展未连接";
    if (error === "BROWSER_USER_PAUSED" || error === "USER_RESUME_REQUIRED" || error === "STALE_PAUSE") return "浏览器控制已暂停";
    if (error === "BROWSER_RECOVERY_REQUIRED" || error === "CONTROL_DRAIN_TIMEOUT") return "浏览器会话未正常释放，请重连扩展或重启插件";
    if (error === "BUSY") return details.batch_phase !== undefined ? "浏览器或桌面正忙" : "浏览器控制状态挂起，请重连扩展或重启插件";
    if (error === "BROWSER_BUSY" || error === "DESKTOP_BUSY" || error === "DESKTOP_LEASE_UNAVAILABLE" || error === "INPUT_BUSY") return "浏览器或桌面正忙";
    if (error === "BROWSER_OPERATION_TIMEOUT" || error === "BROWSER_EXTENSION_TIMEOUT" || error === "SCRIPT_TIMEOUT" || error === "NATIVE_TIMEOUT") return "执行超时";
    if (error === "WAIT_CANCELLED" || error === "BROWSER_OPERATION_CANCELLED" || error === "QUEUE_CANCELLED" || error === "SCRIPT_CANCELLED") return "操作已取消";
    if (error === "BROWSER_TAB_LOAD_PENDING" || error === "BROWSER_TRANSITION_PENDING" || error === "BROWSER_NAVIGATION_PENDING") return "页面仍在切换或加载中";
    if (error === "STALE_OBSERVATION") {
      if (details.reason === "replaced") return "已有更新的观察结果";
      if (details.reason === "consumed") return "该观察已用于之前的操作";
      if (details.reason === "evicted" || details.reason === "unknown") return "找不到该观察记录";
      return "界面状态已变化";
    }
    if (error === "STALE_SESSION") return "会话状态已变更";
    if (error === "CLOSED" || error === "NATIVE_DISCONNECTED" || error === "HELPER_MISSING") return "电脑控制服务未连接";
    if (error === "OUT_OF_SCOPE" || error === "INVALID_SCOPE" || error === "UNSUPPORTED_SCOPE") return "目标不在允许范围内";
    if (error === "READ_ONLY" || error === "CAPABILITY_DISABLED" || error === "DESKTOP_ACCESS_REQUIRED"
      || error.endsWith("PERMISSION_REQUIRED") || error.startsWith("POLICY_")) return "权限不足";
    if (error === "INVALID_ARGUMENT" || error === "INVALID_ACTION" || error === "UNSUPPORTED_ADAPTER") return "工具参数无效";
    if (error === "TARGET_GONE" || error === "AMBIGUOUS_WINDOW") return "目标窗口不可用";
  } catch { /* Non-JSON tool error falls through to category regexes. */ }
  return /ENOENT|not found|no such file/i.test(text) ? "未找到文件或命令"
    : /EACCES|permission denied/i.test(text) ? "权限不足"
    : /timed? out/i.test(text) ? "执行超时" : "工具执行失败";
}

export function toolResult(item: ChatToolActivity, result: unknown, failed: boolean, partial = false) {
  const parts = fields(result).content;
  const text = Array.isArray(parts) ? parts.filter(part => part?.type === "text" && typeof part.text === "string")
    .map(part => part.text as string).join("\n") : "";
  if (item.name === "bash") {
    shellResult(item, text, partial, !!fields(fields(result).details).truncation || text.endsWith("...(truncated)"));
  } else if (text) {
    item.output = diagnosticText(text);
  }
  if (failed) {
    item.error = classifyToolError(item.name, text);
    // Only machine-readable failures can suggest setup. Never act on prose,
    // navigation ambiguity, an approval denial or a website policy restriction.
    if (item.name.startsWith("computer_")) {
      let code: unknown;
      try { code = fields(JSON.parse(text)).error; }
      catch { if (item.name === "computer_open_url") code = text; }
      if (code === "BROWSER_EXTENSION_NOT_CONNECTED" || code === "BROWSER_USER_PAUSED"
          || code === "disconnected" || code === "paused") item.computerSetup = "browser";
      if (code === "ACCESSIBILITY_PERMISSION_REQUIRED" || code === "SCREEN_RECORDING_PERMISSION_REQUIRED") {
        item.computerSetup = "desktop";
      }
    }
    return;
  }
  if (item.name.startsWith("computer_")) {
    try {
      const data = JSON.parse(text);
      const observation = data.observation ?? data;
      const list = item.name === "computer_targets" ? data.targets : observation.interactive_elements;
      if (Array.isArray(list)) item.count = observation.meta?.presentation?.total_matches ?? list.length;
    } catch { /* No count for unstructured output. */ }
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
