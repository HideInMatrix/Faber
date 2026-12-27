import type { StreamFn } from "@earendil-works/pi-agent-core";
import type { Api, Model } from "@earendil-works/pi-ai";

export interface PiModelBinding {
  model: Model<Api>;
  stream: StreamFn;
}

export interface ChatProvider {
  readonly id: string;
  models(signal: AbortSignal): Promise<string[]>;
  resolve(name: string, withTools: boolean, signal: AbortSignal): Promise<PiModelBinding>;
}
