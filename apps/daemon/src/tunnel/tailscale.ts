import { execFile } from "node:child_process";
import { constants, accessSync, statSync } from "node:fs";
import { join, isAbsolute, delimiter } from "node:path";
import { promisify } from "node:util";
import type { TailscaleStatus } from "@micromatrix/control-plane";
const execute = promisify(execFile);

export function tailscaleExecutable(custom = "", platform = process.platform, env = process.env): string {
  if (custom) return custom;
  const windows = platform === "win32", name = windows ? "tailscale.exe" : "tailscale";
  const known = platform === "darwin" ? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale"]
    : windows ? [join(env.ProgramFiles || "C:\\Program Files", "Tailscale", name)]
    : ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "/bin/tailscale"];
  for (const folder of (env.PATH ?? "").split(delimiter)) if (isAbsolute(folder)) known.push(join(folder, name));
  for (const file of known) {
    try { if (statSync(file).isFile()) { accessSync(file, windows ? constants.F_OK : constants.X_OK); return file; } } catch { /* Continue. */ }
  }
  return "";
}

export async function tailscaleStatus(custom = ""): Promise<TailscaleStatus> {
  const executable = tailscaleExecutable(custom);
  const result: TailscaleStatus = { version: "", installed: false, ready: false, dnsName: "", error: "" };
  if (!executable) return result;
  const options = { env: { ...process.env, TAILSCALE_BE_CLI: "1" }, timeout: 3000, windowsHide: true, maxBuffer: 262144 };
  try {
    const { stdout } = await execute(executable, ["version"], options);
    const version = /^\d+\.\d+\.\d+/.exec(stdout.trim())?.[0];
    if (!version) return { ...result, error: "无法识别 Tailscale 版本" };
    result.version = version; result.installed = true;
  } catch { return { ...result, error: "Tailscale CLI 不可用" }; }
  try {
    const { stdout } = await execute(executable, ["status", "--json"], options);
    const status = JSON.parse(stdout);
    result.ready = status.BackendState === "Running";
    const name = typeof status.Self?.DNSName === "string" ? status.Self.DNSName.replace(/\.$/, "") : "";
    result.dnsName = /^[a-z0-9.-]+\.ts\.net$/i.test(name) ? name : "";
  } catch { /* Installed, but daemon is unavailable or not logged in. */ }
  return result;
}
