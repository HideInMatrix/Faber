import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { NgrokStatus } from "@micromatrix/control-plane";
import { downloadGithubRelease } from "./cloudflared-update.js";

const execute = promisify(execFile);
const REPO = "https://github.com/fatedier/frp/releases/download";
const API = "https://api.github.com/repos/fatedier/frp/releases/latest";
const VERSION = /^\d+\.\d+\.\d+$/;
const MAX = 128 * 1024 * 1024;
const TARGETS: Record<string, string> = {
  "darwin-arm64": "darwin_arm64.tar.gz",
  "darwin-x64": "darwin_amd64.tar.gz",
  "win32-x64": "windows_amd64.zip",
  "linux-x64": "linux_amd64.tar.gz",
};

export function frpcRelease(data: unknown, target: string) {
  const release = data as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown };
  if (!release || typeof release !== "object" || typeof release.tag_name !== "string" ||
      !/^v\d+\.\d+\.\d+$/.test(release.tag_name) || release.draft !== false || release.prerelease !== false ||
      !Array.isArray(release.assets)) throw Error("frpc 正式版本信息无效");
  const version = release.tag_name.slice(1), suffix = TARGETS[target];
  if (!suffix) throw Error("frpc 不支持当前平台");
  const name = `frp_${version}_${suffix}`, url = `${REPO}/v${version}/${name}`;
  const asset = release.assets.find(a => a && a.name === name);
  if (!asset || asset.browser_download_url !== url || typeof asset.digest !== "string" ||
      !/^sha256:[a-f0-9]{64}$/.test(asset.digest) || !Number.isSafeInteger(asset.size) ||
      asset.size <= 0 || asset.size > MAX) throw Error("frpc 官方安装文件缺少有效 SHA-256 校验信息");
  return { version, name, url, sha256: asset.digest.slice(7) as string, size: asset.size as number,
    member: `frp_${version}_${suffix.replace(/\.(tar\.gz|zip)$/, "")}/frpc${target.startsWith("win32") ? ".exe" : ""}` };
}

function newer(a: string, b: string) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}

export class FrpcComponent {
  readonly #root: string;
  readonly #target = `${process.platform}-${process.arch}`;
  readonly #binary = process.platform === "win32" ? "frpc.exe" : "frpc";
  #phase: NgrokStatus["phase"] = "idle";
  #error = "";
  #versions = new Map<string, Promise<string>>();
  constructor(configFile: string, private readonly fetcher: typeof fetch = fetch) {
    this.#root = join(dirname(configFile), "components", "frpc");
  }

  executable(): string {
    const pointer = join(this.#root, "active.json");
    if (!existsSync(pointer)) return "";
    const value = JSON.parse(readFileSync(pointer, "utf8"));
    if (typeof value.version !== "string" || !VERSION.test(value.version) ||
        typeof value.directory !== "string" || !/^\d+\.\d+\.\d+-[a-f0-9-]{36}$/.test(value.directory) ||
        !value.directory.startsWith(value.version + "-")) throw Error("frpc 安装记录无效");
    const path = join(this.#root, value.directory, this.#binary);
    if (!existsSync(path)) throw Error("frpc 安装文件丢失");
    return path;
  }

  executableOrMissing(): string { try { return this.executable(); } catch { return ""; } }

  #version(path: string): Promise<string> {
    let pending = this.#versions.get(path);
    if (!pending) {
      pending = execute(path, ["--version"], { timeout: 10000, windowsHide: true, maxBuffer: 4096 }).then(({ stdout }) => {
        const version = stdout.trim();
        if (!VERSION.test(version)) throw Error("无法识别 frpc 版本");
        return version;
      });
      this.#versions.set(path, pending);
      void pending.catch(() => this.#versions.delete(path));
    }
    return pending;
  }

  async status(): Promise<NgrokStatus> {
    let version = "", error = this.#error;
    try { const path = this.executable(); if (path) version = await this.#version(path); }
    catch { error ||= "frpc 安装文件不可用，请重新安装"; }
    return { version, installed: Boolean(version), supported: Boolean(TARGETS[this.#target]), phase: this.#phase, runtimeBusy: false, error };
  }

  async installOrUpdate(): Promise<NgrokStatus> {
    if (!TARGETS[this.#target] || this.#phase !== "idle") throw Error("frpc 组件当前不可安装或更新");
    this.#phase = "updating"; this.#error = "";
    const pointer = join(this.#root, `active-${randomUUID()}.tmp`);
    let temporary: string | undefined, destination: string | undefined, activated = false;
    try {
      const metadata = await downloadGithubRelease(API, 2 * 1024 * 1024, AbortSignal.timeout(20000), this.fetcher);
      const asset = frpcRelease(JSON.parse(metadata.toString("utf8")), this.#target);
      const current = (await this.status()).version;
      if (current && !newer(asset.version, current)) return { ...await this.status(), phase: "idle" };
      const bytes = await downloadGithubRelease(asset.url, asset.size, AbortSignal.timeout(120000), this.fetcher);
      if (bytes.length !== asset.size || createHash("sha256").update(bytes).digest("hex") !== asset.sha256) throw Error("frpc 安装文件 SHA-256 或大小校验失败");
      await mkdir(this.#root, { recursive: true, mode: 0o700 });
      temporary = await mkdtemp(join(this.#root, ".pending-"));
      const archive = join(temporary, asset.name);
      await writeFile(archive, bytes, { mode: 0o600 });
      const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "/usr/bin/tar";
      // Extract only the exact frpc member, never frps or arbitrary paths.
      await execute(tar, ["-xf", archive, "-C", temporary, asset.member], { timeout: 30000, windowsHide: true, maxBuffer: 4096 });
      const extracted = join(temporary, asset.member), info = await lstat(extracted);
      if (!info.isFile() || !info.size || info.size > MAX) throw Error("frpc 安装文件无效");
      const binary = join(temporary, this.#binary);
      await rename(extracted, binary); await chmod(binary, 0o700);
      await rm(archive); await rm(join(temporary, dirname(asset.member)), { recursive: true, force: true });
      if (await this.#version(binary) !== asset.version) throw Error("frpc 版本校验失败");
      const directory = `${asset.version}-${randomUUID()}`;
      destination = join(this.#root, directory);
      await rename(temporary, destination); temporary = undefined;
      await writeFile(pointer, JSON.stringify({ version: asset.version, directory }) + "\n", { mode: 0o600 });
      await rename(pointer, join(this.#root, "active.json")); activated = true;
      this.#versions.clear();
    } catch (error) {
      this.#error = error instanceof Error && /^frpc |^无法识别 frpc/.test(error.message)
        ? error.message : "frpc 官方下载或安装失败，原有组件保持不变";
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
