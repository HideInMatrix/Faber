import type { ServerResponse } from "node:http";
import type { ChatEvent } from "./chat.js";

// A reconnect can only replace the reader of a running turn. It never starts
// another model request or repeats a tool call.
export class ChatStream {
  readonly abort = new AbortController();
  readonly #tail = new Map<number, string>();
  #bytes = 0;
  #count = 0;
  #attempt = 0;
  #response: ServerResponse;
  readonly #heartbeat: NodeJS.Timeout;

  constructor(response: ServerResponse) {
    this.#response = response;
    this.#attach(response);
    this.#heartbeat = setInterval(() => {
      if (!this.#response.writableNeedDrain) this.#response.write('{"type":"heartbeat"}\n');
    }, 15_000);
  }

  #attach(response: ServerResponse) {
    this.#response = response;
    response.setHeader("content-type", "application/x-ndjson; charset=utf-8");
    response.once("close", () => {
      if (this.#response === response) this.abort.abort();
    });
    if (response.destroyed) this.abort.abort();
  }

  resume(response: ServerResponse, received: unknown, attempt: unknown) {
    // A delayed retry must not replace a newer, healthy connection.
    if (typeof attempt !== "number" || !Number.isSafeInteger(attempt) || attempt <= this.#attempt) return false;
    if (this.abort.signal.aborted || response.destroyed || typeof received !== "number" ||
        !Number.isSafeInteger(received) || received < this.#count - this.#tail.size || received > this.#count) return false;
    this.#attempt = attempt;
    const old = this.#response;
    this.#attach(response);
    response.write('{"type":"heartbeat"}\n');
    for (let i = received; i < this.#count; i++) response.write(this.#tail.get(i)!);
    old.destroy();
    return true;
  }

  async send(event: ChatEvent) {
    if (this.abort.signal.aborted) return;
    const line = JSON.stringify(event) + "\n";
    if (event.type !== "heartbeat") {
      this.#tail.set(this.#count++, line);
      this.#bytes += Buffer.byteLength(line);
      // Bound only the replay cache, never the conversation or the live stream.
      while (this.#bytes > 1024 * 1024) {
        const first = this.#count - this.#tail.size;
        this.#bytes -= Buffer.byteLength(this.#tail.get(first)!);
        this.#tail.delete(first);
      }
    }
    const response = this.#response;
    if (!response.write(line)) await new Promise<void>(resolve => {
      const done = () => {
        response.off("close", done);
        response.off("drain", done);
        resolve();
      };
      response.once("close", done);
      response.once("drain", done);
    });
  }

  end(error?: unknown) {
    clearInterval(this.#heartbeat);
    if (error && !this.#response.headersSent) throw error;
    if (error) this.#response.destroy();
    else this.#response.end();
  }
}
