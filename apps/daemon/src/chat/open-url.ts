import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";

export type ChooseBrowserProfile = (tabCounts: number[]) => Promise<number>;

const errors = {
  invalid: "打开网页需要有效的 HTTP 或 HTTPS 网址，请检查工具参数。",
  profile: "浏览器配置已变化或尚未选择，未打开网页。",
  disconnected: "浏览器扩展未连接，请检查扩展状态。",
  paused: "浏览器控制已暂停，未继续操作。",
  busy: "浏览器正由其他任务控制，未打开网页。",
  scope: "网址或跳转目标不在允许访问的网站范围内。",
  denied: "当前浏览器权限不允许新建标签页。",
  stale: "浏览器状态已变化，本次操作未执行。",
  recovery: "浏览器上一次会话未正常结束，请重连浏览器扩展或重启插件后重试。",
  closed: "浏览器控制服务已停止，请重新启用插件。",
  unconfirmed: "无法确认新标签页的最终状态，请先检查浏览器，避免重复打开。",
} as const;

// Short localized heading. The tool card carries the separate response text.
export function openUrlError(text: string) {
  if (text.startsWith('Validation failed for tool "computer_open_url"')) return errors.invalid;
  if (Object.hasOwn(errors, text)) return errors[text as keyof typeof errors];
  try {
    const { error, details } = JSON.parse(text);
    if (error === "BROWSER_TAB_LOAD_PENDING") return "标签页已创建，页面仍在加载，请勿重复打开。";
    if (error === "OUT_OF_SCOPE") return errors.scope;
    if (details?.outcome === "dispatched_unverified" || details?.created_target) return errors.unconfirmed;
    if (error === "BROWSER_EXTENSION_NOT_CONNECTED") return errors.disconnected;
    if (error === "BROWSER_USER_PAUSED" || error === "USER_RESUME_REQUIRED") return errors.paused;
    if (error === "BROWSER_RECOVERY_REQUIRED" || error === "CONTROL_DRAIN_TIMEOUT") return errors.recovery;
    if (error === "BUSY") return details?.batch_phase !== undefined ? errors.busy : errors.recovery;
    if (error === "BROWSER_BUSY") return errors.busy;
    if (error === "CLOSED") return errors.closed;
    if (error === "STALE_OBSERVATION" && details?.outcome === "not_dispatched") return errors.stale;
    if (error === "READ_ONLY" || error === "CAPABILITY_DISABLED") return errors.denied;
  } catch { /* Plain text errors use the fallback heading. */ }
  return errors.unconfirmed;
}

interface Tab { target: string; profile?: string; owned?: boolean; url?: string | null; status?: string | null; pending?: boolean }
interface Session {
  meta: { observation_id: string };
  environment: { tabs: Tab[]; profiles?: string[]; last_created_target?: string };
  interactive_elements: { id: string; metadata?: { operations?: string[] } }[];
}
function read<T>(result: AgentToolResult): T {
  const part = result.content.find(item => item.type === "text");
  if (!part) throw new Error("unconfirmed");
  return JSON.parse(part.text) as T;
}

// Only the gated internal tools see the complete session. Do not relay tab
// lists to the model or replay new_tab when an action outcome is uncertain.
export function openUrlTool(targets: AgentTool, observe: AgentTool, act: AgentTool, choose?: ChooseBrowserProfile): AgentTool {
  return {
    name: "computer_open_url", label: "Open URL",
    description: "Open a new HTTP(S) tab. Supply only url. Reuse the returned target directly with computer_observe and adapter=browser. Pending means still loading. Faber asks the user to choose between connected browser profiles. Do not guess a profile or repeat the action.",
    parameters: { type: "object", properties: { url: { type: "string", minLength: 1, maxLength: 4096 } },
      required: ["url"], additionalProperties: false } as AgentTool["parameters"],
    async execute(_id, input, signal) {
      const value = (input as { url?: unknown })?.url;
      const raw = typeof value === "string" ? value.trim() : "";
      const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw);
      if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href.length > 4096) {
        throw new Error("invalid");
      }
      const session = "browser:session";
      const inspect = async () => {
        const state = read<Session>(await observe.execute(randomUUID(), { adapter: "browser", target: session }, signal));
        if (!state.meta?.observation_id || !Array.isArray(state.environment?.tabs) ||
          !state.interactive_elements?.some(item => item.id === session && item.metadata?.operations?.includes("new_tab"))) {
          throw new Error("unconfirmed");
        }
        return state;
      };
      await targets.execute(randomUUID(), { adapter: "browser" }, signal);
      let before = await inspect();
      const profiles = before.environment.profiles;
      let profile: string | undefined;
      if (profiles !== undefined) {
        if (!Array.isArray(profiles) || !profiles.length || profiles.some(id => typeof id !== "string" || !id)) throw new Error("profile");
        if (profiles.length > 1) {
          if (!choose) throw new Error("profile");
          const counts = profiles.map(id => before.environment.tabs.filter(tab => tab.profile === id).length);
          profile = profiles[await choose(counts)];
          signal?.throwIfAborted();
          // The old observation may have expired while the user chose.
          before = await inspect();
        } else profile = profiles[0];
        if (!profile || !before.environment.profiles?.includes(profile)) throw new Error("profile");
      }
      const result = read<{ execution?: string; verification?: { status: string }; observation?: Session }>(
        await act.execute(randomUUID(), { observation_id: before.meta.observation_id, target: session,
          action_type: "invoke_function", params: { operation: "new_tab", url: url.href, ...(profile ? { profile } : {}) } }, signal));
      const after = result.observation?.environment;
      const target = after?.last_created_target;
      if ((result.execution !== undefined && result.execution !== "executed") ||
        (result.verification && !["not_requested", "passed"].includes(result.verification.status)) ||
        typeof target !== "string" || !target || target === before.environment.last_created_target ||
        before.environment.tabs.some(tab => tab.target === target)) throw new Error("unconfirmed");
      let tab = after?.tabs?.find(tab => tab.target === target);
      // Recheck only a receipt-bound target, never infer success from an
      // unrelated new tab or from the last-created pointer alone.
      if ((!tab || (tab.pending === true && tab.url === null)) && result.execution === "executed") {
        await delay(180, undefined, { signal });
        tab = (await inspect()).environment.tabs.find(tab => tab.target === target);
      }
      if (!tab || (profile && (tab.profile !== profile || tab.owned !== true))) throw new Error("unconfirmed");
      if (tab.url === null && tab.pending === true && tab.owned === true) {
        return { content: [{ type: "text", text: JSON.stringify({ opened: true, target, pending: true, ...(tab.status ? { status: tab.status } : {}) }) }], details: {} };
      }
      const destination = tab.url && URL.parse(tab.url);
      if ((profile || result.execution === "executed") && (!destination || !["http:", "https:"].includes(destination.protocol))) {
        throw new Error("unconfirmed");
      }
      // Session URLs are origins, not page contents or full redirect chains.
      const redirected = destination && destination.origin !== url.origin;
      return { content: [{ type: "text", text: JSON.stringify({
        opened: true, target,
        ...(tab.pending === true ? { pending: true } : {}),
        ...(tab.pending === true && tab.status ? { status: tab.status } : {}),
        ...(redirected ? { redirected: true } : {}),
      }) }], details: {} };
    },
  };
}
