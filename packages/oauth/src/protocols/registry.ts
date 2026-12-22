import { ProtocolError, type OAuthProtocolAdapter, type ClientAuthRequest, type ClientAuthorizationContext, type OAuthClient } from "./types.js";

export class OAuthProtocolRegistry {
  readonly #adapters = new Map<string, OAuthProtocolAdapter>();
  register(adapter: OAuthProtocolAdapter) {
    if (this.#adapters.has(adapter.id)) throw new Error("Duplicate OAuth protocol");
    if (adapter.registerClient && this.canRegister) throw new Error("Multiple adapters cannot own the same registration endpoint");
    this.#adapters.set(adapter.id, adapter);
  }
  #select(id: string) {
    const matches = [...this.#adapters.values()].filter(adapter => adapter.supports(id));
    if (matches.length !== 1) throw new ProtocolError("invalid_client_metadata", "Unknown or ambiguous OAuth client ID");
    return matches[0]!;
  }
  resolveClient(id: string) { return this.#select(id).resolveClient(id); }
  authenticateClient(request: ClientAuthRequest) { return this.#select(request.clientId).authenticateClient(request); }
  supportsGrant(clientId: string, grantType: string) { return this.#select(clientId).supportsGrant?.(clientId, grantType) ?? true; }
  findDuplicates(clientId: string, resource: string | undefined): readonly OAuthClient[] {
    try { return this.#select(clientId).findDuplicates?.(clientId, resource) ?? []; }
    catch { return []; }
  }
  onAuthorized(clientId: string, resource: string | undefined, context?: ClientAuthorizationContext): readonly string[] {
    try { return this.#select(clientId).onAuthorized?.(clientId, resource, context) ?? []; }
    catch { return []; }
  }
  get ids(): readonly string[] { return [...this.#adapters.keys()]; }
  discovery(origin: string): Record<string, unknown> {
    const result: Record<string, unknown> = Object.create(null);
    for (const adapter of this.#adapters.values()) {
      for (const [key, value] of Object.entries(adapter.discovery?.(origin) ?? {})) {
        if (Object.hasOwn(result, key)) throw new Error("Conflicting OAuth protocol discovery capability: " + key);
        result[key] = value;
      }
    }
    return { ...result, token_endpoint_auth_methods_supported: [...new Set([...this.#adapters.values()].flatMap(a => a.authMethods))] };
  }
  get canRegister() { return [...this.#adapters.values()].filter(a => a.registerClient).length === 1; }
  registerClient(input: unknown) {
    const adapters = [...this.#adapters.values()].filter(a => a.registerClient);
    if (adapters.length !== 1) throw new ProtocolError("temporarily_unavailable", "Registration unavailable", 503);
    return adapters[0]!.registerClient!(input);
  }
}
