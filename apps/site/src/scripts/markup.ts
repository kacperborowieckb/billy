// The pieces of a chat message, as HTML, drawn after the iOS app
// (apps/mobile/src/chat and src/lab): the set card under a Billy message with
// its action buttons, the Brief, Open Loops, the Receipt, a metric tile and
// the Approval card (styled in src/styles/chat.css). Safe to import where
// there is no window (the DOM helpers at the end touch the document only
// when called).
import { symbol } from "./symbols";
import type { SymbolName } from "./symbols";

export type SetKind = "reminder" | "note" | "schedule" | "sent";

export interface SetAction {
  label: string;
  outcome?: string;
  primary?: boolean;
}

export interface SetItem {
  kind: SetKind;
  detail: string;
  canUndo?: boolean;
  actions?: readonly SetAction[];
}

export interface Message {
  text: string;
  item?: SetItem;
  rich?: string;
}

export interface Approval {
  summary: string;
  status: string;
}

export interface Step {
  stamp?: string;
  you?: string;
  typing?: number;
  him?: string | Message;
  completed?: boolean;
  approval?: Approval;
  press?: string;
  tick?: number;
  open?: boolean;
  after?: number;
}

const kindSymbols: Record<SetKind, SymbolName> = {
  reminder: "bell",
  note: "note",
  schedule: "calendar",
  sent: "paperplane",
};

export const checkMark = (size = "") => symbol("check", `chat-check ${size}`);

const button = (
  label: string,
  {
    outcome = label,
    primary = false,
    mark = "",
    className = "card-button",
    tag = "span",
  }
) =>
  `<${tag}${tag === "button" ? ' type="button"' : ""} class="${className}${primary ? " is-primary" : ""}" data-press="${label}" data-outcome="${outcome}"${mark ? ` data-mark="${mark}"` : ""}>${label}</${tag}>`;

const actionsOf = (
  actions: readonly SetAction[],
  { stacked = false, tag = "span" } = {}
) =>
  `<div class="chat-actions${stacked ? " is-stacked" : ""}"><div>${actions.map((action) => button(action.label, { ...action, tag })).join("")}</div></div>`;

const setFooter = ({ kind, detail, canUndo }: SetItem) =>
  `<span class="chat-set"><span class="chat-set-status"><span class="chat-set-layer chat-set-detail">${symbol(kindSymbols[kind])}<span>${detail}</span></span><span class="chat-set-layer chat-set-result">${checkMark()}${symbol("undo")}<span data-result></span></span></span>${canUndo ? button("Undo", { outcome: "Undone", mark: "undone", className: "plain-button" }) : ""}</span>`;

export const messageOf = (him: string | Message): Message =>
  typeof him === "string" ? { text: him } : him;

export const stackOf = ({ text, item, rich }: Message, avatar = "") =>
  `<div class="chat-stack${rich ? " is-rich" : ""}"${item ? " data-choice" : ""}><div class="chat-bubble-wrap">${avatar}<div class="chat-bubble"><span class="chat-text">${text}</span>${item ? setFooter(item) : ""}</div></div>${rich ? `<div class="chat-rich">${rich}</div>` : ""}${item?.actions ? actionsOf(item.actions) : ""}</div>`;

export const typingStack = (avatar = "") =>
  `<div class="chat-stack"><div class="chat-bubble-wrap">${avatar}<div class="chat-bubble is-typing"><i></i><i></i><i></i></div></div></div>`;

export const approvalStack = ({ summary, status }: Approval, tag = "span") =>
  `<div class="chat-stack" data-choice><div class="approval"><p class="approval-head">This waits for your Approval:</p><div class="approval-body"><p>${summary}</p><p class="approval-status"><span data-result>${status}</span></p></div>${actionsOf(
    [
      { label: "Approve", outcome: status, primary: true },
      { label: "Reject", outcome: "Rejected" },
    ],
    { stacked: true, tag }
  )}</div></div>`;

export interface Loop {
  title: string;
  note?: string;
}

export const loopRow = ({ title, note }: Loop, ring: "brief" | "loops") =>
  `<div class="item-row loop loop--${ring}" data-loop><span class="item-lead"><i class="ring"></i>${checkMark()}</span><span class="item-body"><b>${title}</b>${note ? `<small>${note}</small>` : ""}</span></div>`;

const section = (title: string, trailing: string, body: string) =>
  `<div class="card-section"><p class="card-section-head"><b>${title}</b><span>${trailing}</span></p>${body}</div>`;

export interface BriefEvent {
  time: string;
  title: string;
  ask?: { from: string; time: string };
}

const eventTime = ({ time, ask }: BriefEvent) =>
  ask
    ? `<span class="time-before">${time}</span><span class="time-after">${ask.time}</span>`
    : time;

const askStrip = ({ time, ask }: BriefEvent) =>
  ask
    ? `<div class="ask"><span class="ask-text"><span class="ask-open">${ask.from} asks ${ask.time}</span><span data-result></span></span>${button("Keep", { outcome: `Kept at ${time}`, mark: "kept", className: "ask-button ask-open" })}${button("Move", { outcome: `Moved to ${ask.time}`, primary: true, className: "ask-button ask-open" })}<span class="ask-button ask-done">Undo</span></div>`
    : "";

const eventRow = (event: BriefEvent) =>
  `<div${event.ask ? " data-choice" : ""}><div class="item-row"><span class="item-lead time">${eventTime(event)}</span><span class="item-body"><b>${event.title}</b></span></div>${askStrip(event)}</div>`;

export const brief = ({
  day,
  weather,
  events,
  loops,
  quiet,
}: {
  day: string;
  weather: string;
  events: readonly BriefEvent[];
  loops: readonly Loop[];
  quiet?: string;
}) => {
  const decisions = events.filter((event) => event.ask).length;
  return `<div class="card brief"><p class="brief-day">${symbol("rain")}<b>${day}</b><span>${weather}</span></p>${events.length > 0 ? section("Today", decisions ? `${decisions} decision` : "", events.map(eventRow).join("")) : ""}${section("Open Loops", "Tap to mark done", loops.map((loop) => loopRow(loop, "brief")).join(""))}${quiet ? `<p class="card-foot">${quiet}</p>` : ""}</div>`;
};

export const loops = (items: readonly Loop[], label = "open") =>
  `<div class="card loops"><p class="card-label" data-open-count data-label="${label}">${items.length} ${label}</p>${items.map((item) => loopRow(item, "loops")).join("")}</div>`;

export const receipt = (steps: readonly (Loop & { canUndo?: boolean })[]) =>
  `<div class="card receipt" data-receipt><p class="receipt-head">${checkMark("is-large")}<b>Billy did ${steps.length} things</b>${symbol("chevronDown")}</p><div class="receipt-steps"><div>${steps
    .map(
      ({ title, note, canUndo }, index) =>
        `<div class="receipt-step" style="--delay: ${[0, 50, 110][index] ?? 110}ms"><span class="item-body"><b>${title}</b>${note ? `<small>${note}</small>` : ""}</span>${canUndo ? '<span class="plain-button">Undo</span>' : ""}</div>`
    )
    .join("")}</div></div></div>`;

const sparkline = (values: readonly number[]) => {
  const width = 120;
  const height = 36;
  const inset = 4;
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const step = (width - 2 * inset) / (values.length - 1);
  const points = values.map((value, index) => [
    inset + index * step,
    height - inset - ((value - low) / span) * (height - 2 * inset),
  ]);
  const [x, y] = points.at(-1) ?? [0, 0];
  return `<svg class="metric-line" viewBox="0 0 ${width} ${height}" aria-hidden="true"><polyline points="${points.map((point) => point.join(",")).join(" ")}"/><circle cx="${x}" cy="${y}" r="3.5"/></svg>`;
};

export const metric = ({
  name,
  value,
  delta,
  values,
}: {
  name: string;
  value: string;
  delta: string;
  values: readonly number[];
}) =>
  `<div class="card metric"><div class="metric-top"><div><p class="metric-name">${name}</p><p class="metric-value">${value}</p><p class="metric-delta">${delta}</p></div>${sparkline(values)}</div><p class="metric-periods"><span class="is-on">Week</span><span>Month</span></p></div>`;

export const plain = (html: string) => {
  const box = document.createElement("div");
  box.innerHTML = html;
  return box.textContent ?? "";
};

export const choose = (pressed: HTMLElement) => {
  const choice = pressed.closest<HTMLElement>("[data-choice]");
  if (!choice) {
    return;
  }
  const result = choice.querySelector<HTMLElement>("[data-result]");
  if (result) {
    result.textContent = pressed.dataset.outcome ?? "";
  }
  choice.classList.add("is-chosen");
  if (pressed.dataset.mark) {
    choice.classList.add(`is-${pressed.dataset.mark}`);
  }
};

export const closeLoop = (loop: Element) => {
  loop.classList.add("is-done");
  const card = loop.closest(".card");
  const count = card?.querySelector<HTMLElement>("[data-open-count]");
  if (card && count) {
    const open = card.querySelectorAll("[data-loop]:not(.is-done)").length;
    count.textContent = `${open} ${count.dataset.label ?? "open"}`;
  }
};

export const newest = <T extends Element>(root: Element, selector: string) =>
  [...root.querySelectorAll<T>(selector)].pop();
