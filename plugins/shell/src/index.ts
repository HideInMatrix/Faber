import { createBashTool } from "@earendil-works/pi-coding-agent";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { registerAgentTools } from "@micromatrix/pi-body";
import type { BodyPlugin } from "@micromatrix/plugin-kit";

export function createShellPlugin(resolveWorkspace?: () => string): BodyPlugin {
  return {
    id: "shell",
    displayName: "Pi shell tool",
    createTools: ({ workspace }) => {
      if (!resolveWorkspace) return [createBashTool(workspace)];
      let currentWorkspace = resolveWorkspace();
      let cached: AgentTool = createBashTool(currentWorkspace);
      return [{
        ...cached,
        execute(toolCallId, params, signal, onUpdate) {
          const nextWorkspace = resolveWorkspace();
          if (nextWorkspace !== currentWorkspace) {
            currentWorkspace = nextWorkspace;
            cached = createBashTool(currentWorkspace);
          }
          return cached.execute(toolCallId, params, signal, onUpdate);
        },
      }];
    },
    installPiExtension(pi, context) {
      registerAgentTools(pi, this.createTools(context));
    },
  };
}
