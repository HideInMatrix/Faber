import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, copyFile, lstat, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { NgrokStatus } from "@micromatrix/control-plane";

const execute = promisify(execFile);
const VERSION = /^3\.\d+\.\d+$/;
const BASE = "https://bin.ngrok.com";
const BOOTSTRAP_VERSION = "3.39.13";
const ASSETS: Record<string, { path: string; sha256: string }> = {
  "darwin-arm64": { path: "/a/msmi2kd3cjc/ngrok-v3-3.39.13-darwin-arm64.zip", sha256: "514967480546b968e87e9ec47efd513ce5012e11000957f9696a05c73b05b908" },
  "darwin-x64": { path: "/a/9bmfVHa69NJ/ngrok-v3-3.39.13-darwin-amd64.zip", sha256: "b0ec8786315fd41e4da490aa88cf7868f554ef7ea2873b435ce971d02961c1a9" },
  "win32-x64": { path: "/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip", sha256: "438bad3dbefd7e244be9dfae3889dcf99073b515845b66ab5617e4887bc24636" },
  "linux-x64": { path: "/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz", sha256: "233e0647849913e6404150c1e9c5e4f31c1368aefee330958d038d7afecb8f2e" },
};
const MAX = 64 * 1024 * 1024;

function atLeast(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return true;
}

export function ngrokChildEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(NGROK_|NODE_AUTH_TOKEN$|MICROMATRIX_.*(?:TOKEN|PASSWORD|SECRET|KEY)|DYLD_|LD_)/i.test(key)) delete env[key];
  return env;
}

export class NgrokComponent {
  readonly #root: string;
  readonly #target: string;
  #phase: NgrokStatus["phase"] = "idle";
  #error = "";
  #versionCache = new Map<string, Promise<string>>();

  constructor(configFile: string, private readonly fetcher: typeof fetch = fetch) {
    this.#root = join(dirname(configFile), "components", "ngrok");
    this.#target = `${process.platform}-${process.arch}`;
  }
  get #binaryName() { return process.platform === "win32" ? "ngrok.exe" : "ngrok"; }
  executable(): string {
    const pointer = join(this.#root, "active.json");
    if (!existsSync(pointer)) return "";
    const value = JSON.parse(readFileSync(pointer, "utf8"));
    if (typeof value.version !== "string" || !VERSION.test(value.version) || typeof value.directory !== "string" ||
        !/^3\.\d+\.\d+-[a-f0-9-]{36}$/.test(value.directory) || !value.directory.startsWith(value.version + "-")) throw Error("ngrok 安装记录无效");
    const binary = join(this.#root, value.directory, this.#binaryName);
    if (!existsSync(binary)) throw Error("ngrok 安装文件丢失");
    return binary;
  }
  executableOrMissing(): string {
    try { return this.executable(); } catch { return ""; }
  }
  async #version(file: string): Promise<string> {
    let pending = this.#versionCache.get(file);
    if (!pending) {
      pending = execute(file, ["version"], { env: ngrokChildEnv(), timeout: 10000, windowsHide: true, maxBuffer: 4096 }).then(({ stdout }) => {
        const version = /^ngrok version (3\.\d+\.\d+)\s*$/.exec(stdout.trim())?.[1];
        if (!version) throw Error("无法识别 ngrok 版本");
        return version;
      });
      this.#versionCache.set(file, pending);
      void pending.catch(() => this.#versionCache.delete(file));
    }
    return pending;
  }
  async status(): Promise<NgrokStatus> {
    let version = "", error = this.#error;
    try { const file = this.executable(); if (file) version = await this.#version(file); }
    catch { error ||= "ngrok 安装文件不可用，请重新安装"; }
    return { version, installed: Boolean(version), supported: Boolean(ASSETS[this.#target]), phase: this.#phase, runtimeBusy: false, error };
  }
  async #download(asset: {path: string; sha256: string}): Promise<Buffer> {
    const response = await this.fetcher(BASE + asset.path, { redirect: "error", signal: AbortSignal.timeout(120000) });
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX) { await response.body?.cancel(); throw Error("ngrok 官方下载失败"); }
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const result = await reader.read(); if (result.done) break;
        size += result.value.byteLength; if (size > MAX) throw Error("ngrok 安装文件过大");
        chunks.push(result.value);
      }
    } finally { await reader.cancel(); }
    const bytes = Buffer.concat(chunks, size);
    if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256) throw Error("ngrok 安装文件 SHA-256 校验失败；官方版本可能已变化，请更新 Faber");
    return bytes;
  }
  /** User explicitly requests installation/update in About. Never download on Start. */
  async installOrUpdate(): Promise<NgrokStatus> {
    const asset = ASSETS[this.#target];
    if (!asset || this.#phase !== "idle") throw Error("ngrok 组件当前不可安装或更新");
    this.#phase = "updating"; this.#error = "";
    let temporary: string | undefined, destination: string | undefined, activated = false;
    const pointer = join(this.#root, `active-${randomUUID()}.tmp`);
    try {
      await mkdir(this.#root, { recursive: true, mode: 0o700 });
      temporary = await mkdtemp(join(this.#root, ".pending-"));
      const binary = join(temporary, this.#binaryName);
      let current = "";
      try { current = this.executable(); if (current) await this.#version(current); } catch { current = ""; }
      if (current) {
        // The vendor's updater verifies its signed update; run on a copy so
        // failed updates never replace the active binary.
        await copyFile(current, binary); await chmod(binary, 0o700);
        const config = join(temporary, "config.yml");
        await writeFile(config, 'version: "3"\nagent:\n  web_addr: false\n', { mode: 0o600 });
        await execute(binary, ["update", "--channel=stable", "--config", config], { env: ngrokChildEnv(), timeout: 180000, windowsHide: true, maxBuffer: 65536 });
        await rm(config);
        this.#versionCache.delete(binary);
      } else {
        const archive = join(temporary, "download" + (asset.path.endsWith(".zip") ? ".zip" : ".tgz"));
        await writeFile(archive, await this.#download(asset), { mode: 0o600 });
        // Extract the exact verified member, not arbitrary archive paths.
        const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "/usr/bin/tar";
        await execute(tar, ["-xf", archive, "-C", temporary, this.#binaryName], { timeout: 30000, windowsHide: true, maxBuffer: 4096 });
        await rm(archive);
      }
      const info = await lstat(binary);
      if (!info.isFile() || !info.size || info.size > 128 * 1024 * 1024) throw Error("ngrok 安装文件无效");
      await chmod(binary, 0o700);
      const version = await this.#version(binary);
      if (!current && version !== BOOTSTRAP_VERSION || current && !atLeast(version, await this.#version(current))) throw Error("ngrok 版本校验失败");
      if (current && version === await this.#version(current)) return { ...await this.status(), phase: "idle" };
      const directory = `${version}-${randomUUID()}`;
      destination = join(this.#root, directory);
      await rename(temporary, destination); temporary = undefined;
      await writeFile(pointer, JSON.stringify({ version, directory }) + "\n", { mode: 0o600 });
      await rename(pointer, join(this.#root, "active.json")); activated = true;
      this.#versionCache.clear();
    } catch (error) {
      this.#error = error instanceof Error && /^(ngrok |无法识别)/.test(error.message) ? error.message : "ngrok 安装或更新失败，原有组件保持不变";
      throw Error(this.#error);
    } finally {
      this.#phase = "idle";
      await rm(pointer, { force: true });
      if (temporary) await rm(temporary, { recursive: true, force: true });
      if (destination && !activated) await rm(destination, { recursive: true, force: true });
    }
    return this.status();
  }
}
