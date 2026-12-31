import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { ChatAttachment, ChatTurn } from "@micromatrix/control-plane";

const maxOtherFileBytes = 10 * 1024 * 1024;
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

// Only generated paths below a real project directory are ever written or removed.
export function chatFolder(workspace: string, create: boolean, thread?: string, attachments = false) {
  if (thread !== undefined && !/^[a-f0-9-]{36}$/.test(thread)) throw new Error("Invalid chat ID");
  let dir = realpathSync(workspace);
  const segments = [".faber", "chat"];
  if (thread) segments.push(thread);
  if (attachments) segments.push("attachments");
  for (const segment of segments) {
    dir = join(dir, segment);
    if (create) {
      try { mkdirSync(dir, { mode: 0o700 }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
    if (!lstatSync(dir).isDirectory()) throw new Error("对话目录不能是链接或普通文件。");
  }
  return dir;
}

function verifiedFile(workspace: string, thread: string, path: string) {
  const name = path.split("/").at(-1)!;
  if (!/^[a-f0-9]{64}\.[a-z0-9]{1,12}$/.test(name)) return;
  const nested = path === `.faber/chat/${thread}/attachments/${name}`;
  if (!nested && path !== `.faber/chat/${thread}/${name}`) return;
  let dir: string;
  try { dir = chatFolder(workspace, false, thread, nested); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
  const target = join(dir, name);
  const info = lstatSync(target, { throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1) return;
  const bytes = readFileSync(target);
  if (digest(bytes) === name.slice(0, 64)) return { target, bytes };
}

// Copy only intact files from the old flat layout. Never overwrite a user edit.
export function migrateFiles(workspace: string, thread: string, files: ChatAttachment[]) {
  const legacy = files.filter(file => !file.path && !("kind" in file));
  if (legacy.length) archiveFiles(workspace, thread, legacy);
  for (const file of files) {
    if (!file.path || file.path.includes("/attachments/")) continue;
    const name = file.path.split("/").at(-1)!;
    const path = `.faber/chat/${thread}/attachments/${name}`;
    if (file.path !== `.faber/chat/${thread}/${name}`) continue;
    if (!verifiedFile(workspace, thread, path)) {
      const source = verifiedFile(workspace, thread, file.path);
      if (!source) continue;
      const dir = chatFolder(workspace, true, thread, true);
      writeFileSync(join(dir, name), source.bytes, { flag: "wx", mode: 0o600 });
    }
    file.path = path;
  }
}

// Existing clients and pre-archive conversations only have the model's JPEG
// or extracted text. Never give those bytes the original PDF/PNG extension.
export function archiveFiles(workspace: string, thread: string, files: ChatAttachment[], originals?: (string | null)[]) {
  if (originals !== undefined && (!Array.isArray(originals) || originals.length !== files.length)) throw new Error("附件数量不匹配。");
  const dir = chatFolder(workspace, true, thread, true);
  for (const [index, file] of files.entries()) {
    const raw = originals?.[index];
    const image = "data" in file;
    if (raw != null && (typeof raw !== "string" || !raw)) throw new Error("附件格式不支持。");
    if (!image && originals && !raw) throw new Error("缺少附件原文件。");
    if (!image && raw && raw.length > 4 * Math.ceil(maxOtherFileBytes / 3)) throw new Error("单个非图片文件不能超过 10 MB。");
    let bytes: Buffer;
    let ext: string;
    if (raw) {
      bytes = Buffer.from(raw, "base64");
      if ((!image && bytes.length > maxOtherFileBytes) || bytes.toString("base64") !== raw) throw new Error("附件格式不支持。");
      ext = extname(file.name).slice(1).toLowerCase();
    } else if (image) {
      bytes = Buffer.from(file.data, "base64");
      ext = file.mimeType === "image/jpeg" ? "jpg" : file.mimeType.slice(6);
    } else if ("text" in file) {
      bytes = Buffer.from(file.text);
      ext = "txt";
    } else throw new Error("缺少附件原文件。");
    const name = digest(bytes) + "." + (/^[a-z0-9]{1,12}$/.test(ext) ? ext : "bin");
    const path = `.faber/chat/${thread}/attachments/${name}`;
    if (!verifiedFile(workspace, thread, path)) writeFileSync(join(dir, name), bytes, { flag: "wx", mode: 0o600 });
    file.path = path;
  }
}

// A legacy preview may differ from its original. Keep it inline in that case.
export function storedAttachment(file: ChatAttachment) {
  if ("data" in file && file.data && !file.missing && file.path?.includes("/attachments/") &&
      file.path.split("/").at(-1)?.split(".")[0] === digest(Buffer.from(file.data, "base64"))) {
    return { name: file.name, path: file.path, mimeType: file.mimeType };
  }
  return file;
}

export function checkFiles(workspace: string, thread: string, files: ChatAttachment[]) {
  for (const [index, file] of files.entries()) {
    let archived;
    try { archived = file.path && verifiedFile(workspace, thread, file.path); }
    catch { /* An inaccessible attachment must not hide the rest of the conversation. */ }
    if (!archived) file.missing = true;
    else delete file.missing;
    if ("mimeType" in file && !file.data) {
      if (archived) file.data = archived.bytes.toString("base64");
      else files[index] = { ...(file.path ? { path: file.path } : {}), name: file.name, missing: true, kind: "file" };
    }
  }
}

export function removeFiles(workspace: string, thread: string, paths: string[]) {
  let dir: string;
  try { dir = chatFolder(workspace, false, thread); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
  for (const path of new Set(paths)) {
    const archived = verifiedFile(workspace, thread, path);
    if (archived) unlinkSync(archived.target);
  }
  for (const path of [join(dir, "attachments"), dir]) {
    if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) continue;
    try { rmdirSync(path); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error; }
  }
}

// Only successful, structured file operations establish workspace references.
// Never infer an attachment from a shell command, tool output or directory scan.
export function referencedFiles(turn: ChatTurn) {
  const paths = new Set<string>();
  for (const item of turn.activities ?? []) {
    if (item.kind !== "tool" || item.status !== "complete" || !["read", "write", "edit"].includes(item.name) || !item.input) continue;
    try {
      const { path } = JSON.parse(item.input);
      if (typeof path === "string" && path.length <= 1024) paths.add(path);
    } catch { /* Display arguments can be truncated. */ }
  }
  return [...paths];
}
