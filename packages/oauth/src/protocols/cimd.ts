import { CimdClientResolver, CimdDiscoveryError } from "../cimd.js";
import { ProtocolError, type OAuthProtocolAdapter, type OAuthClient, type ClientAuthRequest } from "./types.js";

export class CimdAdapter implements OAuthProtocolAdapter {
  readonly id = "cimd";
  readonly authMethods = ["none"] as const;
  constructor(readonly resolver: Pick<CimdClientResolver, "resolve"> = new CimdClientResolver()) {}
  supports(id: string) { return /^https:\/\//i.test(id); }
  async resolveClient(id: string): Promise<OAuthClient> {
    try {
      const client = await this.resolver.resolve(id);
      return { ...client, metadataHost: new URL(id).hostname };
    } catch (error) {
      if (error instanceof CimdDiscoveryError) throw new ProtocolError(error.oauthError, error.message, error.status);
      throw new ProtocolError("invalid_client_metadata", "CIMD client_id URL, fetched JSON document or public-client authentication is invalid");
    }
  }
  authenticateClient(request: ClientAuthRequest) { return this.supports(request.clientId) && request.method === "none"; }
  discovery() { return { client_id_metadata_document_supported: true }; }
}
