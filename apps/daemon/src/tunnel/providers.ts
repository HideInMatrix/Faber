import {
  CloudflareNetworkProvider,
  FrpNetworkProvider,
  NgrokNetworkProvider,
  TailscaleNetworkProvider,
  parseCloudflareProtocol,
  type NetworkProvider,
} from "@micromatrix/network";
import type { DaemonConfig } from "../config.js";
import { tailscaleExecutable } from "./tailscale.js";
import { FrpcComponent } from "./frpc.js";
import { NgrokComponent } from "./ngrok.js";
import { CloudflaredUpdater } from "./cloudflared.js";

export class TunnelProviders {
  readonly cloudflared: CloudflaredUpdater;
  readonly ngrok: NgrokComponent;
  readonly frpc: FrpcComponent;

  constructor(configFile: string) {
    this.cloudflared = new CloudflaredUpdater(configFile);
    this.ngrok = new NgrokComponent(configFile);
    this.frpc = new FrpcComponent(configFile);
  }

  create(network: DaemonConfig["network"]): NetworkProvider {
    const options = network.options;
    const executable = options.executable;
    switch (network.provider) {
      case "cloudflare": return new CloudflareNetworkProvider({
        executable: this.cloudflared.executable(executable),
        publicUrl: network.publicUrl,
        tunnelToken: options.tunnel_token || undefined,
        protocol: parseCloudflareProtocol(options.protocol),
      });
      case "frp": return new FrpNetworkProvider({
        executable: executable || this.frpc.executableOrMissing(),
        configFile: options.config_file ?? "",
        publicUrl: network.publicUrl ?? "",
      });
      case "ngrok": return new NgrokNetworkProvider({
        executable: this.ngrok.executableOrMissing(),
        publicUrl: network.publicUrl,
        authToken: options.auth_token || undefined,
      });
      case "tailscale": return new TailscaleNetworkProvider({
        executable: tailscaleExecutable(executable),
        publicUrl: network.publicUrl ?? "",
      });
    }
  }
}
