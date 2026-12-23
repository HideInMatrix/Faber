import { existsSync, readFileSync } from "node:fs";

export interface EmbeddedWebAsset {
  readonly contentType: string;
  readonly bodyBase64: string;
}

export type EmbeddedWebAssets = Readonly<Record<string, EmbeddedWebAsset>>;

// Development uses Vite. The service bundler replaces this module with the
// compiled Vite files so the release is one executable JavaScript artifact.
export const webAssets: EmbeddedWebAssets = {};

// 开发环境读取已构建的授权页脚本；打包时整个模块会被替换。
const built = new URL("../../../apps/web/dist/authorize.js", import.meta.url);
export const authorizeScript: string | undefined = existsSync(built) ? readFileSync(built, "utf8") : undefined;
