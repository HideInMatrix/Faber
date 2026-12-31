import { randomUUID } from "node:crypto";
import { ComputerUseError } from "@hideinmatrix/computer-use";
import type { ComputerLiveStreamView } from "@micromatrix/control-plane";

export interface DisplayCapture {
  primary(signal?: AbortSignal): Promise<string>;
  read(scope: string, signal?: AbortSignal): Promise<string>;
  close(): Promise<void>;
}

const protectedStates = new Set(["SECURE_INPUT_ACTIVE", "VISUAL_SECURE_CONTENT", "DESKTOP_ACCESS_REQUIRED", "FOREGROUND_REQUIRED"]);
const transient = new Set(["STALE_OBSERVATION", "BUSY", "CAPTURE_UNAVAILABLE", "CAPTURE_FAILED"]);

// A single producer per control session. The local player consumes the newest
// validated frame, never an observation returned by a model tool.
export class ComputerVideo {
  readonly view: ComputerLiveStreamView = {
    id: randomUUID(), source: "monitor", target: { scope: "", label: "" },
    state: "connecting", fps: 8, quality: 0.65,
  };
  #capture?: DisplayCapture;
  #abort = new AbortController();
  #timer?: NodeJS.Timeout;
  #closing?: Promise<void>;
  #sequence = 0;
  #generation = 0;
  #misses = 0;
  #jpeg: string | undefined;
  #waiters = new Set<() => void>();

  constructor(create: () => DisplayCapture, readonly enabled: () => boolean, readonly changed: () => void = () => {}) {
    try {
      this.#capture = create();
      void this.#read(this.#capture);
    } catch { void this.close("Stream could not start"); }
  }

  snapshot(preview: boolean, after?: string): ComputerLiveStreamView {
    const changed = after !== `${this.view.id}:${this.view.frame}`;
    return { ...this.view, ...(preview && changed && this.#jpeg ? { jpeg: this.#jpeg } : {}) };
  }

  // One bounded long poll per viewer. Slow viewers skip frames instead of
  // building a queue, and a stop or redaction wakes them immediately.
  async waitForChange(after: string) {
    if (this.#closing || !this.#jpeg || after !== `${this.view.id}:${this.view.frame}`) return;
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timeout);
        this.#waiters.delete(done);
        resolve();
      };
      const timeout = setTimeout(done, 700);
      this.#waiters.add(done);
    });
  }

  #notify() {
    this.changed();
    for (const done of this.#waiters) done();
  }

  suspend() {
    if (this.#closing) return;
    this.#generation++;
    this.#jpeg = undefined;
    delete this.view.frame;
    this.view.state = "redacted_suspended";
    this.#notify();
  }

  async #read(capture: DisplayCapture) {
    if (this.#closing || !this.enabled()) return this.close();
    const start = performance.now();
    const generation = this.#generation;
    let interval = 1000 / this.view.fps;
    try {
      if (!this.view.target.scope) {
        const scope = await capture.primary(this.#abort.signal);
        if (this.#closing || !this.enabled()) return this.close();
        this.view.target = { scope, label: "" };
      }
      const jpeg = await capture.read(this.view.target.scope, this.#abort.signal);
      if (this.#closing || !this.enabled()) return this.close();
      if (generation === this.#generation) {
        this.#misses = 0;
        this.#jpeg = jpeg;
        this.view.frame = ++this.#sequence;
        this.view.state = "ready";
        this.#notify();
      }
    } catch (error) {
      if (this.#closing) return;
      const code = error instanceof ComputerUseError ? error.code : "Stream could not start";
      if (protectedStates.has(code)) {
        this.suspend();
        interval = 500;
      } else if (transient.has(code)) {
        // Window transitions may invalidate an individual sample. Drop it
        // without clearing the player. Never count a dropped frame as new.
        if (++this.#misses >= 3 && this.view.state !== "redacted_suspended") {
          this.#jpeg = undefined;
          delete this.view.frame;
          this.view.state = "awaiting_frame";
          this.#notify();
        }
      } else return this.close(code);
    }
    if (!this.#closing) {
      this.#timer = setTimeout(() => void this.#read(capture), Math.max(1, interval - (performance.now() - start)));
      this.#timer.unref();
    }
  }

  close(error?: string): Promise<void> {
    if (this.#closing) return this.#closing;
    clearTimeout(this.#timer);
    this.#abort.abort();
    this.view.state = "closed";
    if (error) this.view.error = error;
    this.#jpeg = undefined;
    delete this.view.frame;
    this.#notify();
    this.#closing = this.#capture?.close().catch(() => { this.view.error ??= "Stream close failed"; }) ?? Promise.resolve();
    return this.#closing;
  }
}
