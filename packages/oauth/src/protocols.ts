export * from "./protocols/types.js";
export * from "./protocols/cimd.js";
export * from "./protocols/dcr.js";
export * from "./protocols/registry.js";
export * from "./protocols/client-auth.js";


import { CimdAdapter } from "./protocols/cimd.js";
import { DcrAdapter, RegisteredClientStore } from "./protocols/dcr.js";
import { OAuthProtocolRegistry } from "./protocols/registry.js";

/** Default composition; the OAuth server consumes only the registry interface. */
export function createOAuthProtocols(store = new RegisteredClientStore()): OAuthProtocolRegistry {
  const registry = new OAuthProtocolRegistry();
  registry.register(new CimdAdapter());
  registry.register(new DcrAdapter(store));
  return registry;
}
