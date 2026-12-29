import type { ChatToolActivity } from "@micromatrix/control-plane";
import { diagnosticText, passwordMask } from "./diagnostics.js";

export function shellCommand(value: unknown) {
  return diagnosticText(value).trim();
}

export function shellDisplayState(detail: string) {
  return { truncated: false, redacted: detail.includes(passwordMask) };
}

export function shellResult(item: ChatToolActivity, raw: string, partial: boolean, truncated: boolean) {
  delete item.output;
  // Pi streams cumulative snapshots. Wait for a newline before displaying
  // the last line, where a password assignment may still be incomplete.
  const text = partial ? raw.slice(0, raw.lastIndexOf("\n") + 1) : raw;
  const visible = diagnosticText(text).replace(/\n$/, "");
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
