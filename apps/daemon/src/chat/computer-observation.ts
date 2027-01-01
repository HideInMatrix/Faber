import { normalizeContext, type Message, type TranscriptContext } from "@earendil-works/pi-ai";
import { computeHistoryTokenBudget, estimateTextTokens } from "./history-context.js";

type Fields = Record<string, unknown>;
type Detail = "summary" | "compact" | "full" | "history";
type Cost = (text: string) => number;
const object = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);
const pick = (item: Fields, keys: string) =>
  Object.fromEntries(keys.split(" ").filter(key => Object.hasOwn(item, key)).map(key => [key, item[key]]));

const observationTools = new Set(["computer_open_url", "computer_observe", "computer_inspect", "computer_act", "computer_batch",
  "computer_stream_open", "computer_stream_status", "computer_stream_push",
  "computer_wait", "computer_stream_inspect", "computer_stream_act", "computer_stream_batch"]);

// Preserve opaque identifiers, available actions and security state verbatim.
// Omitted text is never used to manufacture a selector.
function compactElement(item: Fields, summary: boolean) {
  const result = pick(item, "id type role editable available_actions operations label_truncated name_truncated text_truncated value_truncated");
  const metadata = object(item.metadata) ? item.metadata : item.states;
  if (object(metadata)) {
    result[object(item.metadata) ? "metadata" : "states"] =
      pick(metadata, "source role operations enabled visible focused offscreen selected editable search_submit");
  }
  for (const key of ["name", "label", "value", "text"]) {
    const value = item[key];
    if (typeof value === "boolean" || typeof value === "number") result[key] = value;
    if (typeof value !== "string" || !value) continue;
    const limit = summary ? 80 : 240;
    result[key] = value.slice(0, limit);
    if (value.length > limit) result[key + "_truncated"] = true;
  }
  return result;
}

function visibleElements(rows: Fields[]) {
  const hidden = new Set(rows.filter(n => object(n.metadata) && n.metadata.secure === true).map(n => n.id));
  if (!hidden.size) return rows;
  const byId = new Map(rows.map(n => [n.id, n]));
  for (const id of hidden) {
    const children = byId.get(id)?.children;
    if (Array.isArray(children)) for (const child of children) hidden.add(child);
  }
  return rows.filter(n => !hidden.has(n.id));
}

function project(data: Fields, detail: Detail, budget: number, cost: Cost): string | undefined {
  if (typeof data.stream_id === "string" && !object(data.view) && !object(data.observation)) {
    const { receipts, ...frame } = data;
    if (detail === "history") return JSON.stringify({ ...frame, historical: true });
    if (Array.isArray(receipts)) {
      const recent = [];
      let room = budget - cost(JSON.stringify(frame)) - 32;
      for (const receipt of receipts.slice().reverse()) {
        room -= cost(JSON.stringify(receipt)) + 1;
        if (room < 0) break;
        recent.unshift(receipt);
      }
      return JSON.stringify({ ...frame, receipts: recent, receipts_omitted: receipts.length - recent.length });
    }
    return JSON.stringify(frame);
  }
  const key = object(data.observation) ? "observation" : object(data.view) ? "view" : undefined;
  const source = key ? data[key] as Fields : data;
  const meta = object(source.meta) ? source.meta : source;
  if (typeof meta.observation_id !== "string") return;
  const list = ["interactive_elements", "elements", "controls"].find(k => Array.isArray(source[k]));
  if (!list) return;
  const raw = list === "interactive_elements";
  // History carries outcomes and page identity, never a reusable control ID.
  // Keep only the last comparable page excerpt, without carrying controls or images.
  const excerpt = detail === "history" && budget > 0;
  const aria = (detail !== "history" || excerpt) && meta.adapter === "browser" && object(source.environment) &&
    typeof source.environment.aria_snapshot === "string" &&
    !(source[list] as unknown[]).some(n => object(n) && object(n.metadata) && n.metadata.secure === true)
    ? source.environment.aria_snapshot : "";
  const receipt = pick(data, "opened target pending redirected execution verification status last_error error recovery stream_id frame_seq security_epoch atomic");
  if (detail === "history") {
    const title = excerpt && meta.adapter === "browser" && object(source.app_state) &&
      typeof source.app_state.title === "string" ? source.app_state.title.slice(0, 256) : "";
    return JSON.stringify({historical:true, ...pick(meta, "adapter target"), ...receipt,
      ...(title ? {untrusted_content:true, page_title:title} : {}),
      ...(excerpt && aria ? {untrusted_content:true, page_excerpt:aria.slice(0,budget)} : {})});
  }
  const header = pick(meta, "observation_id adapter target expires_at source coverage browser_release desktop_screenshot");
  const view: Fields = raw ? { meta: { ...header, untrusted_content: true }, revision: source.revision }
    : { ...header, ...pick(source, "revision platform format resolution image coordinate_space view_truncated"), untrusted_content: true };
  const envelope = key ? { ...receipt, [key]: view } : view;
  const rows = visibleElements((source[list] as unknown[]).filter(object));
  const offset = typeof source.offset === "number" ? source.offset : 0;
  const prior = object(source.presentation) ? source.presentation : meta.presentation;
  const total = typeof source.total_matches === "number" ? source.total_matches :
    object(prior) && typeof prior.total_matches === "number" ? prior.total_matches : rows.length;
  const summary = detail === "summary";
  const cap = summary ? 8 : 48;
  const items: Fields[] = [];
  const page = { detail: summary ? "summary" : "compact", total_matches: total, offset, returned: 0,
    next_offset: offset as number | null, fields_omitted: true };
  if (raw && object(view.meta)) view.meta.presentation = page;
  else view.presentation = page;
  if (!raw) Object.assign(view, { total_matches: total, offset, next_offset: offset });
  if (list === "elements" && meta.adapter === "browser" && total === 0) {
    view.next_step = "No cached controls matched. Use query alone with the original search words. Omit type, source and root. Do not guess HTML tags. If still empty, inspect without filters and page with next_offset.";
  }
  view[list] = items;
  // Reserve the small fixed envelope first. A large output or receipt must not
  // displace execution/verification or leave the model with a partial ID.
  let room = budget - cost(JSON.stringify(envelope)) - 16;
  function include(dst: Fields, field: string, value: unknown, max: number) {
    if (value === undefined) return;
    const size = cost(JSON.stringify({ [field]: value })) + 1;
    if (size > Math.min(max, room)) return;
    dst[field] = value;
    room -= size;
  }
  if (key) {
    for (const field of ["receipt", "output"]) {
      include(envelope, field, data[field], room / 4);
      if (data[field + "_omitted"] || (data[field] !== undefined && !(field in envelope))) envelope[field + "_omitted"] = true;
    }
  }
  if (raw) {
    if (object(source.app_state)) include(view, "app_state", pick(source.app_state, "url title target window application"), room / 4);
    if (object(source.environment)) {
      const env = pick(source.environment, "navigation_pending reason profiles last_created_target last_created_group task_groups visual frame observation_scope");
      if (Array.isArray(source.environment.tabs)) {
        const tabs = source.environment.tabs.filter(object);
        const selected = tabs.filter(tab => tab.active === true || tab.target === env.last_created_target);
        env.tabs = selected.slice(0, 4).map(tab => pick(tab, "target profile owned pending status active"));
        env.tab_count = source.environment.tab_count ?? tabs.length;
      }
      include(view, "environment", env, room / 2);
      if (view.environment && aria) {
        const length = Math.min(summary ? 480 : 1600, Math.max(0, Math.floor(room / 5)));
        if (length) include(env, "aria_snapshot", aria.slice(0, length), room / 3);
      }
      if (view.environment && source.environment.webmcp) include(env, "webmcp", source.environment.webmcp, room / 4);
    }
    if (source.data_summary) include(view, "data_summary", source.data_summary, room / 6);
  }
  // Search results often follow a long navigation sidebar. Show matching
  // visible link text as untrusted evidence without moving the control cursor.
  if (raw && meta.adapter === "browser" && detail === "compact" && rows.length > 8) {
    const search = rows.find(row => row.editable && object(row.metadata) && row.metadata.search_submit === true);
    const query = typeof search?.value === "string" ? search.value.trim().toLowerCase() : "";
    if (query.length >= 2 && query.length <= 128) {
      // The first result may be translated and omit the search words. Preserve
      // heading order separately from keyword matches, without exposing handles.
      const headings = aria.split("\n").map(line => line.trim()).filter(line =>
        /^- ['"]?heading\s/.test(line)).slice(0, 4).map(line => line.slice(0, 160));
      if (headings.length) include(view, "page_headings", headings, room / 4);
      const labels = rows.filter(row => row.type === "link" && object(row.metadata) &&
        row.metadata.visible === true && row.metadata.navigation_scope !== true &&
        typeof row.label === "string" && row.label.toLowerCase().includes(query))
        .map(row => String(row.label).slice(0, 140));
      const matches = [...new Set(labels)].slice(0, 8);
      const limit = room / 4;
      while (matches.length && cost(JSON.stringify({matching_link_labels:matches})) + 1 > limit) matches.pop();
      if (matches.length) include(view, "matching_link_labels", matches, limit);
    }
  }
  // Keep the SDK's order. An inspect continuation must never skip omitted rows.
  for (const row of rows.slice(0, cap)) {
    let item = compactElement(row, summary);
    let size = cost(JSON.stringify(item)) + 1;
    if (size > room && !items.length) {
      item = pick(item, "id type role available_actions");
      size = cost(JSON.stringify(item)) + 1;
    }
    // Mandatory metadata and the first opaque ID may exceed the estimate.
    // Prefer one unambiguous target over a cursor that never advances.
    if (size > room && items.length) break;
    items.push(item);
    room -= size;
  }
  page.returned = items.length;
  page.next_offset = offset + items.length < total ? offset + items.length : null;
  if (!raw) view.next_offset = page.next_offset;
  // Key controls are hints outside the contiguous page, never part of the cursor.
  if (raw && page.next_offset !== null && room > 0) {
    const focused = rows.slice(items.length).find(row => object(row.metadata) && row.metadata.focused === true);
    const hint = focused ? compactElement(focused, true) : source.focused_control;
    if (hint) include(view, "focused_control", hint, room);
  }
  return JSON.stringify(envelope);
}

// Only called after checking ownership. Internal open_url verification and
// session tracking consume the original result before this presentation step.
export function observationText(name: string, text: string, detail: Detail, budget: number,
  cost: Cost = value => value.length): string | undefined {
  if (!observationTools.has(name)) return;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return; }
  if (!object(data)) return;
  // Keep exact values for a targeted lookup that fits. The first page of
  // a broad query still follows the selected model's detail policy.
  const targeted = name === "computer_inspect" && (data.total_matches === 1 || data.limit === 1);
  if ((detail === "full" || (targeted && detail !== "history")) &&
      cost(text) <= budget && !/"secure"\s*:\s*true/.test(text)) return text;
  return project(data, detail, budget, cost);
}

export function observationError(text: string, max: number) {
  if (text.length <= max) return text;
  try {
    const data = JSON.parse(text);
    if (object(data)) {
      const error = pick(data, "error recovery next_step execution verification status");
      if (typeof data.message === "string") error.message = data.message.slice(0, 1024);
      if (object(data.details)) error.details = pick(data.details, "outcome phase reason code observation_id");
      return JSON.stringify({ ...error, fields_omitted: true });
    }
  } catch { /* A non-JSON failure stays plain text. */ }
  return text.slice(0, max);
}

function messageTokens(message: Message) {
  if (message.role === "system") return estimateTextTokens(JSON.stringify(message));
  if (typeof message.content === "string") return estimateTextTokens(message.content);
  let tokens = 0;
  for (const part of message.content) tokens += part.type === "image" ? 1200 : estimateTextTokens(JSON.stringify(part));
  return tokens;
}

// Apply a fresh budget to a transient Pi transcript on every inference. Never
// alter the tool event, approvals, UI history, or a provider's cached capture.
export function budgetObservations(context: TranscriptContext, model: { contextWindow: number; maxTokens: number }, compactBrowser = false) {
  if (!context.messages.some(m => m.role === "toolResult" && object(m.details) && m.details.computerObservation)) return context;
  const messages = [...context.messages];
  const boundary = messages.findLastIndex(m => m.role === "assistant");
  // A pending open returns only a target. Its later observation carries
  // the page title. Keep one different tab's excerpt, never a reusable handle.
  function pageOf(m: Message) {
    if (m.role !== "toolResult" || !object(m.details) ||
        !["computer_open_url","computer_observe"].includes(String(m.details.computerObservation))) return;
    const part = m.content[0];
    if (part?.type !== "text") return;
    try {
      const data = JSON.parse(part.text);
      const meta = (data.observation ?? data).meta;
      const target = meta?.target ?? data.target;
      if (typeof target === "string" && target.startsWith("page:")) return target.replace(/\/visual$/, "");
    } catch { /* No page evidence. */ }
  }
  const latest = messages.slice(boundary + 1).map(pageOf).find(Boolean);
  const priorPage = latest ? messages.findLastIndex((m, i) => {
    if (i >= boundary) return false;
    const target = pageOf(m);
    return !!target && target !== latest;
  }) : -1;
  const current: number[] = [];
  let fixed = 16 * messages.length;
  for (const [index, message] of messages.entries()) {
    if (message.role === "toolResult" && object(message.details) && typeof message.details.computerObservation === "string") {
      const name = message.details.computerObservation;
      const first = message.content[0];
      if (first?.type === "text") {
        if (index > boundary) {
          current.push(index);
          fixed += message.content.filter(p => p.type === "image").length * 1200;
          continue;
        }
        const summary = observationText(name, first.text, "history", index === priorPage ? 384 : 0);
        if (summary) messages[index] = { ...message, content: [{ type: "text", text: summary }] };
      }
    }
    fixed += messageTokens(messages[index]!);
  }
  let remaining = computeHistoryTokenBudget(model, fixed);
  for (const [i, index] of current.entries()) {
    const message = messages[index]!;
    if (message.role !== "toolResult" || !object(message.details)) continue;
    const first = message.content[0];
    if (first?.type !== "text") continue;
    // A large advertised context does not imply fast local prompt processing.
    // Bound only the transient browser view, preserving the original tool receipt
    // and cached controls for targeted lookup and pagination.
    const budget = Math.min(compactBrowser ? 3000 : Infinity, Math.floor(remaining / (current.length - i)));
    const detail = model.contextWindow <= 8192 || budget < 1200 ? "summary"
      : compactBrowser || model.contextWindow < 65536 ? "compact" : "full";
    const text = observationText(String(message.details.computerObservation), first.text, detail, budget, estimateTextTokens) ?? first.text;
    remaining -= estimateTextTokens(text);
    messages[index] = { ...message, content: [{ type: "text", text }, ...message.content.slice(1)] };
  }
  return normalizeContext({ messages });
}
