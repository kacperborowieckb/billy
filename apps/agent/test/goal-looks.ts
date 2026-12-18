import { env } from "cloudflare:test";

import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { daysLaterStatements } from "../look-steps/days-later.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import { scriptLook } from "./fake-look-model.ts";
import type { ScriptedLookStep } from "./fake-look-model.ts";
import { fakeTelegram, fakeTelegramMessageIdAt, scriptModel } from "./fakes.ts";
import {
  execute,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import {
  briefEnds,
  fireDue,
  makeDue,
  ownerWithBrief,
  says,
} from "./nights-and-briefs.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

export const goal = "run a marathon";

export const notes = {
  why: "It is good for you.",
  doneWhen: "You did it once.",
  nextStep: "Pick a first day.",
  billyCan: "Remind you.",
};

export const ownNotes = {
  why: "it keeps me fit",
  doneWhen: "I finish one race",
  nextStep: "buy running shoes",
  billyCan: "remind me on Sundays",
};

export const startGoal = (words: string) => [
  {
    callTool: goalPlanToolName,
    input: { op: "start", goal: words, ...notes },
  },
  { say: "Nice goal." },
];

export const otherTopic = { answer: { topic: "other" } };

export const picks = (news: readonly string[] = ["n1"], picked = "g1") => ({
  answer: { goal: picked, news },
});

export const brings = (text: string, extra: Record<string, unknown> = {}) => ({
  answer: {
    outcome: "result",
    text,
    result: `The finished thing: ${text}`,
    urgent: true,
    ...extra,
  },
});

export const ownerWithGoal = async (userId: number, words = goal) => {
  const ownerId = await ownerWithBrief(userId);
  await says(userId, `I want to ${words}`, startGoal(words));
  await briefEnds(ownerId);
  return ownerId;
};

type LookRow = Record<"event_id" | "result", string>;

export const looksOf = (ownerId: string) =>
  rowsOf<LookRow>(
    ownerId,
    "SELECT event_id, result FROM quiet_looks ORDER BY started_at, rowid"
  );

export const resultsOf = async (ownerId: string) => {
  const looks = await looksOf(ownerId);
  return looks.map(({ result }) => result);
};

export const look = async (
  ownerId: string,
  slot: "first" | "second" | "third",
  steps: readonly ScriptedLookStep[] = []
) => {
  await briefEnds(ownerId);
  scriptLook(steps);
  await makeDue(ownerId, `action = 'quiet_look' AND text = '${slot}'`);
  await fireDue(ownerId);
  await briefEnds(ownerId);
};

export const daysPass = (ownerId: string, days: number) =>
  execute(ownerId, daysLaterStatements(days));

export const changesGoal = (ownerId: string) =>
  execute(ownerId, ["UPDATE goal_plans SET version = version + 1"]);

export const lastSent = () => {
  const index = fakeTelegram.sent.length - 1;
  const body = fakeTelegram.sent[index]?.body;
  return {
    text: body?.text ?? "",
    buttons: body?.reply_markup?.inline_keyboard.flat() ?? [],
    messageId: fakeTelegramMessageIdAt(index),
  };
};

export const labelsOfLast = () => lastSent().buttons.map(({ text }) => text);

export const taps = async (
  userId: number,
  ownerId: string,
  {
    label,
    on = lastSent(),
  }: { label: string; on?: ReturnType<typeof lastSent> }
) => {
  const { buttons, messageId } = on;
  const button =
    buttons.find(({ text }) => text === label) ??
    buttons.find(({ text }) => text.startsWith(label));
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      messageId,
      data: button?.callback_data ?? "",
    })
  );
  await briefEnds(ownerId);
};

export const planRow = async (ownerId: string) => {
  const [plan] = await rowsOf<{
    goal_plan_id: string;
    state: string;
    web_search: string | null;
    next_step: string;
  }>(
    ownerId,
    "SELECT goal_plan_id, state, web_search, next_step FROM goal_plans"
  );
  return plan;
};

export const connectCalendar = (ownerId: string) =>
  env.MCP_HUB.getByName(ownerId).addConnection(
    calendarCatalogEntry.catalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );

export const forgetsGoal = async (userId: number, ownerId: string) => {
  const plan = await planRow(ownerId);
  const goalPlanId = plan?.goal_plan_id ?? "";
  const sent = fakeTelegram.sent.length;
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds: [], profileEntryIds: [], goalPlanIds: [goalPlanId] },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "Forget it" }));
  await waitForReplies(sent + 2);
  const [approval] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
  );
  const preview = fakeTelegram.sent.at(-1)?.body.text ?? "";
  await tapApprove(userId, {
    pendingApprovalId: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  });
  await briefEnds(ownerId);
  return { goalPlanId, preview };
};
