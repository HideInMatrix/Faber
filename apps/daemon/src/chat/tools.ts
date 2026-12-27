import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ToolExecutionGate } from "@micromatrix/approval";
import type { PluginRegistry } from "@micromatrix/plugin-kit";
import { WorkspaceBoundary } from "@micromatrix/plugin-workspace";
import { realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { isAbsolute, parse, relative, resolve } from "node:path";

// Project the existing Pi tools into the local read-only scope. Keep the registered
// execute function so validation, extension hooks and cancellation remain intact.
export function chatWorkspaceTools(workspace: string, thread: string, registry: PluginRegistry,
  gate: ToolExecutionGate, isCurrent: () => boolean): AgentTool[] {
  const root = realpathSync(workspace);
  if (parse(root).root === root) throw new Error("请先选择具体的工作目录。");
  const boundary = new WorkspaceBoundary(root);
  const context = { authentication: "anonymous" as const, subjectId: "faber-local", sessionId: thread, clientName: "Faber Chat" };
  return registry.listTools().filter(tool => registry.ownerOf(tool.name) === "workspace" &&
    (tool.name === "read" || tool.name === "ls")).map(tool => ({
    ...tool,
    async execute(id, raw, signal, update) {
      const input = raw as Record<string, unknown>;
      const path = input.path ?? (tool.name === "ls" ? "." : undefined);
      if (typeof path !== "string" || !path || path.length > 512 || isAbsolute(path) || path.startsWith("~")
        || path.split(/[\\/]/).some(part => part.startsWith(".") && part !== ".")) throw new Error("工作区路径不可用");
      const target = await boundary.existing(path);
      if (relative(root, target).split(/[\\/]/).some(part => part.startsWith("."))) throw new Error("工作区路径不可用");
      const info = await stat(target);
      if (tool.name === "read" ? !info.isFile() || info.size > 512 * 1024 : !info.isDirectory()) {
        throw new Error("文件过大或类型不支持");
      }
      const args = { path: resolve(workspace, path), limit: Math.min(100, Math.max(1, Number(input.limit) || 100)),
        ...(tool.name === "read" && input.offset !== undefined ? { offset: input.offset } : {}) };
      await gate.authorize(tool.name, args, context, signal);
      signal?.throwIfAborted();
      if (!isCurrent() || registry.getTool(tool.name) !== tool) throw new Error("对话已变更，请重新打开。");
      try {
        const result = await tool.execute(id, args, signal, update);
        const text = result.content.map(part => part.type === "text" ? part.text : "").join("\n").slice(0, 3500);
        return { content: [{ type: "text" as const, text }], details: {} };
      } catch {
        throw new Error("工作区路径不可用");
      }
    },
  }));
}
