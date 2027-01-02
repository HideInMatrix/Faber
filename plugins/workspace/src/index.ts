import {
  createEditTool,
  createFindTool,
  createGrepTool,
  createLsTool,
  createReadTool,
  createWriteTool,
} from "@earendil-works/pi-coding-agent";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { registerAgentTools } from "@micromatrix/pi-body";
import type { BodyPlugin } from "@micromatrix/plugin-kit";

import { WorkspaceBoundary } from "./boundary.js";

export { WorkspaceBoundary, WorkspaceBoundaryError } from "./boundary.js";

function guardExistingPath(tool: AgentTool, boundary: WorkspaceBoundary): AgentTool {
  return {
    ...tool,
    async execute(toolCallId, params, signal, onUpdate) {
      const value = params as { readonly path?: unknown };
      const path = typeof value.path === "string" ? value.path : ".";
      await boundary.existing(path);
      return tool.execute(toolCallId, params, signal, onUpdate);
    },
  };
}

// Pi's default receipt is identical for creation and overwrite. Use the
// existing path check inside Pi's mutation queue, scoped to this invocation.
function workspaceWriter(workspace: string, boundary: WorkspaceBoundary): AgentTool {
  const writer = (report?: (created: boolean) => void) =>
    createWriteTool(workspace, { operations: boundary.writeOperations(report) });
  return {
    ...writer(),
    async execute(id, args, signal, update) {
      let created: boolean | undefined;
      const input = args as Parameters<ReturnType<typeof writer>["execute"]>[1];
      const result = await writer(value => { created = value; }).execute(id, input, signal, update);
      if (created === undefined) return result;
      const action = created ? "created" : "updated";
      return { ...result, content: [{ type: "text" as const, text: `Successfully ${action} ${input.path}` }] };
    },
  };
}

function buildWorkspaceTools(workspace: string): readonly AgentTool[] {
  const boundary = new WorkspaceBoundary(workspace);
  return [
    createReadTool(workspace, { operations: boundary.readOperations() }),
    createGrepTool(workspace, { operations: boundary.grepOperations() }),
    guardExistingPath(createFindTool(workspace), boundary),
    createLsTool(workspace, { operations: boundary.lsOperations() }),
    createEditTool(workspace, { operations: boundary.editOperations() }),
    workspaceWriter(workspace, boundary),
  ];
}

export function createWorkspacePlugin(resolveWorkspace?: () => string): BodyPlugin {
  return {
    id: "workspace",
    displayName: "Pi workspace tools",
    createTools: ({ workspace }) => {
      if (!resolveWorkspace) return buildWorkspaceTools(workspace);
      let currentWorkspace = resolveWorkspace();
      let cached = new Map(buildWorkspaceTools(currentWorkspace).map((tool) => [tool.name, tool]));
      const currentTool = (name: string): AgentTool => {
        const nextWorkspace = resolveWorkspace();
        if (nextWorkspace !== currentWorkspace) {
          currentWorkspace = nextWorkspace;
          cached = new Map(buildWorkspaceTools(currentWorkspace).map((tool) => [tool.name, tool]));
        }
        return cached.get(name)!;
      };
      return [...cached.values()].map((template) => ({
        ...template,
        execute(toolCallId, params, signal, onUpdate) {
          return currentTool(template.name).execute(toolCallId, params, signal, onUpdate);
        },
      }));
    },
    installPiExtension(pi, context) {
      registerAgentTools(pi, this.createTools(context));
    },
  };
}
