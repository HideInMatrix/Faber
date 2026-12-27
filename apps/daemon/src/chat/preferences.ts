import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ApprovalMode } from "@micromatrix/approval";

export interface ChatPreferences {
  workspace: string;
  permissionMode: ApprovalMode;
}

export function saveChatPreferences(directory: string, {workspace, permissionMode}: ChatPreferences) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, "settings.json");
  const temporary = path + "." + process.pid + ".tmp";
  writeFileSync(temporary, JSON.stringify({ workspace, permissionMode }, null, 2) + "\n", { mode: 0o600 });
  renameSync(temporary, path);
}

export function loadChatPreferences(directory: string, previousWorkspace: string): ChatPreferences {
  const file = join(directory, "settings.json");
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (typeof saved?.workspace !== "string" || !isAbsolute(saved.workspace)) throw new Error("Invalid chat workspace");
    return { workspace: saved.workspace, permissionMode: saved.permissionMode === "trusted" || saved.permissionMode === "dangerous"
      ? saved.permissionMode : "safe" };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    // One-time migration keeps workspace-keyed history visible, never inherits elevated access.
    const initial = { workspace: previousWorkspace, permissionMode: "safe" } as const;
    saveChatPreferences(directory, initial);
    return initial;
  }
}
