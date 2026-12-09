import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { ProtocolError, type OAuthClient, type ClientCredentials, type ClientAuthRequest, type OAuthProtocolAdapter } from "./types.js";

interface StoredClient extends OAuthClient {
  readonly client_id_issued_at: number;
  readonly grant_types: readonly string[];
  readonly secretHash?: string;
  readonly manualSecret?: string;
  readonly manual: boolean;
}
const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const random = () => randomBytes(32).toString("base64url");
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
      for (const record of records) {
        if (!record || typeof record !== "object" || typeof record.client_id !== "string" || !/^faber_[A-Za-z0-9_-]{43}$/.test(record.client_id) || typeof record.manual !== "boolean" || !Number.isSafeInteger(record.client_id_issued_at)) throw new Error("Invalid OAuth client record");
        const info = metadata(record);
        if (info.token_endpoint_auth_method !== "none" && (typeof record.secretHash !== "string" || !/^[a-f0-9]{64}$/.test(record.secretHash))) throw new Error("Invalid OAuth client secret hash");
        if (record.manualSecret !== undefined && (!record.manual || typeof record.manualSecret !== "string" || hash(record.manualSecret) !== record.secretHash)) throw new Error("Invalid manual OAuth credential");
        if (this.#clients.has(record.client_id)) throw new Error("Duplicate OAuth client");
        this.#clients.set(record.client_id, { ...info, client_id: record.client_id, client_id_issued_at: record.client_id_issued_at, manual: record.manual, ...(record.secretHash ? { secretHash: record.secretHash } : {}), ...(record.manualSecret ? { manualSecret: record.manualSecret } : {}) });
      }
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
  get(id: string) { return this.#clients.get(id); }
  #credentials(record: StoredClient, secret?: string): ClientCredentials {
    return { client_id: record.client_id, client_name: record.client_name, redirect_uris: record.redirect_uris, token_endpoint_auth_method: record.token_endpoint_auth_method, client_id_issued_at: record.client_id_issued_at, grant_types: record.grant_types, response_types: ["code"], scope: "mcp", ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}) };
  }
  register(input: unknown, manual = false): ClientCredentials {
    this.#assertAvailable();
    const info = metadata(input);
    // Reserve room for explicit local registrations even if anonymous DCR fills its quota.
    const autoCount = [...this.#clients.values()].filter(client => !client.manual).length;
    if (this.#clients.size >= this.limit || !manual && autoCount >= Math.max(1, this.limit - 16)) throw new ProtocolError("temporarily_unavailable", "OAuth registration capacity reached", 503);
    const secret = info.token_endpoint_auth_method === "none" ? undefined : random();
    const record: StoredClient = { ...info, client_id: "faber_" + random(), client_id_issued_at: Math.floor(Date.now() / 1000), manual, ...(secret ? { secretHash: hash(secret), ...(manual ? { manualSecret: secret } : {}) } : {}) };
    this.#commit(new Map(this.#clients).set(record.client_id, record));
    return this.#credentials(record, secret);
  }
  list(): (ClientCredentials & { manual: boolean })[] { this.#assertAvailable(); return [...this.#clients.values()].map(c => ({ ...this.#credentials(c, c.manualSecret), manual: c.manual })); }
  rotate(id: string): ClientCredentials {
    const record = this.get(id);
    if (!record?.manual || record.token_endpoint_auth_method === "none") throw new Error("Unknown manual OAuth client");
    const secret = random();
    const next = { ...record, secretHash: hash(secret), manualSecret: secret };
    this.#commit(new Map(this.#clients).set(id, next));
    return this.#credentials(next, secret);
  }
  remove(id: string) {
    const record = this.get(id);
    if (!record) throw new Error("Unknown OAuth client");
    const next = new Map(this.#clients); next.delete(id); this.#commit(next);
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
}
