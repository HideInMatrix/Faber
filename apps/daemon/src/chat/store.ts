import { archiveFiles, checkFiles, removeFiles } from "./files.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { publicAnswer } from "./visible-text.js";
import { displayText } from "./tool-display.js";
import { DatabaseSync } from "node:sqlite";
import type { ChatThread, ChatTurn } from "@micromatrix/control-plane";

export interface ChatStore {
  list(workspace: string, query?: string): ChatThread[];
  history(workspace: string, thread: string, limit?: number): ChatTurn[];
  save(workspace: string, thread: string, turn: ChatTurn, replace: string | null): void;
  remove(workspace: string, thread: string, pendingPaths?: string[]): void;
}

// Open lazily so a read-only configuration directory never blocks MCP startup.
export class SqliteChatStore implements ChatStore {
  #db?: DatabaseSync;
  constructor(private readonly directory: string) {}

  private get db() {
    if (!this.#db) {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(join(this.directory, "history.sqlite"));
      db.exec(`
        PRAGMA busy_timeout=2000;
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS turns (
          id TEXT PRIMARY KEY, workspace TEXT NOT NULL, thread TEXT NOT NULL,
          updated INTEGER NOT NULL, title TEXT NOT NULL, payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS by_thread ON turns(workspace, thread);
      `);
      this.#db = db;
    }
    return this.#db;
  }

  list(workspace: string, query = ""): ChatThread[] {
    const term = query.trim();
    const filter = term ? `HAVING max(
          instr(lower(json_extract(payload, '$.prompt')), lower($query)) OR
          instr(lower(json_extract(payload, '$.answer')), lower($query)) OR
          instr(lower(json_extract(payload, '$.tools')), lower($query)) OR
          EXISTS (SELECT 1 FROM json_each(payload, '$.attachments') f
            WHERE instr(lower(json_extract(f.value, '$.name')), lower($query))
               OR instr(lower(json_extract(f.value, '$.path')), lower($query))
               OR instr(lower(json_extract(f.value, '$.text')), lower($query)))
        )` : "";
    return this.db.prepare(`
      SELECT thread AS id, title, updated, json_extract(payload, '$.model') AS model,
             json_extract(payload, '$.provider') AS provider
      FROM turns WHERE rowid IN (
        SELECT max(rowid) FROM turns WHERE workspace=? GROUP BY thread
        ${filter}
      )
      ORDER BY updated DESC, rowid DESC
    `).all(term ? { $query: term } : {}, workspace) as unknown as ChatThread[];
  }

  history(workspace: string, thread: string, limit = -1): ChatTurn[] {
    return this.db.prepare("SELECT payload FROM turns WHERE workspace=? AND thread=? ORDER BY rowid DESC LIMIT ?")
      .all(workspace, thread, limit).reverse().map(row => {
        const turn = JSON.parse(String(row.payload)) as ChatTurn;
        if (turn.attachments?.length) {
          const legacy = turn.attachments.filter(file => !file.path);
          if (legacy.length) {
            try {
              archiveFiles(workspace, thread, legacy);
              this.db.prepare("UPDATE turns SET payload=? WHERE workspace=? AND thread=? AND id=?")
                .run(JSON.stringify(turn), workspace, thread, turn.id);
            } catch { /* Read-only projects can still use the inline content. */ }
          }
          checkFiles(workspace, thread, turn.attachments);
        }
        for (const item of turn.activities ?? []) {
          if (item.kind === "reasoning") delete item.tokens;
        }
        if (!turn.activities) {
          turn.answer = publicAnswer(turn.answer);
          turn.tools = turn.tools.map(displayText);
          if (turn.error) turn.error = displayText(turn.error);
        }
        return turn;
      });
  }

  save(workspace: string, thread: string, turn: ChatTurn, replace: string | null) {
    const db = this.db;
    if (replace) {
      const result = db.prepare("UPDATE turns SET id=?, updated=?, payload=? WHERE workspace=? AND thread=? AND id=?")
        .run(turn.id, Date.now(), JSON.stringify(turn), workspace, thread, replace);
      if (!result.changes) throw new Error("对话已变更，请重新打开。");
    } else {
      db.prepare(`INSERT INTO turns (id,workspace,thread,updated,title,payload)
        VALUES (?,?,?,?,coalesce((SELECT title FROM turns WHERE workspace=? AND thread=? LIMIT 1),?),?)`)
        .run(turn.id, workspace, thread, Date.now(), workspace, thread, turn.prompt.replace(/\s+/g, " ").slice(0, 42), JSON.stringify(turn));
    }
  }

  remove(workspace: string, thread: string, pendingPaths: string[] = []) {
    const paths = this.db.prepare(`
      SELECT json_extract(f.value, '$.path') AS path
      FROM turns, json_each(payload, '$.attachments') f WHERE workspace=? AND thread=?
    `).all(workspace, thread).flatMap(row => typeof row.path === "string" ? [row.path] : []);
    removeFiles(workspace, thread, [...paths, ...pendingPaths]);
    this.db.prepare("DELETE FROM turns WHERE workspace=? AND thread=?").run(workspace, thread);
  }
}
