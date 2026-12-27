import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import type { ToolExecutionGate } from "@micromatrix/approval";
import { ExternalMcpError, resolveMcpInvocation, type PluginRegistry } from "@micromatrix/plugin-kit";
import { WorkspaceBoundary } from "@micromatrix/plugin-workspace";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { isAbsolute, parse, relative, resolve } from "node:path";

const MAX_TOOL_TEXT_CHARS = 24_000;
const MAX_TOOL_IMAGES = 2;

function normalizeContent(parts: readonly (TextContent | ImageContent)[]): (TextContent | ImageContent)[] {
  const out: (TextContent | ImageContent)[] = [];
  let textChars = 0;
  let truncated = false;
  let images = 0;
  for (const part of parts) {
    if (part.type === "text") {
      if (textChars >= MAX_TOOL_TEXT_CHARS) {
        truncated = true;
        continue;
      }
      const room = MAX_TOOL_TEXT_CHARS - textChars;
      if (part.text.length > room) {
        out.push({ type: "text", text: part.text.slice(0, room) });
        textChars = MAX_TOOL_TEXT_CHARS;
        truncated = true;
      } else {
        out.push({ type: "text", text: part.text });
        textChars += part.text.length;
      }
    } else if (part.type === "image" && images < MAX_TOOL_IMAGES) {
      out.push({ type: "image", data: part.data, mimeType: part.mimeType });
      images += 1;
    }
  }
  if (truncated) out.push({ type: "text", text: "\n...(truncated)" });
  if (!out.length) out.push({ type: "text", text: "(no output)" });
  return out;
}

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

// Project all registered Faber tools into local Chat mode, reusing the exact
// approval policy, computer-use classification, and mcp_call gateway checks.
export function chatPluginTools(_workspace: string, thread: string, registry: PluginRegistry,
  gate: ToolExecutionGate, isCurrent: () => boolean, browserMode?: string): AgentTool[] {
  const context = {
    authentication: "anonymous" as const,
    subjectId: "faber-local",
    sessionId: thread,
    clientName: "Faber Chat",
  };
  const project = (tool: AgentTool, internal = false): AgentTool => ({
    ...tool,
    async execute(id, raw, signal, update): Promise<AgentToolResult> {
      signal?.throwIfAborted();
      if (!isCurrent() || registry.getTool(tool.name) !== tool) throw new Error("对话已变更，请重新打开。");
      const isMcpGateway = tool.name === "mcp_call" && registry.ownerOf("mcp_call") === "mcp-management";
      const gateway = isMcpGateway ? resolveMcpInvocation(registry, raw) : undefined;
      const target = gateway?.tool ?? tool;
      const targetName = gateway?.name ?? tool.name;
      const args = gateway?.arguments
        ?? (raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {});
      await gate.authorize(targetName, args, context, signal);
      signal?.throwIfAborted();
      if (!isCurrent() || registry.getTool(tool.name) !== tool) throw new Error("对话已变更，请重新打开。");
      gateway?.assertCurrent();
      try {
        const result = await target.execute(id, args, signal, update);
        return internal ? result : { content: normalizeContent(result.content), details: {} };
      } catch (error) {
        if (error instanceof ExternalMcpError) {
          const content = Array.isArray(error.result.content) ? error.result.content : [];
          const text = content
            .map(part => part && typeof part === "object" && Reflect.get(part, "type") === "text" && typeof Reflect.get(part, "text") === "string"
              ? String(Reflect.get(part, "text")) : "")
            .filter(Boolean)
            .join("\n")
            .slice(0, MAX_TOOL_TEXT_CHARS);
          throw new Error(text || "外部 MCP 工具调用失败");
        }
        throw error;
      }
    },
  });
  const tools = registry.listTools().map(tool => project(tool));
  // Only browser sessions owned by the plugin support creating a task tab.
  if ((browserMode === "managed" || browserMode === "extension") && !registry.getTool("computer_open_url")) {
    const owned = (name: string) => {
      const tool = registry.getTool(name);
      return tool && registry.ownerOf(name) === "mcp:computer_use" ? project(tool, true) : undefined;
    };
    const targets = owned("computer_targets"), observe = owned("computer_observe"), act = owned("computer_act");
    if (targets && observe && act) tools.unshift(openUrlTool(targets, observe, act));
  }
  return tools;
}

// Small models often invent observation IDs. Keep the session protocol inside
// Faber and route each step through the same scoped, approved Pi tools.
function openUrlTool(targets: AgentTool, observe: AgentTool, act: AgentTool): AgentTool {
  return {
    name: "computer_open_url", label: "Open URL",
    description: "Open a website in a new browser tab (打开浏览器访问网址). Supply only the HTTP(S) URL.",
    parameters: { type: "object", properties: { url: { type: "string", minLength: 1, maxLength: 4096 } },
      required: ["url"], additionalProperties: false } as AgentTool["parameters"],
    async execute(_id, input, signal) {
      const raw = (input as { url: string }).url.trim();
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid browser URL");
      const session = "browser:session";
      await targets.execute(randomUUID(), { adapter: "browser" }, signal);
      const state = await observe.execute(randomUUID(), { adapter: "browser", target: session }, signal);
      const first = state.content[0];
      const observation = first?.type === "text" ? JSON.parse(first.text) : undefined;
      const observationId = observation?.meta?.observation_id;
      if (!observationId || !observation.interactive_elements?.some((item: { id: string; metadata?: { operations?: string[] } }) =>
        item.id === session && item.metadata?.operations?.includes("new_tab"))) throw new Error("Browser session unavailable");
      const result = await act.execute(randomUUID(), { observation_id: observationId, target: session,
        action_type: "invoke_function", params: { operation: "new_tab", url: url.href } }, signal);
      const part = result.content[0];
      const after = part?.type === "text" ? JSON.parse(part.text).observation?.environment : undefined;
      const target = after?.last_created_target;
      if (typeof target !== "string" || !target || target === observation.environment?.last_created_target ||
        !after.tabs?.some((tab: {target: string}) => tab.target === target)) throw new Error("New tab unconfirmed");
      return { content: [{ type: "text", text: JSON.stringify({ opened: true, target }) }], details: {} };
    },
  };
}
