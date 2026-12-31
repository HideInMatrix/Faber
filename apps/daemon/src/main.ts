import { createLocalChat } from "./chat/host.js";
import { parseComputerUseMode } from "./computer-use/builtin.js";
import { BufferedPluginLogger, ControlPlaneHttpService, DesktopEvents } from "@micromatrix/control-plane";
import { webAssets } from "@micromatrix/web-assets";
import { parseComputerUseBrowser } from "./computer-use/browser.js";
import { startHostedComputerUseMcp } from "./computer-use/host.js";
import path from "node:path";
import { runHostedBrowserExtension } from "./computer-use/browser-extension.js";

import { loadConfig } from "./config.js";
import { RuntimeSupervisor } from "./runtime/supervisor.js";
import { APP_VERSION } from "./version.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const events = new DesktopEvents();
  const logger = new BufferedPluginLogger(2000, () => events.notify("logs"));
  const runtime = new RuntimeSupervisor(config, logger, undefined, events);
  const chatDir = path.join(path.dirname(config.configFile), "chat");
  const { chat, chatHost } = createLocalChat(runtime, chatDir);
  const control = new ControlPlaneHttpService({
    chat,
    appName: "Faber",
    version: APP_VERSION,
    host: config.controlHost,
    port: config.controlPort,
    runtime,
    events,
    logs: logger,
    approvals: {
      requests: () => [...chatHost.approval.requests(), ...runtime.approval.requests()].sort((a, b) => a.createdAt - b.createdAt),
      respond: (id, decision) => chatHost.approval.respond(id, decision) || runtime.approval.respond(id, decision),
    },
    webAssets,
  });

  let stopping = false;
  async function stop(): Promise<void> {
    if (stopping) return;
    stopping = true;
    chat.shutdown();
    await runtime.dispose().catch((error) => logger.log("warn", "Runtime stop failed", { error: String(error) }));
    await control.stop().catch((error) => logger.log("warn", "Control plane stop failed", { error: String(error) }));
  }

  process.once("SIGINT", () => void stop().finally(() => process.exit(0)));
  process.once("SIGTERM", () => void stop().finally(() => process.exit(0)));

  try {
    await control.start();
    logger.log("info", "Desktop control plane listening", { url: control.localBaseUrl });
    // Loading configuration must never execute it. Only start_runtime starts MCP
    // and its tunnel, including when an older config requested auto-start.
  } catch (error) {
    await stop();
    throw error;
  }
}

async function entry(): Promise<void> {
  if(process.argv.includes("--browser-extension-host")||process.argv.some(arg=>arg.startsWith("chrome-extension://")))return runHostedBrowserExtension();
  if (!process.argv.includes("--computer-use-mcp")) return main();
  const index = process.argv.indexOf("--workspace");
  if (index >= 0 && (!process.argv[index+1] || process.argv[index+1]!.startsWith("--"))) throw new Error("--workspace requires a directory");
  const modeIndex = process.argv.indexOf("--mode");
  const allow = process.argv.includes("--allow-actions");
  if (modeIndex >= 0 && allow) throw new Error("Choose either --mode or --allow-actions");
  const mode = parseComputerUseMode(modeIndex >= 0 ? process.argv[modeIndex + 1] : allow ? "full" : "read-only");
  const browserIndex=process.argv.indexOf("--browser-configuration");
  const browser=browserIndex<0?undefined:parseComputerUseBrowser(JSON.parse(process.argv[browserIndex+1]??"null"));
  await startHostedComputerUseMcp({ workspace: path.resolve(index >= 0 ? process.argv[index+1]! : process.cwd()),
    mode, version: APP_VERSION, ...(browser?{browser}:{}) });
}
void entry().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
