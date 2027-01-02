import type { ChatToolActivity } from "@micromatrix/control-plane";
import { diagnosticText, passwordMask } from "./diagnostics.js";

// Test names and exception text can echo environment variables and headers.
// Mask before publishing any command, partial line set or terminal result.
export function terminalText(value: unknown) {
  return diagnosticText(value)
    .replace(/((?:authorization|(?:set-)?cookie)["']?\s*:\s*)[^\r\n]+/gi, "$1" + passwordMask)
    .replace(/(\bbearer\s+)[\w.+/=-]+/gi, "$1" + passwordMask)
    .replace(/((?:\b[\w-]{0,64}(?:token|api[_-]?key|secret|access[_-]?key)|密钥|令牌)["']?\s*[:=：]\s*|--(?:token|api-key|secret)\s+)("[^"\r\n]*"|'[^'\r\n]*'|[^\s&;,'"}]+)/gi, "$1" + passwordMask)
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{12,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, passwordMask);
}

export function shellCommand(value: unknown) {
  return terminalText(value).trim();
}

export function shellDisplayState(detail: string) {
  return { truncated: false, redacted: detail.includes(passwordMask) };
}

export function shellResult(item: ChatToolActivity, raw: string, partial: boolean, truncated: boolean) {
  delete item.output;
  // Pi streams cumulative snapshots. Wait for a newline before displaying
  // the last line, where a password assignment may still be incomplete.
  const text = partial ? raw.slice(0, raw.lastIndexOf("\n") + 1) : raw;
  const visible = terminalText(text).replace(/\n$/, "");
  item.terminal = shellDisplayState(item.detail);
  item.terminal.truncated = truncated;
  item.terminal.redacted ||= visible.includes(passwordMask);
  if (!visible || visible === "(no output)") {
    item.count = 0;
    return;
  }
  item.output = visible;
  item.count = visible.split("\n").length;
}
