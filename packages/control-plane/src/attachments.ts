import type { ChatAttachment } from "./chat.js";

const maxOtherFiles = 5;
export const maxCharacters = 16000;

// Only JSON content selected by the user crosses the control plane. In
// particular, filenames are labels, never paths that the daemon should open.
export function chatAttachments(input: unknown): ChatAttachment[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new Error("附件格式不支持。");
  let characters = 0;
  let otherFiles = 0;
  return input.map(item => {
    if (!item || typeof item !== "object" || typeof item.name !== "string" || !item.name.trim()
      || item.name.length > 255 || /[\\/\x00-\x1f\x7f]/.test(item.name)) throw new Error("文件名无效。");
    if ("data" in item) {
      if (typeof item.mimeType !== "string" || !/^image\/[a-z0-9.+-]+$/.test(item.mimeType)
        || typeof item.data !== "string" || !item.data.length || item.data.length % 4
        || !/^[a-zA-Z0-9+/]+={0,2}$/.test(item.data)) throw new Error("附件格式不支持。");
      return { name: item.name, mimeType: item.mimeType as `image/${string}`, data: item.data };
    }
    if (++otherFiles > maxOtherFiles) throw new Error("每条消息最多添加 5 个非图片文件。");
    if (item.kind === "file" || item.kind === "video") {
      if (item.kind === "video" && item.poster !== undefined) {
        if (typeof item.poster !== "string" || item.poster.length > 128 * 1024 ||
            !/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(item.poster)) throw new Error("附件格式不支持。");
        return { name: item.name, kind: "video", poster: item.poster };
      }
      return { name: item.name, kind: item.kind };
    }
    if (typeof item.text === "string") {
      if (!item.text.trim() || item.text.includes("\0")) throw new Error("文件没有可读取的文字。");
      characters += item.text.length;
      if (characters > maxCharacters) throw new Error("附件正文合计最多 16000 个字符，请拆分文件。");
      return {name: item.name, text: item.text};
    }
    throw new Error("附件格式不支持。");
  });
}
