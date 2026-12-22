export type ClientAuthMethod = "none" | "client_secret_basic" | "client_secret_post";
export interface OAuthClient {
  readonly client_id: string;
  readonly client_name: string;
  readonly redirect_uris: readonly string[];
  readonly token_endpoint_auth_method: ClientAuthMethod;
  readonly metadataHost?: string;
}
export interface RegisteredOAuthClientSummary extends OAuthClient {
  readonly client_id_issued_at: number;
  readonly last_authorized_at?: number;
  readonly last_resource?: string;
}
export interface ClientAuthorizationContext {
  readonly replaceDuplicates?: boolean;
  readonly activeClientIds?: ReadonlySet<string>;
}
export interface ClientCredentials extends OAuthClient {
  readonly client_secret?: string;
  readonly client_id_issued_at: number;
  readonly client_secret_expires_at?: number;
  readonly grant_types: readonly string[];
  readonly response_types: readonly string[];
  readonly scope: string;
}
export class ProtocolError extends Error {
  constructor(readonly oauthError: string, message: string, readonly status = 400) { super(message); }
}
export interface ClientAuthRequest {
  readonly clientId: string;
  readonly method: ClientAuthMethod;
  readonly secret?: string;
}
export interface OAuthProtocolAdapter {
  readonly id: string;
  readonly authMethods: readonly ClientAuthMethod[];
  supportsGrant?(clientId: string, grantType: string): boolean;
  supports(clientId: string): boolean;
  resolveClient(clientId: string): Promise<OAuthClient>;
  authenticateClient(request: ClientAuthRequest): boolean;
  discovery?(origin: string): Record<string, unknown>;
  registerClient?(input: unknown): ClientCredentials;
  findDuplicates?(clientId: string, resource: string | undefined): readonly OAuthClient[];
  onAuthorized?(clientId: string, resource: string | undefined, context?: ClientAuthorizationContext): readonly string[];
}
