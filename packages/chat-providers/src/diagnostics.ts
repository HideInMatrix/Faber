import { stripVTControlCharacters } from "node:util";
import { publicAnswer } from "./visible-text.js";

// These are display copies for local Chat only. Never change the arguments
// sent to Pi, the approval policy, or the text used for a tool invocation.
export const passwordMask = "[PASSWORD]";
const passwordKey = /(?:password|passwd|passphrase|(?:^|[_-])pwd|密码|口令)(?:[_-]?\d+)?$/i;
const privateReasoning = /^(?:reasoning_content|reasoning_details|hidden_thoughts)$/i;
const assignment = /((?:\b\w*(?:password|passwd|passphrase)|\bpwd|密码|口令)["']?\s*[:=：]\s*|--(?:password|passwd|passphrase)\s+|(?:密码|口令)是\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s&;,'"}]+)/gi;

function plainText(text: string): string {
  const clean = stripVTControlCharacters(text).replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "");
  const visible = /(?:<|&lt;)\/?think/i.test(clean) ? publicAnswer(clean) : clean;
  return visible
    .replace(/(\b[\w+.-]+:\/\/[^\s/:@]*:)[^\s/@]*@/g, "$1" + passwordMask + "@")
    .replace(/((?:^|\s)(?:-u|--user|--proxy-user)(?:\s+|=))(["'])([^:\r\n"']*:)[^\r\n"']*\2/g, "$1$2$3" + passwordMask + "$2")
    .replace(/((?:^|\s)(?:-u|--user|--proxy-user)(?:\s+|=)[^:"'\s]+:)[^\s"']+/g, "$1" + passwordMask)
    .replace(/(\bAuthorization:\s*Basic\s+)[A-Za-z0-9+/=]+/gi, "$1" + passwordMask)
    .replace(assignment, (_, prefix: string, value: string) => {
      const quote = value.startsWith('"') || value.startsWith("'") ? value[0] : "";
      return prefix + quote + passwordMask + quote;
    });
}

function serialize(data: unknown, pretty: boolean): string {
  return JSON.stringify(data, function (key, value) {
    if (passwordKey.test(key)) return passwordMask;
    if (privateReasoning.test(key) || (this.type === "thinking" && key === "thinking")) return undefined;
    if (["text", "value", "input"].includes(key) && [this.type, this.name, this.field, this.input_type, this.target]
      .some(field => typeof field === "string" && passwordKey.test(field))) return passwordMask;
    return typeof value === "string" ? plainText(value) : value;
  }, pretty ? 2 : undefined) ?? "";
}

export function diagnosticText(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  if (/^\s*[\[{]/.test(value)) {
    try {
      const parsed = JSON.parse(value);
      const visible = serialize(parsed, false);
      return visible === JSON.stringify(parsed) ? value : visible;
    } catch { /* Partial JSON and plain terminal output use the text path. */ }
  }
  return plainText(value);
}

export function toolInput(args: unknown): string {
  return serialize(args, true);
}
