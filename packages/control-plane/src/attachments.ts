import type { ChatAttachment } from "./chat.js";

export const maxFiles = 5;
export const maxCharacters = 16000;
export const maxImageBytes = 512 * 1024;

// Only JSON content selected by the user crosses the control plane. In
// particular, filenames are labels, never paths that the daemon should open.
export function chatAttachments(input: unknown): ChatAttachment[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > maxFiles) throw new Error("每条消息最多添加 5 个文件。");
  let characters = 0;
  let encoded = 0;
  return input.map(item => {
    if (!item || typeof item !== "object" || typeof item.name !== "string" || !item.name.trim()
      || item.name.length > 255 || /[\\/\x00-\x1f\x7f]/.test(item.name)) throw new Error("文件名无效。");
    if (item.kind === "file" || item.kind === "video") {
      if (item.kind === "video" && item.poster !== undefined) {
        if (typeof item.poster !== "string" || item.poster.length > 128 * 1024 ||
            !/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(item.poster)) throw new Error("附件格式不支持。");
        return { name: item.name, kind: "video", poster: item.poster };
      }
      return { name: item.name, kind: item.kind };
    }
    if (typeof item.text === "string" && !("data" in item)) {
      if (!item.text.trim() || item.text.includes("\0")) throw new Error("文件没有可读取的文字。");
      characters += item.text.length;
      if (characters > maxCharacters) throw new Error("附件正文合计最多 16000 个字符，请拆分文件。");
      return {name: item.name, text: item.text};
    }
    if (item.mimeType !== "image/jpeg" || typeof item.data !== "string" || !item.data.startsWith("/9j/")
      || item.data.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(item.data)) throw new Error("附件格式不支持。");
    encoded += item.data.length;
    if (encoded > 4 * Math.ceil(maxImageBytes / 3)) throw new Error("图片总大小超出限制，请减少图片或降低分辨率。");
    return {name: item.name, mimeType: "image/jpeg", data: item.data};
  });
}
