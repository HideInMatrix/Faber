import path from "node:path";
import type { RuntimeSupervisor } from "../runtime/supervisor.js";
import { chatPluginTools, chatWorkspaceTools } from "./tools.js";
import { ChatService } from "./service.js";
import { ChatProviderRegistry } from "@micromatrix/chat-providers";
import { SqliteChatStore } from "./store.js";

export function createLocalChat(runtime: RuntimeSupervisor, chatDir: string) {
  const chatHost = runtime.createChatHost(chatDir);
  const providerRegistry = new ChatProviderRegistry(path.join(chatDir, "providers.json"));
  const chat = new ChatService(
    providerRegistry,
    new SqliteChatStore(chatDir),
    () => chatHost.workspace,
    (workspace, thread) => {
      const { registry, gate, isCurrent } = chatHost.piToolScope(workspace);
      return chatWorkspaceTools(workspace, thread, registry, gate, isCurrent);
    },
    {
      observeApproval: listener => chatHost.approval.observe(listener),
      setWorkspace: workspace => chatHost.setWorkspace(workspace),
      setPermissionMode: mode => chatHost.setPermissionMode(mode),
      pluginTools: async (workspace, thread, reviewer, chooseProfile, computer) => {
        await chatHost.ensureLocalPlugins();
        const { registry, gate, isCurrent, capabilities } = chatHost.piToolScope(workspace, reviewer);
        return {
          tools: chatPluginTools(workspace, thread, registry, gate, isCurrent, chatHost.computerUseStatus().browser?.mode, chooseProfile, computer),
          capabilities: capabilities(),
          plugins: chatHost.chatPluginStatus().plugins,
        };
      },
      pluginStatus: () => chatHost.chatPluginStatus(),
      activatePlugins: async () => {
        await chatHost.ensureLocalPlugins();
        return chatHost.chatPluginStatus();
      },
      deactivatePlugins: async () => {
        await chatHost.stopLocalPlugins();
        return chatHost.chatPluginStatus();
      },
    },
  );
  return { chat, chatHost };
}
