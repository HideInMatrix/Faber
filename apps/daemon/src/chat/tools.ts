import { observationError, observationText } from "./computer-observation.js";
import type { ChatComputerTurn } from "./computer-turn.js";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import type { ToolExecutionGate } from "@micromatrix/approval";
import { ExternalMcpError, resolveMcpInvocation, type PluginRegistry } from "@micromatrix/plugin-kit";
import { WorkspaceBoundary } from "@micromatrix/plugin-workspace";
import { openUrlTool, type ChooseBrowserProfile } from "./open-url.js";
import { realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import { isAbsolute, parse, relative, resolve } from "node:path";

const MAX_TOOL_TEXT_CHARS = 24_000;
const MAX_TOOL_IMAGES = 2;

// The chat prompt states the shared privacy, routing and handoff rules once.
// External MCP clients still receive the full standalone tool descriptions.
const chatDescriptions: Record<string, string> = {
  computer_targets: "List tabs or windows. Explicit browser discovery can start a managed browser.",
  computer_observe: "Read a target. Copy the entire page:... target, including the final tab number. Never use a profile ID alone. Omit adapter for page: IDs.",
  computer_inspect: "For form fields use editable=true alone, without query or type. Otherwise search cached controls with query alone first (use the search words for result links). Omit type and source unless known. type matches an exact control role, never HTML tags or any wildcard. Use offset=next_offset for more. Omit observation_id for the latest view.",
  computer_act: 'Use the editable input itself for set_value and Enter. Never click a search container to fill it. DOM examples: {"target":"id","action_type":"set_value","params":{"value":"text"}} or {"target":"id","action_type":"invoke_function","params":{"operation":"click"}}. For Enter use {"operation":"press","key":"enter"}. WebMCP uses call_webmcp_tool. Verify returned state.',
};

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
        const images = result.content.filter(part => part.type === "image").slice(0, MAX_TOOL_IMAGES);
        return { content: [{ type: "text" as const, text }, ...images], details: {} };
      } catch {
        throw new Error("工作区路径不可用");
      }
    },
  }));
}

// Older Computer Use packages expose session inputs only under oneOf.
// Mirror the operation and fields for clients that read top-level properties.
// Keep the original branches intact for Pi and server-side validation.
function sessionParameters(schema: AgentTool["parameters"]) {
  const input = schema as { properties?: unknown; oneOf?: { properties: { operation: { const: string } } }[] };
  if (input.properties || !Array.isArray(input.oneOf) || !input.oneOf.length) return schema;
  const fields = input.oneOf.map(branch => branch?.properties);
  if (!fields.every(field => typeof field?.operation?.const === "string")) return schema;
  return { ...schema, required: ["operation"], properties: {
    ...Object.assign({}, ...fields),
    operation: { type: "string", enum: fields.map(field => field.operation.const) },
  } } as AgentTool["parameters"];
}

// Project all registered Faber tools into local Chat mode, reusing the exact
// approval policy, computer-use classification, and mcp_call gateway checks.
export function chatPluginTools(_workspace: string, thread: string, registry: PluginRegistry,
  gate: ToolExecutionGate, isCurrent: () => boolean, browserMode?: string, chooseProfile?: ChooseBrowserProfile, computer?: ChatComputerTurn): AgentTool[] {
  const context = {
    authentication: "anonymous" as const,
    subjectId: "faber-local",
    sessionId: thread,
    clientName: "Faber Chat",
  };
  const ownedByComputer = (name: string) => registry.ownerOf(name) === "mcp:computer_use";
  // Only the local Chat projection may omit these fields. MCP, approval and
  // runtime validation always receive the concrete, bound arguments.
  function shortcut(tool: AgentTool) {
    const description = chatDescriptions[tool.name];
    if (!computer || !description || !ownedByComputer(tool.name)) return {};
    const { $schema: _dialect, required, properties, ...schema } = tool.parameters as AgentTool["parameters"] & {
      $schema?: string; required?: string[]; properties?: Record<string, unknown>;
    };
    const optional = tool.name === "computer_observe" ? "adapter" :
      ["computer_act","computer_inspect"].includes(tool.name) ? "observation_id" : undefined;
    // Native subtree scopes do not apply to browser pages. Never mutate the
    // registry's shared declaration or remove constraints from the MCP server.
    const fields = { ...properties };
    if (computer.web && tool.name === "computer_observe") delete fields.scope;
    if (computer.web && tool.name === "computer_inspect") delete fields.view;
    return {
      parameters: { ...schema, properties: fields,
        ...(required ? { required: required.filter((key: string) => key !== optional) } : {}) } as AgentTool["parameters"],
      description,
    };
  }
  const project = (tool: AgentTool, internal = false): AgentTool => ({
    ...tool,
    ...(!internal && shortcut(tool)),
    ...(tool.name === "computer_session" && registry.ownerOf(tool.name) === "mcp:computer_use"
      ? { parameters: sessionParameters(tool.parameters) } : {}),
    async execute(id, raw, signal, update): Promise<AgentToolResult> {
      signal?.throwIfAborted();
      if (!isCurrent() || registry.getTool(tool.name) !== tool) throw new Error("对话已变更，请重新打开。");
      const isMcpGateway = tool.name === "mcp_call" && registry.ownerOf("mcp_call") === "mcp-management";
      const gateway = isMcpGateway ? resolveMcpInvocation(registry, raw) : undefined;
      const target = gateway?.tool ?? tool;
      const targetName = gateway?.name ?? tool.name;
      const supplied = gateway?.arguments
        ?? (raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {});
      const args = computer && !internal && !gateway && ownedByComputer(targetName)
        ? computer.bind(targetName, supplied) : supplied;
      await gate.authorize(targetName, args, context, signal);
      signal?.throwIfAborted();
      if (!isCurrent() || registry.getTool(tool.name) !== tool) throw new Error("对话已变更，请重新打开。");
      gateway?.assertCurrent();
      try {
        const execute = () => target.execute(id, args, signal, update);
        const result = computer && registry.ownerOf(targetName) === "mcp:computer_use"
          ? await computer.execute(registry, isCurrent, targetName, args, execute)
          : await execute();
        if (internal) return result;
        const first = result.content[0];
        if (registry.ownerOf(targetName) === "mcp:computer_use" && first?.type === "text") {
          const text = observationText(targetName, first.text, "full", computer?.observationChars ?? MAX_TOOL_TEXT_CHARS);
          if (text !== undefined) {
            const images = result.content.filter(part => part.type === "image").slice(0, MAX_TOOL_IMAGES);
            return { content: [{ type: "text", text }, ...images], details: { computerObservation: targetName } };
          }
        }
        return { content: normalizeContent(result.content), details: {} };
      } catch (error) {
        if (error instanceof ExternalMcpError) {
          const content = Array.isArray(error.result.content) ? error.result.content : [];
          const text = content
            .map(part => part && typeof part === "object" && Reflect.get(part, "type") === "text" && typeof Reflect.get(part, "text") === "string"
              ? String(Reflect.get(part, "text")) : "")
            .filter(Boolean)
            .join("\n");
          if (text && registry.ownerOf(targetName) === "mcp:computer_use") {
            throw new Error(observationError(text, MAX_TOOL_TEXT_CHARS));
          }
          throw new Error(text.slice(0, MAX_TOOL_TEXT_CHARS) || "外部 MCP 工具调用失败");
        }
        throw error;
      }
    },
  });
  // A partial/legacy provider may not offer the normal discovery + inspection path.
  const compact = computer && ["computer_targets", "computer_observe", "computer_inspect"].every(ownedByComputer);
  const tools = registry.listTools().filter(tool => !compact || !ownedByComputer(tool.name) ||
    computer.visible(tool.name)).map(tool => project(tool));
  // Only browser sessions owned by the plugin support creating a task tab.
  if ((browserMode === "managed" || browserMode === "extension") && !registry.getTool("computer_open_url")) {
    const owned = (name: string) => {
      const tool = registry.getTool(name);
      return tool && registry.ownerOf(name) === "mcp:computer_use" ? project(tool, true) : undefined;
    };
    const targets = owned("computer_targets"), observe = owned("computer_observe"), act = owned("computer_act");
    if (targets && observe && act) {
      const page = computer?.followPage ? tools.find(t => t.name === "computer_observe") : undefined;
      const startup = browserMode === "extension" && computer ? undefined : targets;
      tools.unshift(openUrlTool(startup, observe, act, chooseProfile, page));
      // Keep private, gated startup discovery inside open_url. An exclusive
      // new-tab task has no need to enumerate unrelated tabs in the transcript.
      if (computer?.newTabOnly) return tools.filter(tool => tool.name !== "computer_targets");
    }
  }
  return tools;
}
