// Hold partial delimiters across provider chunks. Never retain the body of a
// private block, including when cancellation or a transport error cuts it off.
const tags = ["<think>", "<thinking>", "</think>", "</thinking>"]
  .flatMap(tag => [tag, tag.replace("<", "&lt;").replace(">", "&gt;")]);

export class VisibleText {
  #pending = "";
  #depth = 0;

  push(chunk: string, write: (text: string) => void, reasoning: (active: boolean) => void) {
    let text = "";
    const flush = () => { if (text) write(text); text = ""; };
    for (const char of chunk) {
      if (!this.#pending && char !== "<" && char !== "&") {
        if (!this.#depth) text += char;
        continue;
      }
      this.#pending += char;
      while (this.#pending) {
        const token = this.#pending.toLowerCase();
        if (tags.includes(token)) {
          flush();
          if (token.includes("/")) {
            if (this.#depth && --this.#depth === 0) reasoning(false);
          } else if (this.#depth++ === 0) reasoning(true);
          this.#pending = "";
          break;
        }
        if (tags.some(tag => tag.startsWith(token))) break;
        if (!this.#depth) text += this.#pending[0];
        this.#pending = this.#pending.slice(1);
      }
    }
    flush();
  }

  end() {
    const tail = !this.#depth && ["&", "<"].includes(this.#pending) ? this.#pending : "";
    this.#depth = 0;
    this.#pending = "";
    return tail;
  }
}

export function publicAnswer(input: string) {
  const filter = new VisibleText();
  let answer = "";
  filter.push(input, part => answer += part, () => {});
  return answer + filter.end();
}
