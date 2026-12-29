import type { DisplayCapture } from "./computer-use-video.js";
import type { ComputerUseMode } from "@micromatrix/control-plane";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isSea } from "node:sea";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { computerUseBrowserDataDirectory } from "./computer-use-browser.js";
import {
  BrowserAdapter, ComputerUseError, ComputerUseRuntime, DesktopProxy, JsonDocumentAdapter,
  RemoteDesktopAdapter, VisualDesktopAdapter, createComputerUseServer,
  desktopPlatform, type BrowserConfiguration,
} from "@hideinmatrix/computer-use";

/** Host-owned installation paths; never supplied by the model or saved config.
 * The Computer Use package owns adapters/protocols; Workbench owns desktop packaging. */
export function computerUseHelperPath(): string {
  const platform = desktopPlatform();
  const triple = platform.os === "darwin"
    ? ({ arm64: "aarch64-apple-darwin", x64: "x86_64-apple-darwin" } as Record<string, string>)[process.arch]
    : platform.os === "linux" ? ({ x64: "x86_64-unknown-linux-gnu", arm64: "aarch64-unknown-linux-gnu" } as Record<string,string>)[process.arch]
    : ({ x64: "x86_64-pc-windows-msvc" } as Record<string, string>)[process.arch];
  if (!triple) throw new Error(`Unsupported Computer Use CPU: ${process.arch}`);
  if (isSea()) {
    const directory = dirname(process.execPath);
    if (platform.os === "darwin") return join(directory, basename(directory) === "MacOS"
      ? "../Helpers/Faber Computer Use.app" : "Faber Computer Use.app");
    const ext = platform.os === "win32" ? ".exe" : "";
    const suffix = basename(process.execPath, ext || undefined).slice("micromatrix-service".length);
    return join(directory, `micromatrix-computer${suffix.startsWith("-") ? suffix : ""}${ext}`);
  }
  const source = fileURLToPath(import.meta.url);
  const binaries = source.endsWith(".cjs")
    ? resolve(dirname(source), "../apps/desktop/binaries")
    : resolve(dirname(source), "../../desktop/binaries");
  return join(binaries, platform.os === "darwin" ? "Faber Computer Use.app" : `micromatrix-computer-${triple}${platform.os === "win32" ? ".exe" : ""}`);
}

/** Compose the package's public APIs with the host's explicit helper path. */
export async function startHostedComputerUseMcp(options: {
  workspace: string; mode: ComputerUseMode; version: string;
  browser?: BrowserConfiguration;
}): Promise<void> {
  const desktop = new DesktopProxy(desktopPlatform(), computerUseHelperPath());
  const runtime = new ComputerUseRuntime([
    desktop, new RemoteDesktopAdapter(desktop), new VisualDesktopAdapter(desktop),
    new JsonDocumentAdapter(options.workspace),
    ...(options.browser ? [new BrowserAdapter(options.browser, options.browser.mode === "managed"
      ? { dataDirectory: computerUseBrowserDataDirectory(options.workspace) } : options.browser.mode === "extension" ? { extensionDirectory: computerUseBrowserDataDirectory(options.workspace) } : {})] : []),
  ], options.mode === "full", options.mode === "browser-only" ? { capabilities: { browser: "write" } } : {});
  const server = createComputerUseServer(runtime, desktop, options.version);
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    try { await runtime.close(); } finally { await server.close(); }
  };
  const exit = () => { void stop().finally(() => process.exit(0)); };
  process.once("SIGTERM", exit);
  process.once("SIGINT", exit);
  process.stdin.once("end", exit);
  try { await server.connect(new StdioServerTransport()); }
  catch (error) { await stop(); throw error; }
}

// Keep the native capture session separate from the agent's observation IDs,
// input lease and serialized tool queue. Only display reads leave this closure.
export function createDisplayCapture(): DisplayCapture {
  const desktop = new DesktopProxy(desktopPlatform(), computerUseHelperPath());
  const display = new RemoteDesktopAdapter(desktop);
  return {
    async primary(signal) {
      const targets = await display.targets(undefined, signal);
      const primary = targets.find(item => item.primary) ?? targets[0];
      if (!primary) throw new ComputerUseError("TARGETS_EMPTY", "No display available");
      return primary.target;
    },
    async read(scope, signal) {
      const state = await display.observe(scope, undefined, signal);
      const image = display.image(state.revision);
      if (!image) throw new ComputerUseError("CAPTURE_UNAVAILABLE", "Missing display frame");
      return image.data;
    },
    async close() {
      try { await desktop.close(); } finally { await display.close(); }
    },
  };
}
