import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { ProtocolError, type OAuthClient, type RegisteredOAuthClientSummary, type ClientAuthorizationContext, type ClientCredentials, type ClientAuthRequest, type OAuthProtocolAdapter } from "./types.js";

interface StoredClient extends OAuthClient {
  readonly client_id_issued_at: number;
  readonly grant_types: readonly string[];
  readonly secretHash?: string;
  readonly last_authorized_at?: number;
  readonly last_resource?: string;
}
const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const random = () => randomBytes(32).toString("base64url");
function normalizeResourceKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return undefined;
  }
}
function clientSignature(client: Pick<OAuthClient, "client_name" | "redirect_uris" | "token_endpoint_auth_method">): string {
  return JSON.stringify([client.client_name, [...client.redirect_uris].sort(), client.token_endpoint_auth_method]);
}
function redirectUris(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 10) throw new ProtocolError("invalid_redirect_uri", "One to ten redirect URIs required");
  for (const item of value) {
    if (typeof item !== "string" || item.length > 2048 || /[\s\\#]/.test(item)) throw new ProtocolError("invalid_redirect_uri", "Invalid redirect URI");
    try {
      const url = new URL(item);
      if (url.username || url.password || /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i.test(item) || !(url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) throw new Error();
    } catch { throw new ProtocolError("invalid_redirect_uri", "Redirect URI must use HTTPS or loopback HTTP"); }
  }
  return [...new Set(value as string[])];
}
function metadata(input: unknown): Omit<OAuthClient, "client_id"> & { grant_types: readonly string[] } {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ProtocolError("invalid_client_metadata", "Registration metadata required");
  const data = input as Record<string, unknown>;
  if (data.software_statement !== undefined) throw new ProtocolError("invalid_client_metadata", "Software statements are not supported");
  if (data.scope !== undefined && data.scope !== "mcp") throw new ProtocolError("invalid_client_metadata", "Only mcp scope is supported");
  const method = data.token_endpoint_auth_method ?? "client_secret_basic";
  if (method !== "none" && method !== "client_secret_basic" && method !== "client_secret_post") throw new ProtocolError("invalid_client_metadata", "Unsupported token authentication method");
  if (data.grant_types !== undefined && (!Array.isArray(data.grant_types) || !data.grant_types.includes("authorization_code") || data.grant_types.some(x => x !== "authorization_code" && x !== "refresh_token"))) throw new ProtocolError("invalid_client_metadata", "Unsupported grant types");
  if (data.response_types !== undefined && (!Array.isArray(data.response_types) || data.response_types.length !== 1 || data.response_types[0] !== "code")) throw new ProtocolError("invalid_client_metadata", "Only code response type is supported");
  if (data.client_name !== undefined && (typeof data.client_name !== "string" || !data.client_name.trim() || data.client_name.length > 200 || /[\u0000-\u001f\u007f]/.test(data.client_name))) throw new ProtocolError("invalid_client_metadata", "Invalid client name");
  return { client_name: typeof data.client_name === "string" ? data.client_name : "Registered OAuth client", redirect_uris: redirectUris(data.redirect_uris), token_endpoint_auth_method: method, grant_types: data.grant_types === undefined ? ["authorization_code"] : [...new Set(data.grant_types as string[])] };
}
export class RegisteredClientStore {
  #clients = new Map<string, StoredClient>();
  #loadFailed = false;
  get available() { return !this.#loadFailed; }
  #assertAvailable() { if (!this.available) throw new ProtocolError("temporarily_unavailable", "Local OAuth client store could not be loaded", 503); }
  constructor(readonly file?: string, readonly limit = 256) {
    if (!file) return;
    try {
      const records: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!Array.isArray(records) || records.length > limit) throw new Error("Invalid OAuth client store");
      let migrate = false;
      for (const record of records) {
        if (!record || typeof record !== "object" || typeof record.client_id !== "string" || !/^faber_[A-Za-z0-9_-]{43}$/.test(record.client_id) || !Number.isSafeInteger(record.client_id_issued_at)) throw new Error("Invalid OAuth client record");
        // Retire legacy manually registered clients; preserve automatic registrations.
        if (record.manual === true) { migrate = true; continue; }
        if (record.manual !== undefined || record.manualSecret !== undefined) migrate = true;
        if (record.manualSecret !== undefined || (record.manual !== undefined && record.manual !== false)) throw new Error("Invalid legacy OAuth client record");
        const info = metadata(record);
        if (info.token_endpoint_auth_method !== "none" && (typeof record.secretHash !== "string" || !/^[a-f0-9]{64}$/.test(record.secretHash))) throw new Error("Invalid OAuth client secret hash");
        if (record.last_authorized_at !== undefined && (!Number.isSafeInteger(record.last_authorized_at) || record.last_authorized_at <= 0)) throw new Error("Invalid OAuth client authorization timestamp");
        if (record.last_resource !== undefined && (typeof record.last_resource !== "string" || record.last_resource.length > 2048 || !normalizeResourceKey(record.last_resource))) throw new Error("Invalid OAuth client resource");
        if (this.#clients.has(record.client_id)) throw new Error("Duplicate OAuth client");
        this.#clients.set(record.client_id, {
          ...info,
          client_id: record.client_id,
          client_id_issued_at: record.client_id_issued_at,
          ...(record.secretHash ? { secretHash: record.secretHash } : {}),
          ...(record.last_authorized_at !== undefined ? { last_authorized_at: record.last_authorized_at } : {}),
          ...(record.last_resource !== undefined ? { last_resource: normalizeResourceKey(record.last_resource)! } : {}),
        });
      }
      if (migrate) this.#commit(this.#clients);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") { this.#clients.clear(); this.#loadFailed = true; }
    }
  }
  #commit(next: Map<string, StoredClient>) {
    this.#assertAvailable();
    if (this.file) {
      mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
      const temp = this.file + "." + random() + ".tmp";
      try { writeFileSync(temp, JSON.stringify([...next.values()]), { mode: 0o600, flag: "wx" }); renameSync(temp, this.file); }
      finally { rmSync(temp, { force: true }); }
    }
    this.#clients = next;
  }
  list(): RegisteredOAuthClientSummary[] {
    return [...this.#clients.values()].map(c => ({
      client_id: c.client_id,
      client_name: c.client_name,
      redirect_uris: c.redirect_uris,
      token_endpoint_auth_method: c.token_endpoint_auth_method,
      client_id_issued_at: c.client_id_issued_at,
      ...(c.last_authorized_at !== undefined ? { last_authorized_at: c.last_authorized_at } : {}),
      ...(c.last_resource !== undefined ? { last_resource: c.last_resource } : {}),
    }));
  }
  get(id: string) { return this.#clients.get(id); }
  remove(id: string): void {
    this.#assertAvailable();
    if (!this.#clients.has(id)) throw new ProtocolError("invalid_client", "Unknown registered client");
    const next = new Map(this.#clients);
    next.delete(id);
    this.#commit(next);
  }
  findDuplicateCandidates(clientId: string, resource: string | undefined): OAuthClient[] {
    const current = this.#clients.get(clientId);
    if (!current) return [];
    const targetResource = normalizeResourceKey(resource);
    const sig = clientSignature(current);
    const matches: OAuthClient[] = [];
    for (const candidate of this.#clients.values()) {
      if (candidate.client_id === clientId) continue;
      if (clientSignature(candidate) !== sig) continue;
      // Match authorized credentials (or legacy entries without last_authorized_at/last_resource)
      // bound to the same public resource, never touching credentials bound to another domain.
      if (targetResource && candidate.last_resource && candidate.last_resource !== targetResource) continue;
      matches.push({
        client_id: candidate.client_id,
        client_name: candidate.client_name,
        redirect_uris: candidate.redirect_uris,
        token_endpoint_auth_method: candidate.token_endpoint_auth_method,
      });
    }
    return matches;
  }
  markAuthorized(clientId: string, resource: string | undefined, context?: ClientAuthorizationContext): string[] {
    this.#assertAvailable();
    const current = this.#clients.get(clientId);
    if (!current) return [];
    const normalizedResource = normalizeResourceKey(resource);
    const sig = clientSignature(current);
    const activeIds = context?.activeClientIds;
    const replaceDuplicates = Boolean(context?.replaceDuplicates);
    const next = new Map(this.#clients);
    const updated: StoredClient = {
      ...current,
      last_authorized_at: Math.floor(Date.now() / 1000),
      ...(normalizedResource ? { last_resource: normalizedResource } : current.last_resource ? { last_resource: current.last_resource } : {}),
    };
    next.set(clientId, updated);
    const removed: string[] = [];
    for (const candidate of this.#clients.values()) {
      if (candidate.client_id === clientId) continue;
      if (clientSignature(candidate) !== sig) continue;
      const sameDomainOrLegacy = !normalizedResource || !candidate.last_resource || candidate.last_resource === normalizedResource;
      if (!sameDomainOrLegacy) continue;
      const hasActiveToken = activeIds ? activeIds.has(candidate.client_id) : false;
      const isOrphanRegistration = candidate.last_authorized_at === undefined && !hasActiveToken;
      const isInactiveSameDomain = candidate.last_authorized_at !== undefined && !hasActiveToken;
      if (replaceDuplicates || isOrphanRegistration || isInactiveSameDomain) {
        next.delete(candidate.client_id);
        removed.push(candidate.client_id);
      }
    }
    this.#commit(next);
    return removed;
  }
  pruneInactiveDuplicates(activeClientIds: ReadonlySet<string>): string[] {
    this.#assertAvailable();
    const bySignature = new Map<string, StoredClient[]>();
    for (const client of this.#clients.values()) {
      const sig = clientSignature(client);
      const list = bySignature.get(sig);
      if (list) list.push(client);
      else bySignature.set(sig, [client]);
    }
    const next = new Map(this.#clients);
    const removed: string[] = [];
    for (const sameSig of bySignature.values()) {
      if (sameSig.length <= 1) continue;
      const hasAuthorizedOrActive = sameSig.some((c) => activeClientIds.has(c.client_id) || c.last_authorized_at !== undefined);
      const groups = new Map<string, StoredClient[]>();
      for (const client of sameSig) {
        if (!activeClientIds.has(client.client_id) && client.last_authorized_at === undefined && hasAuthorizedOrActive) {
          next.delete(client.client_id);
          removed.push(client.client_id);
          continue;
        }
        const key = client.last_resource ?? "";
        const list = groups.get(key);
        if (list) list.push(client);
        else groups.set(key, [client]);
      }
      for (const list of groups.values()) {
        if (list.length <= 1) continue;
        const sorted = [...list].sort((a, b) => {
          const aActive = activeClientIds.has(a.client_id) ? 1 : 0;
          const bActive = activeClientIds.has(b.client_id) ? 1 : 0;
          if (aActive !== bActive) return bActive - aActive;
          const aTime = a.last_authorized_at ?? a.client_id_issued_at;
          const bTime = b.last_authorized_at ?? b.client_id_issued_at;
          return bTime - aTime;
        });
        // Keep every client with an active token; if none are active, keep the newest one.
        let keptAny = false;
        for (const client of sorted) {
          if (activeClientIds.has(client.client_id) || !keptAny) {
            keptAny = true;
            continue;
          }
          next.delete(client.client_id);
          removed.push(client.client_id);
        }
      }
    }
    if (removed.length) this.#commit(next);
    return removed;
  }
  #credentials(record: StoredClient, secret?: string): ClientCredentials {
    return { client_id: record.client_id, client_name: record.client_name, redirect_uris: record.redirect_uris, token_endpoint_auth_method: record.token_endpoint_auth_method, client_id_issued_at: record.client_id_issued_at, grant_types: record.grant_types, response_types: ["code"], scope: "mcp", ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}) };
  }
  register(input: unknown): ClientCredentials {
    this.#assertAvailable();
    const info = metadata(input);
    if (this.#clients.size >= this.limit) throw new ProtocolError("temporarily_unavailable", "OAuth registration capacity reached", 503);
    const secret = info.token_endpoint_auth_method === "none" ? undefined : random();
    const record: StoredClient = { ...info, client_id: "faber_" + random(), client_id_issued_at: Math.floor(Date.now() / 1000), ...(secret ? { secretHash: hash(secret) } : {}) };
    this.#commit(new Map(this.#clients).set(record.client_id, record));
    return this.#credentials(record, secret);
  }
}
export class DcrAdapter implements OAuthProtocolAdapter {
  readonly id = "dcr";
  readonly authMethods = ["none", "client_secret_basic", "client_secret_post"] as const;
  constructor(readonly store: RegisteredClientStore) {}
  supports(id: string) { return /^faber_[A-Za-z0-9_-]{43}$/.test(id); }
  async resolveClient(id: string): Promise<OAuthClient> {
    const client = this.store.get(id);
    if (!client) throw new ProtocolError("invalid_client", "Unknown registered client");
    return { client_id: client.client_id, client_name: client.client_name, redirect_uris: client.redirect_uris, token_endpoint_auth_method: client.token_endpoint_auth_method };
  }
  supportsGrant(id: string, grantType: string) { return this.store.get(id)?.grant_types.includes(grantType) ?? false; }
  authenticateClient(request: ClientAuthRequest): boolean {
    const client = this.store.get(request.clientId);
    if (!client || client.token_endpoint_auth_method !== request.method) return false;
    if (request.method === "none") return true;
    return !!client.secretHash && typeof request.secret === "string" && timingSafeEqual(Buffer.from(hash(request.secret)), Buffer.from(client.secretHash));
  }
  discovery(origin: string) { return this.store.available ? { registration_endpoint: origin + "/register" } : {}; }
  registerClient(input: unknown) { return this.store.register(input); }
  findDuplicates(clientId: string, resource: string | undefined) { return this.store.findDuplicateCandidates(clientId, resource); }
  onAuthorized(clientId: string, resource: string | undefined, context?: ClientAuthorizationContext) { return this.store.markAuthorized(clientId, resource, context); }
}
