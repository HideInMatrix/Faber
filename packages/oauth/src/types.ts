import type { OAuthProtocolRegistry, RegisteredClientStore } from "./protocols.js";
import type { OAuthTokenStore } from "./token-store.js";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface OAuthAuditEvent {
  readonly type:
    | "client_registered"
    | "client_deduplicated"
    | "authorize_rejected"
    | "token_issued"
    | "token_refreshed"
    | "token_rejected"
    | "token_revoked";
  readonly status: number;
  readonly clientId?: string;
  readonly error?: string;
  readonly detail?: string;
  readonly count?: number;
}

export interface McpPrincipal {
  readonly authentication: "anonymous" | "static_bearer" | "oauth";
  readonly subjectId: string;
  readonly sessionId: string;
  readonly clientId?: string;
  readonly clientName?: string;
  readonly scopes: readonly string[];
  readonly resource?: string;
}

export interface McpAuthorization {
  readonly oauthEnabled: boolean;
  readonly protectsRequests: boolean;
  readonly clientRegistrationMethods?: readonly string[];
  handle(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean>;
  authorize(request: IncomingMessage, resourcePath: string): Promise<McpPrincipal | undefined>;
  setPublicOrigin?(origin: string): void;
  challenge(request: IncomingMessage, resourcePath: string): string;
}

export interface LocalOAuthOptions {
  readonly protocols?: OAuthProtocolRegistry;
  readonly registeredClients?: RegisteredClientStore;
  readonly tokenStore?: OAuthTokenStore;
  readonly onEvent?: (event: OAuthAuditEvent) => void;
  readonly publicOrigin?: string;
  readonly pageScript?: string | undefined;
  readonly limits?: { readonly requestsPerMinute?: number; readonly loginAttemptsPerMinute?: number; readonly maxStateEntries?: number };
  readonly password: string | undefined;
  readonly staticBearerToken: string | undefined;
  readonly accessTokenTtlSeconds?: number;
  readonly refreshTokenTtlSeconds?: number;
}
