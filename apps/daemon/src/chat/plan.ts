import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Type, type Static } from "@earendil-works/pi-ai";
import type { ChatEvent, ChatPlan, ChatPlanStepStatus, ChatTurn } from "@micromatrix/control-plane";
import { displayText } from "./tool-display.js";
import { publicAnswer } from "./visible-text.js";

const statuses: ChatPlanStepStatus[] = ["pending", "in_progress", "done", "failed", "skipped"];
const titleSchema = Type.String({ minLength: 1, maxLength: 80 });
const parameters = Type.Object({
  title: titleSchema,
  steps: Type.Array(Type.Object({
    id: Type.Optional(Type.String({ maxLength: 64 })),
    title: titleSchema,
    status: Type.String({ enum: statuses }),
  }, { additionalProperties: false }), { minItems: 3, maxItems: 10 }),
}, { additionalProperties: false });

function title(value: string) {
  const label = displayText(publicAnswer(value)).replace(/\s+/g, " ").trim();
  if (!label || [...label].length > 80) throw new Error("Plan titles must contain 1–80 characters.");
  return label;
}

// Each update is an atomic snapshot. Reserve explicit IDs before filling gaps
// so an earlier missing or duplicated ID cannot steal a later step's identity.
function normalize(input: Static<typeof parameters>): ChatPlan {
  if (input.steps.length < 3 || input.steps.length > 10) throw new Error("Expected 3–10 plan steps.");
  const ids = input.steps.map(step => displayText(step.id ?? "").trim());
  const reserved = new Set(ids);
  const used = new Set<string>();
  const steps = input.steps.map((step, index) => {
    const status = statuses.find(value => value === step.status);
    if (!status) throw new Error("Invalid plan step status.");
    let id = ids[index];
    if (!id || used.has(id)) {
      id = `step-${index + 1}`;
      while (reserved.has(id) || used.has(id)) id += "-";
    }
    used.add(id);
    return { id, title: title(step.title), status };
  });
  return { title: title(input.title), steps };
}

export function planTool(turn: ChatTurn, emit: (event: ChatEvent) => Promise<void>): AgentTool {
  return {
    name: "update_plan", label: "更新计划",
    description: "Replace the public plan with all steps and current statuses. Keep step IDs stable.",
    parameters,
    async execute(_id, args, signal) {
      signal?.throwIfAborted();
      const plan = normalize(args as Static<typeof parameters>);
      turn.plan = plan;
      await emit({ type: "plan", plan });
      return { content: [{ type: "text", text: "OK" }], details: {} };
    },
  };
}
