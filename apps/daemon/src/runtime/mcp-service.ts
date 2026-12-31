import type { ToolExecutionGate } from "@micromatrix/approval";
import { McpHttpService } from "@micromatrix/mcp-server";
import { LocalOAuthServer, type OAuthTokenStore, type RegisteredClientStore } from "@micromatrix/oauth";
import type { PluginLogger, PluginRegistry } from "@micromatrix/plugin-kit";
import { authorizeScript } from "@micromatrix/web-assets";
import type { DaemonConfig } from "../config.js";
import { APP_VERSION } from "../version.js";

export function createMcpService(config: DaemonConfig, registry: PluginRegistry,
  logger: PluginLogger, clients: RegisteredClientStore, tokens: OAuthTokenStore, executionGate: ToolExecutionGate) {
  const authorization = new LocalOAuthServer({
    password: config.oauthPassword,
    pageScript: authorizeScript,
    staticBearerToken: config.authToken,
    registeredClients: clients,
    tokenStore: tokens,
    onEvent: (event) => {
      const level = event.type.endsWith("_rejected") ? "warn" : "info";
      const clientId = event.clientId
        ? (event.clientId.startsWith("faber_") ? `${event.clientId.slice(0, 14)}…` : event.clientId.slice(0, 80))
        : undefined;
      logger.log(level, `OAuth ${event.type}`, {
        status: event.status,
        ...(clientId ? { clientId } : {}),
        ...(event.error ? { error: event.error } : {}),
        ...(event.detail ? { detail: event.detail } : {}),
        ...(event.count !== undefined ? { count: event.count } : {}),
      });
    },
  });
  return new McpHttpService({
    host: config.host,
    port: config.port,
    authorization,
    registry,
    logger,
    executionGate,
    serverInfo: { name: "Faber", version: APP_VERSION },
  });
}
