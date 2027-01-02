import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ChatThread, ChatTurn } from "@micromatrix/control-plane";
import { chatFolder, checkFiles, migrateFiles, referencedFiles, removeFiles, storedAttachment } from "./files.js";
import { publicAnswer } from "./visible-text.js";
import { terminalText } from "./terminal.js";
import { displayText } from "./tool-display.js";

export interface ChatStore {
  list(workspace: string, query?: string): ChatThread[];
  history(workspace: string, thread: string, limit?: number): ChatTurn[];
  save(workspace: string, thread: string, turn: ChatTurn, replace: string | null): void;
  remove(workspace: string, thread: string, pendingPaths?: string[]): void;
}

type StoredTurn = ChatTurn & { updated: number };
const transcript = "conversation.jsonl";

function regularFile(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error("对话文件不能是链接或目录。");
  return stat;
}

function records(workspace: string, thread: string): StoredTurn[] {
  let directory: string;
  try { directory = chatFolder(workspace, false, thread); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  const path = join(directory, transcript);
  if (!regularFile(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map(line => {
    const turn = JSON.parse(line) as StoredTurn;
    if (!turn.id || typeof turn.prompt !== "string" || typeof turn.answer !== "string" || !Array.isArray(turn.tools)
        || !Number.isFinite(turn.updated)) throw new Error("对话记录格式无效，请检查 " + path);
    return turn;
  });
}

function writeRecords(workspace: string, thread: string, turns: StoredTurn[]) {
  const dir = chatFolder(workspace, true, thread);
  const path = join(dir, transcript);
  regularFile(path);
  const temp = join(dir, randomUUID() + ".tmp");
  try {
    const lines = turns.map(turn => JSON.stringify({
      ...turn, attachments: turn.attachments?.map(storedAttachment),
    }) + "\n");
    writeFileSync(temp, lines.join(""), { flag: "wx", mode: 0o600, flush: true });
    renameSync(temp, path);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

function indexThread(db: DatabaseSync, thread: string, turns: StoredTurn[], stamp: number) {
  const last = turns.at(-1);
  if (!last) throw new Error("对话记录为空。");
  const title = turns[0]!.prompt.replace(/\s+/g, " ").slice(0, 42);
  const search = turns.flatMap(turn => [
    turn.prompt, turn.answer, ...turn.tools, ...referencedFiles(turn),
    ...(turn.attachments ?? []).flatMap(file => [file.name, file.path, "text" in file ? file.text : ""]),
  ]).join("\n");
  db.prepare("INSERT OR REPLACE INTO threads(id,title,updated,provider,model,search,stamp) VALUES(?,?,?,?,?,?,?)")
    .run(thread, title, last.updated, last.provider, last.model, search, stamp);
}

// Only import the selected workspace. Keep old turns intact for rollback.
// Remember completed exports outside the project so deleted chats stay deleted
// even if the folder is moved or a different project later uses its old path.
function importLegacy(directory: string, workspace: string) {
  const path = join(directory, "history.sqlite");
  if (!existsSync(path)) return;
  const old = new DatabaseSync(path);
  try {
    old.exec("PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS project_exports(workspace TEXT PRIMARY KEY)");
    if (old.prepare("SELECT 1 FROM project_exports WHERE workspace=?").get(workspace)) return;
    const threads = old.prepare("SELECT DISTINCT thread FROM turns WHERE workspace=?").all(workspace);
    if (!threads.length) return;
    const rows = old.prepare("SELECT payload,updated FROM turns WHERE workspace=? AND thread=? ORDER BY rowid");
    for (const row of threads) {
      const thread = String(row.thread);
      if (records(workspace, thread).length) continue;
      const moved = new Set<string>();
      const turns = rows.all(workspace, thread).map(item => {
        const turn = JSON.parse(String(item.payload)) as ChatTurn;
        if (turn.attachments?.length) {
          const paths = turn.attachments.map(file => file.path);
          migrateFiles(workspace, thread, turn.attachments);
          checkFiles(workspace, thread, turn.attachments);
          for (const [i, file] of turn.attachments.entries()) {
            const previous = paths[i];
            if (previous && previous !== file.path && !file.missing) moved.add(previous);
          }
        }
        return { ...turn, updated: Number(item.updated) };
      });
      writeRecords(workspace, thread, turns);
      if (moved.size) removeFiles(workspace, thread, [...moved]);
    }
    old.prepare("INSERT OR IGNORE INTO project_exports VALUES(?)").run(workspace);
  } finally { old.close(); }
}

// Paths are relative to the selected project. The SQLite search index can be
// rebuilt from the per-thread transcripts without the original workspace path.
export class SqliteChatStore implements ChatStore {
  #current: { root: string; inode: number; db: DatabaseSync } | undefined;
  constructor(private readonly directory: string) {}

  #open(workspace: string) {
    const root = chatFolder(workspace, true);
    const file = join(root, "history.sqlite");
    const existing = regularFile(file);
    if (this.#current?.root === root && existing?.ino === this.#current.inode) return this.#current.db;
    this.#current?.db.close();
    this.#current = undefined;
    for (const suffix of ["-journal", "-wal", "-shm"]) regularFile(file + suffix);
    if (!existing) writeFileSync(file, "", { mode: 0o600, flag: "wx" });
    const db = new DatabaseSync(file);
    try {
      db.exec(`
        PRAGMA busy_timeout=2000;
        PRAGMA trusted_schema=OFF;
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS threads (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, updated INTEGER NOT NULL,
          provider TEXT NOT NULL, model TEXT NOT NULL, search TEXT NOT NULL, stamp REAL NOT NULL
        );
      `);
      if (!db.prepare("PRAGMA user_version").get()?.user_version) {
        importLegacy(this.directory, workspace);
        db.exec("PRAGMA user_version=1");
      }
      const known = new Map(db.prepare("SELECT id,stamp FROM threads").all().map(row => [String(row.id), row.stamp]));
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/.test(entry.name)) continue;
        const stat = regularFile(join(root, entry.name, transcript));
        if (!stat) continue;
        if (known.get(entry.name) !== stat.mtimeMs) {
          indexThread(db, entry.name, records(workspace, entry.name), stat.mtimeMs);
        }
        known.delete(entry.name);
      }
      for (const thread of known.keys()) db.prepare("DELETE FROM threads WHERE id=?").run(thread);
      this.#current = { root, inode: lstatSync(file).ino, db };
      return db;
    } catch (error) { db.close(); throw error; }
  }

  list(workspace: string, query = ""): ChatThread[] {
    if (!workspace || !existsSync(workspace)) return [];
    return this.#open(workspace).prepare(`
      SELECT id,title,updated,model,provider FROM threads
      ${query.trim() ? "WHERE instr(lower(search),lower(?))" : ""}
      ORDER BY updated DESC,rowid DESC
    `).all(...(query.trim() ? [query.trim()] : [])) as unknown as ChatThread[];
  }

  history(workspace: string, thread: string, limit = -1): ChatTurn[] {
    if (!workspace || !existsSync(workspace)) return [];
    this.#open(workspace);
    const turns = records(workspace, thread);
    return (limit < 0 ? turns : turns.slice(Math.max(0, turns.length - limit))).map(({ updated, ...turn }) => {
      if (turn.createdAt === undefined && Number.isFinite(updated)) turn.createdAt = updated;
      if (turn.attachments?.length) checkFiles(workspace, thread, turn.attachments);
      for (const item of turn.activities ?? []) {
        if (item.kind === "reasoning") delete item.tokens;
        else if (item.name === "bash") {
          item.detail = terminalText(item.detail);
          if (item.input) item.input = terminalText(item.input);
          if (item.output) item.output = terminalText(item.output);
        }
      }
      turn.tools = turn.tools.map(label => label.startsWith("bash ") ? terminalText(label) : label);
      if (!turn.activities) {
        turn.answer = publicAnswer(turn.answer);
        turn.tools = turn.tools.map(displayText);
        if (turn.error) turn.error = displayText(turn.error);
      }
      return turn;
    });
  }

  save(workspace: string, thread: string, turn: ChatTurn, replace: string | null) {
    const db = this.#open(workspace);
    const turns = records(workspace, thread);
    const now = Date.now();
    const next: StoredTurn = { ...turn, createdAt: turn.createdAt ?? now, updated: now };
    let orphaned: string[] = [];
    if (replace) {
      const index = turns.findIndex(item => item.id === replace);
      if (index < 0) throw new Error("对话已变更，请重新打开。");
      const dropped = turns.splice(index);
      const retained = new Set(
        [...turns, next].flatMap(item => item.attachments?.flatMap(file => file.path ? [file.path] : []) ?? []),
      );
      orphaned = dropped.flatMap(item => item.attachments?.flatMap(file => file.path && !retained.has(file.path) ? [file.path] : []) ?? []);
    }
    turns.push(next);
    writeRecords(workspace, thread, turns);
    indexThread(db, thread, turns, lstatSync(join(this.#current!.root, thread, transcript)).mtimeMs);
    if (orphaned.length) removeFiles(workspace, thread, orphaned);
  }

  remove(workspace: string, thread: string, pendingPaths: string[] = []) {
    const db = this.#open(workspace);
    const turns = records(workspace, thread);
    const paths = turns.flatMap(turn => turn.attachments?.flatMap(file => file.path ? [file.path] : []) ?? []);
    if (turns.length) unlinkSync(join(this.#current!.root, thread, transcript));
    db.prepare("DELETE FROM threads WHERE id=?").run(thread);
    removeFiles(workspace, thread, [...paths, ...pendingPaths]);
  }
}
