import { stripVTControlCharacters } from "node:util";
import type { ChatToolActivity } from "@micromatrix/control-plane";
import { publicAnswer } from "./visible-text.js";

// Pi sends cumulative terminal snapshots. Only the display copy passes through
// this file, before it can enter a Chat event or a persisted turn.
function plainText(value: string) {
  return stripVTControlCharacters(value).replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "");
}

const credential = /(?:password|passwd|passphrase|secret|token|api[-_ ]?key|access[-_ ]?key|private[-_ ]?key|authorization|cookie|credential|signature|bearer)\b|(?:^|[?&\s"'_-])(?:auth|key|sig|pwd|session(?:id)?)["']?\s*[:=]|:\/\/[^\s/]+@/i;
const keyMaterial = /\b(?:sk-|gh[pousr]_|github_pat_|glpat-|[AS]KIA|xox[baprs]-|AIza)[\w-]{6,}|\beyJ[\w-]+\.[\w-]+\.|-----BEGIN /i;
const sensitiveSource = /(?:^|[\s;&|()])(?:printenv|declare -[px]|security|keychain|pass|op|vault)(?=\s|$|[;&|])|(?:^|[\s;&|()])(?:env|set|export)\s*(?:$|[;&|])|\.env\b|\.npmrc\b|\.netrc\b|\.ssh\/|\.aws\/|\.git-credentials|\.pem\b|process\.env|os\.environ|\$\{?\w*(?:KEY|PASS|AUTH)\b/i;
const privateArgument = /(?:^|\s)--(?:user|proxy-user|password|key|auth)(?:=|\s)|(?:^|\s)\w*(?:KEY|PASS|AUTH)=|\bcurl\b[^\n]*\s-[ub]/i;

function containsSecret(text: string) {
  if (credential.test(text) || keyMaterial.test(text) || privateArgument.test(text)) return true;
  // Long paths, separators and repeated text are common in commands and logs.
  // Keep masking opaque key-like values without using line length as a cutoff.
  return text.match(/[A-Za-z0-9+_=-]{40,}/g)?.some(word => new Set(word).size >= 12) ?? false;
}

export function shellCommand(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  const command = plainText(value).trim();
  if (containsSecret(command) || publicAnswer(command) !== command) {
    const program = command.match(/^[\w.-]+(?=\s|$)/)?.[0];
    return program && !containsSecret(program) ? program + " …" : "[REDACTED]";
  }
  return command;
}

export function shellDisplayState(detail: string) {
  return { truncated: false, redacted: !detail || detail === "[REDACTED]" || detail.endsWith(" …") };
}

export function shellResult(item: ChatToolActivity, raw: string, partial: boolean, truncated: boolean) {
  delete item.output;
  const text = plainText(raw);
  // A snapshot can end in the middle of a token, URL or escape sequence.
  const complete = partial || truncated ? text.slice(0, text.lastIndexOf("\n") + 1) : text;
  const lines = !complete || complete === "(no output)" ? [] : complete.replace(/\n$/, "").split("\n");
  item.count = lines.length;
  item.terminal = shellDisplayState(item.detail);
  item.terminal.truncated = truncated;
  if (!lines.length) return;
  if (item.terminal.redacted || sensitiveSource.test(item.detail)) {
    item.terminal.redacted = true;
    return;
  }
  // Keep ordinary stdout and stderr, including indentation and blank lines.
  // Withhold multi-line sensitive blocks as a unit, even before their end arrives.
  const visible = publicAnswer(complete);
  item.terminal.redacted = visible !== complete;
  const safe: string[] = [];
  for (const line of visible.replace(/\n$/, "").split("\n")) {
    if (/-----BEGIN |-----END /i.test(line) || (credential.test(line) && /[:=]\s*["'|>\[{]?\s*$/.test(line))) {
      item.terminal.redacted = true;
      break;
    }
    if (containsSecret(line)) {
      item.terminal.redacted = true;
      continue;
    }
    safe.push(line);
  }
  if (safe.length) item.output = safe.join("\n");
}
