import { posix } from "node:path";
import type { ChatSource } from "@micromatrix/control-plane";
import { diagnosticText } from "./diagnostics.js";

const sensitive = /(?:bearer|basic)\s+\S+|(?:password|passwd|token|api[ _-]?key|secret|authorization|cookie|密码|密钥|令牌)["']?\s*[:=：]\s*\S|\b(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{12,}|\beyJ[\w-]+\.[\w-]+\./i;

export function hostname(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  const raw = value.trim();
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw);
  return url && (url.protocol === "http:" || url.protocol === "https:") ? url.hostname : "";
}

function safeLabel(value: unknown): string {
  if (typeof value !== "string" || sensitive.test(value.normalize("NFKC"))) return "";
  const label = diagnosticText(value).trim().replace(/\s+/g, " ");
  if (/\[PASSWORD\]|:\/\/|[?#]|(?:^|\s)(?:[\\/]|\w:[\\/]|~[\\/])/.test(label)) return "";
  return label.slice(0, 160);
}

// Keep only a candidate, never the full arguments or the contents of a file.
// The caller commits it only after the matching successful execution.
export function sourceCandidate(name: string, args: unknown): ChatSource | undefined {
  if (!args || typeof args !== "object") return;
  const input = args as Record<string, unknown>;
  if (["read", "ls", "find", "grep", "write", "edit"].includes(name)) {
    const path = input.path;
    if (typeof path !== "string" || !path.trim() || path.length > 4096 || path !== diagnosticText(path)
        || /^(?:[\\/]|~[\\/])|[:?#\r\n]|%(?:2e|2f|5c)/i.test(path) || sensitive.test(path)) return;
    const relative = path.replaceAll("\\", "/");
    if (relative.split("/").includes("..")) return;
    const target = posix.normalize(relative).replace(/\/$/, "");
    return { kind: "file", label: target, target, action: name === "write" || name === "edit" ? "write" : "read" };
  }
  if (name === "computer_open_url") {
    const label = hostname(input.url);
    if (label) return { kind: "web", label, action: "visit" };
  }
  if (name === "skills_read") {
    const label = safeLabel(input.id);
    if (label && !/[\\/]/.test(label)) return { kind: "skill", label, action: "read" };
  }
  if (["faber_memory_search", "faber_memory_record", "faber_memory_save"].includes(name)) {
    const label = safeLabel(input.title || input.query);
    if (label) return { kind: "memory", label, action: name === "faber_memory_search" ? "read" : "write" };
  }
}

export function addSource(sources: ChatSource[], source: ChatSource): ChatSource[] {
  const existing = sources.find(item => item.kind === source.kind && item.label === source.label);
  if (existing) {
    if (existing.action !== "read" || source.action !== "write") return sources;
    return sources.map(item => item === existing ? source : item);
  }
  return sources.length < 30 ? [...sources, source] : sources;
}
