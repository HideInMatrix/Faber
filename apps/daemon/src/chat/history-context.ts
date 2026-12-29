import type { ChatTurn } from "@micromatrix/control-plane";

export function estimateTextTokens(text: string): number {
  let ascii = 0;
  let nonAscii = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) <= 0x7f) ascii += 1;
    else nonAscii += 1;
  }
  return Math.ceil(ascii / 4 + nonAscii);
}

export function estimateTurnTokens(
  turn: Pick<ChatTurn, "prompt" | "answer" | "attachments">,
  supportsVision = true,
): number {
  let tokens = 16 + estimateTextTokens(turn.prompt) + estimateTextTokens(turn.answer);
  for (const file of turn.attachments ?? []) {
    if ("text" in file) {
      tokens += 16 + estimateTextTokens(file.name) + estimateTextTokens(file.text);
    } else if (supportsVision) {
      tokens += 1200 + estimateTextTokens(file.name);
    }
  }
  return tokens;
}

export function computeHistoryTokenBudget(
  model: { contextWindow?: number; maxTokens?: number },
  fixedTokens: number,
): number {
  const contextWindow = Math.max(
    2048,
    typeof model.contextWindow === "number" && Number.isFinite(model.contextWindow) && model.contextWindow > 0
      ? Math.floor(model.contextWindow)
      : 32768,
  );
  const safety = Math.min(4096, Math.floor(contextWindow * 0.1));
  const quarter = Math.floor(contextWindow * 0.25);
  const modelOutput = typeof model.maxTokens === "number" && Number.isFinite(model.maxTokens) && model.maxTokens > 0
    ? Math.floor(model.maxTokens)
    : quarter;
  const reservedOutput = Math.max(Math.min(1024, quarter), Math.min(modelOutput, quarter, 32768));
  return Math.max(0, contextWindow - reservedOutput - safety - fixedTokens);
}

// A model switch changes the input budget and modalities, never the thread.
// Only construct transient copies. A later model with a larger window must
// still receive the original messages and supported attachments.
function visibleTurn(turn: ChatTurn, vision: boolean): ChatTurn {
  const interrupted = turn.status === "error" || turn.status === "stopped";
  const imagesOmitted = !vision && turn.attachments?.some(file => "data" in file);
  if (!interrupted && !imagesOmitted) return turn;
  const copy = { ...turn };
  if (interrupted) {
    // answer contains only public text filtered by VisibleText. The provider
    // would discard an assistant message with an error/aborted stop reason.
    // Keep the interruption explicit and exclude diagnostics and tool payloads.
    const status = turn.status === "stopped" ? "已停止" : "出错中断";
    copy.answer = "[本轮" + status + "，结果未确认，不自动重试。]" +
      (turn.answer ? "\n" + turn.answer : "");
    if (turn.attachments?.length) {
      delete copy.attachments;
      copy.prompt += "\n[本轮中断，附件未重发。]";
    }
  } else if (imagesOmitted) {
    copy.prompt += "\n[当前模型不支持历史图片，已省略图片。]";
  }
  return copy;
}

// Keep both the original question and the end of the answer (often the
// conclusion). Count with the same estimator as the history budget.
function excerpt(value: string, budget: number) {
  if (estimateTextTokens(value) <= budget) return value;
  const marker = "\n[…已节选…]\n";
  const half = Math.max(0, Math.floor((budget - estimateTextTokens(marker)) / 2));
  let start = 0, end = value.length, left = half * 4, right = half * 4;
  while (start < end && (left -= value.charCodeAt(start) <= 127 ? 1 : 4) >= 0) start++;
  while (end > start && (right -= value.charCodeAt(end - 1) <= 127 ? 1 : 4) >= 0) end--;
  if (start > 0 && /^[\uDC00-\uDFFF]$/.test(value.charAt(start))) start--;
  if (/^[\uDC00-\uDFFF]$/.test(value.charAt(end))) end++;
  return value.slice(0, start) + marker + value.slice(end);
}

function fitTurn(turn: ChatTurn, budget: number, vision: boolean) {
  if (estimateTurnTokens(turn, vision) <= budget) return turn;
  const copy = { ...turn };
  if (copy.attachments?.length) {
    delete copy.attachments;
    copy.prompt += "\n[历史附件因上下文长度限制已省略。]";
  }
  const available = budget - 16;
  const promptBudget = Math.max(Math.floor(available / 2), available - estimateTextTokens(copy.answer));
  copy.prompt = excerpt(copy.prompt, promptBudget);
  copy.answer = excerpt(copy.answer, available - estimateTextTokens(copy.prompt));
  return copy;
}

export function* historyForModel(history: ChatTurn[], current: ChatTurn, vision: boolean, budget: number) {
  for (let index = history.length - 1; index >= 0 && budget >= 64; index--) {
    const original = history[index]!;
    // Don't inject an abandoned draft when the user simply resends it.
    if (index === history.length - 1 && original.status === "stopped" &&
        original.prompt === current.prompt && original.model === current.model && original.provider === current.provider) continue;
    const turn = visibleTurn(original, vision);
    // A single oversized turn must not erase all preceding questions. Leave
    // room for earlier turns when the newest pair itself needs shortening.
    const reserve = index && estimateTurnTokens(turn, vision) > budget ? Math.min(384, Math.floor(budget / 3)) : 0;
    const selected = fitTurn(turn, Math.max(64, budget - reserve), vision);
    const cost = estimateTurnTokens(selected, vision);
    if (cost > budget) continue;
    budget -= cost;
    yield selected;
  }
}
