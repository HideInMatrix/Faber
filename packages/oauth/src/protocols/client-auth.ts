import { ProtocolError, type ClientAuthRequest } from "./types.js";

export function parseClientAuth(params: URLSearchParams, header?: string): ClientAuthRequest {
  if (["client_id", "client_secret", "client_assertion", "client_assertion_type"].some(k => params.getAll(k).length > 1) || params.has("client_assertion") || params.has("client_assertion_type")) throw new ProtocolError("invalid_client", "Invalid client authentication");
  if (header !== undefined) {
    const match = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(header);
    if (!match || params.has("client_secret")) throw new ProtocolError("invalid_client", "Invalid Basic authentication", 401);
    const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
    const colon = decoded.indexOf(":");
    if (colon < 0) throw new ProtocolError("invalid_client", "Invalid Basic authentication", 401);
    const decode = (v: string) => decodeURIComponent(v.replace(/\+/g, " "));
    let clientId: string, secret: string;
    try { clientId = decode(decoded.slice(0, colon)); secret = decode(decoded.slice(colon + 1)); }
    catch { throw new ProtocolError("invalid_client", "Invalid Basic authentication", 401); }
    if (params.has("client_id") && params.get("client_id") !== clientId) throw new ProtocolError("invalid_client", "Conflicting client ID", 401);
    return { clientId, secret, method: "client_secret_basic" };
  }
  return { clientId: params.get("client_id") ?? "", ...(params.has("client_secret") ? { secret: params.get("client_secret") ?? "", method: "client_secret_post" as const } : { method: "none" as const }) };
}
