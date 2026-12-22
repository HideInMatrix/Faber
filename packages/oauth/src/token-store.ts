import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface StoredTokenRecord {
  readonly clientId: string;
  readonly clientName?: string;
  readonly sessionId: string;
  readonly scope: string;
  readonly resource: string | undefined;
  readonly expiresAt: number;
}

interface PersistedTokenEntry {
  readonly tokenHash: string;
  readonly clientId: string;
  readonly clientName?: string;
  readonly sessionId: string;
  readonly scope: string;
  readonly resource?: string;
  readonly expiresAt: number;
}

interface PersistedTokenPayload {
  readonly version: 1;
  readonly salt: string;
  readonly passwordDigest: string;
  readonly accessTokens: readonly PersistedTokenEntry[];
  readonly refreshTokens: readonly PersistedTokenEntry[];
}

const TOKEN_HASH_PATTERN = /^[a-f0-9]{64}$/;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const SALT_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function derivePasswordDigest(password: string, salt: string): string {
  return scryptSync(password, `faber-oauth-tokens-v1:${salt}`, 32).toString("hex");
}

function sameHex(left: string, right: string): boolean {
  if (!DIGEST_PATTERN.test(left) || !DIGEST_PATTERN.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function parseEntry(input: unknown, now: number): [string, StoredTokenRecord] | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid token entry");
  const item = input as Record<string, unknown>;
  if (typeof item.tokenHash !== "string" || !TOKEN_HASH_PATTERN.test(item.tokenHash)) throw new Error("Invalid token hash");
  if (typeof item.clientId !== "string" || !item.clientId || item.clientId.length > 2048) throw new Error("Invalid token clientId");
  if (item.clientName !== undefined && (typeof item.clientName !== "string" || item.clientName.length > 200)) throw new Error("Invalid token clientName");
  if (typeof item.sessionId !== "string" || !item.sessionId || item.sessionId.length > 128) throw new Error("Invalid token sessionId");
  if (typeof item.scope !== "string" || !item.scope || item.scope.length > 256) throw new Error("Invalid token scope");
  if (item.resource !== undefined && (typeof item.resource !== "string" || item.resource.length > 2048)) throw new Error("Invalid token resource");
  if (typeof item.expiresAt !== "number" || !Number.isSafeInteger(item.expiresAt) || item.expiresAt <= 0) throw new Error("Invalid token expiry");
  if (item.expiresAt <= now) return undefined;
  return [item.tokenHash, {
    clientId: item.clientId,
    ...(item.clientName ? { clientName: item.clientName } : {}),
    sessionId: item.sessionId,
    scope: item.scope,
    resource: item.resource,
    expiresAt: item.expiresAt,
  }];
}

function serializeEntries(map: ReadonlyMap<string, StoredTokenRecord>, now: number): PersistedTokenEntry[] {
  const entries: PersistedTokenEntry[] = [];
  for (const [tokenHash, record] of map) {
    if (record.expiresAt <= now) continue;
    entries.push({
      tokenHash,
      clientId: record.clientId,
      ...(record.clientName ? { clientName: record.clientName } : {}),
      sessionId: record.sessionId,
      scope: record.scope,
      ...(record.resource !== undefined ? { resource: record.resource } : {}),
      expiresAt: record.expiresAt,
    });
  }
  return entries;
}

/**
 * Stores OAuth access and refresh tokens by SHA-256 hash only (never plaintext),
 * bound to a salted scrypt digest of the configured OAuth password.
 */
export class OAuthTokenStore {
  readonly #accessTokens = new Map<string, StoredTokenRecord>();
  readonly #refreshTokens = new Map<string, StoredTokenRecord>();
  #salt: string | undefined;
  #passwordDigest: string | undefined;
  #loadedFromDisk = false;

  constructor(readonly file?: string, readonly limit = 2048) {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid token store");
      const data = parsed as Record<string, unknown>;
      if (data.version !== 1) throw new Error("Unsupported token store version");
      if (typeof data.salt !== "string" || !SALT_PATTERN.test(data.salt)) throw new Error("Invalid token store salt");
      if (typeof data.passwordDigest !== "string" || !DIGEST_PATTERN.test(data.passwordDigest)) throw new Error("Invalid token store digest");
      if (!Array.isArray(data.accessTokens) || !Array.isArray(data.refreshTokens)) throw new Error("Invalid token arrays");
      if (data.accessTokens.length > limit || data.refreshTokens.length > limit) throw new Error("Token store exceeds limit");
      const now = Date.now();
      const loadedAccess = new Map<string, StoredTokenRecord>();
      const loadedRefresh = new Map<string, StoredTokenRecord>();
      for (const raw of data.accessTokens) {
        const entry = parseEntry(raw, now);
        if (entry) loadedAccess.set(entry[0], entry[1]);
      }
      for (const raw of data.refreshTokens) {
        const entry = parseEntry(raw, now);
        if (entry) loadedRefresh.set(entry[0], entry[1]);
      }
      this.#salt = data.salt;
      this.#passwordDigest = data.passwordDigest;
      for (const [k, v] of loadedAccess) this.#accessTokens.set(k, v);
      for (const [k, v] of loadedRefresh) this.#refreshTokens.set(k, v);
      this.#loadedFromDisk = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        // Corrupt or tampered token state fails closed: ignore persisted tokens.
        this.#accessTokens.clear();
        this.#refreshTokens.clear();
        this.#salt = undefined;
        this.#passwordDigest = undefined;
      }
    }
  }

  bindPassword(password: string | undefined): void {
    if (!password) {
      if (this.#accessTokens.size || this.#refreshTokens.size || this.#loadedFromDisk) this.clear();
      this.#salt = undefined;
      this.#passwordDigest = undefined;
      return;
    }
    if (this.#salt && this.#passwordDigest) {
      const candidate = derivePasswordDigest(password, this.#salt);
      if (sameHex(candidate, this.#passwordDigest)) return;
      // OAuth password changed: immediately invalidate all persisted tokens.
      this.#accessTokens.clear();
      this.#refreshTokens.clear();
      this.#salt = randomBytes(24).toString("base64url");
      this.#passwordDigest = derivePasswordDigest(password, this.#salt);
      this.#persist();
      return;
    }
    this.#salt = randomBytes(24).toString("base64url");
    this.#passwordDigest = derivePasswordDigest(password, this.#salt);
  }

  get accessCount(): number { return this.#accessTokens.size; }
  get refreshCount(): number { return this.#refreshTokens.size; }

  prune(now = Date.now()): void {
    for (const map of [this.#accessTokens, this.#refreshTokens]) {
      for (const [key, value] of map) if (value.expiresAt <= now) map.delete(key);
    }
  }

  hasCapacity(limit: number, rotating = false): boolean {
    this.prune();
    return this.#accessTokens.size < limit && this.#refreshTokens.size < limit + Number(rotating);
  }

  getAccess(rawToken: string, now = Date.now()): StoredTokenRecord | undefined {
    const key = hashToken(rawToken);
    const record = this.#accessTokens.get(key);
    if (!record) return undefined;
    if (record.expiresAt <= now) {
      this.#accessTokens.delete(key);
      return undefined;
    }
    return record;
  }

  getRefresh(rawToken: string, now = Date.now()): StoredTokenRecord | undefined {
    const key = hashToken(rawToken);
    const record = this.#refreshTokens.get(key);
    if (!record) return undefined;
    if (record.expiresAt <= now) {
      this.#refreshTokens.delete(key);
      return undefined;
    }
    return record;
  }

  issue(input: {
    readonly accessToken: string;
    readonly accessRecord: StoredTokenRecord;
    readonly refreshToken?: string;
    readonly refreshRecord?: StoredTokenRecord;
  }): void {
    this.#accessTokens.set(hashToken(input.accessToken), input.accessRecord);
    if (input.refreshToken && input.refreshRecord) {
      this.#refreshTokens.set(hashToken(input.refreshToken), input.refreshRecord);
    }
    this.#persist();
  }

  rotateRefresh(oldRefreshToken: string, input: {
    readonly accessToken: string;
    readonly accessRecord: StoredTokenRecord;
    readonly refreshToken: string;
    readonly refreshRecord: StoredTokenRecord;
  }): void {
    this.#refreshTokens.delete(hashToken(oldRefreshToken));
    this.#accessTokens.set(hashToken(input.accessToken), input.accessRecord);
    this.#refreshTokens.set(hashToken(input.refreshToken), input.refreshRecord);
    this.#persist();
  }

  revoke(rawToken: string): boolean {
    const key = hashToken(rawToken);
    const removedAccess = this.#accessTokens.delete(key);
    const removedRefresh = this.#refreshTokens.delete(key);
    if (removedAccess || removedRefresh) {
      this.#persist();
      return true;
    }
    return false;
  }

  revokeClient(clientId: string): number {
    let removed = 0;
    for (const map of [this.#accessTokens, this.#refreshTokens]) {
      for (const [key, value] of map) {
        if (value.clientId === clientId) {
          map.delete(key);
          removed++;
        }
      }
    }
    if (removed > 0) this.#persist();
    return removed;
  }

  activeClientIds(now = Date.now()): Set<string> {
    this.prune(now);
    const ids = new Set<string>();
    for (const record of this.#accessTokens.values()) ids.add(record.clientId);
    for (const record of this.#refreshTokens.values()) ids.add(record.clientId);
    return ids;
  }

  countActiveByClient(now = Date.now()): Map<string, number> {
    this.prune(now);
    const sessions = new Map<string, Set<string>>();
    for (const map of [this.#accessTokens, this.#refreshTokens]) {
      for (const record of map.values()) {
        let set = sessions.get(record.clientId);
        if (!set) {
          set = new Set<string>();
          sessions.set(record.clientId, set);
        }
        set.add(record.sessionId);
      }
    }
    const counts = new Map<string, number>();
    for (const [clientId, set] of sessions) counts.set(clientId, set.size);
    return counts;
  }

  clear(): void {
    this.#accessTokens.clear();
    this.#refreshTokens.clear();
    this.#loadedFromDisk = false;
    if (this.file) rmSync(this.file, { force: true });
  }

  #persist(): void {
    if (!this.file || !this.#salt || !this.#passwordDigest) return;
    const now = Date.now();
    this.prune(now);
    const accessTokens = serializeEntries(this.#accessTokens, now);
    const refreshTokens = serializeEntries(this.#refreshTokens, now);
    if (!accessTokens.length && !refreshTokens.length) {
      rmSync(this.file, { force: true });
      this.#loadedFromDisk = false;
      return;
    }
    const payload: PersistedTokenPayload = {
      version: 1,
      salt: this.#salt,
      passwordDigest: this.#passwordDigest,
      accessTokens,
      refreshTokens,
    };
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${randomBytes(16).toString("base64url")}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(payload), { mode: 0o600, flag: "wx" });
      renameSync(temp, this.file);
      this.#loadedFromDisk = true;
    } finally {
      rmSync(temp, { force: true });
    }
  }
}
