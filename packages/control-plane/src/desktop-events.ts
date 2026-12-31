export type DesktopTopic = "runtime" | "plugins" | "permissions" | "stream" | "logs";

export class DesktopEvents {
  readonly #listeners = new Set<(topic: DesktopTopic) => void>();
  readonly #pending = new Set<DesktopTopic>();

  subscribe(listener: (topic: DesktopTopic) => void) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // Publish the final state after synchronous changes in the same turn.
  notify(topic: DesktopTopic) {
    if (this.#pending.has(topic)) return;
    this.#pending.add(topic);
    setImmediate(() => {
      this.#pending.delete(topic);
      for (const listener of this.#listeners) listener(topic);
    });
  }
}
