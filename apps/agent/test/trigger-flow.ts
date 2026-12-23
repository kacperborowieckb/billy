import { runInDurableObject } from "cloudflare:test";
import { expect, vi } from "vitest";

import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { fakeTelegram, scriptModel } from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import { sqlIn } from "./routine-flow.ts";

export const multiTurnTimeout = { timeout: 30_000 };

export const invoiceScript = `
async function run(api) {
  const notes = await api.notes({ search: "invoice" });
  return { values: notes.map((note) => ({ key: note.text, values: { note: note.text } })) };
}`;

export const setUpInput: {
  op: string;
  label: string;
  when: string;
  sources: Record<string, unknown>;
  script: string;
} = {
  op: "set_up",
  label: "Invoices",
  when: "a new invoice note arrives",
  sources: { notes: true },
  script: invoiceScript,
};

export const ringAlarm = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.fireDueSchedules();
  });

export const capture = async (
  userId: number,
  text: string,
  after: readonly string[]
) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([
    { callTool: captureNoteToolName, input: { text } },
    { say: "Noted." },
    ...after.map((reply) => ({ say: reply })),
  ]);
  await say(userId, `note: ${text}`, sentBefore);
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThanOrEqual(
      sentBefore + 1 + after.length
    )
  );
};

export const watchRequest = "tell me when a new invoice note arrives";

export const askForWatch = async (
  userId: number,
  input = setUpInput,
  request = watchRequest
) => {
  scriptModel([
    { callTool: triggerToolName, input },
    { say: "Tap Start to watch." },
  ]);
  await say(userId, request, fakeTelegram.sent.length);
};

export const pendingCardOf = (ownerId: string) =>
  vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const card = rows.find(
      (row) => row.state === "pending" && row.channel_message_id !== null
    );
    expect(card).toBeDefined();
    return card as NonNullable<typeof card>;
  });

export const approveWatch = async (userId: number, ownerId: string) => {
  const card = await pendingCardOf(ownerId);
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([{ say: "I watch it now." }]);
  await pressApprove(userId, card);
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
  );
};

export const startWatch = async (
  userId: number,
  ownerId: string,
  input = setUpInput
) => {
  await askForWatch(userId, input);
  await approveWatch(userId, ownerId);
};

export const triggerRowOf = async (ownerId: string) => {
  const [row] = await sqlIn<{
    state: string;
    next_poll_at: string | null;
    last_checked_at: string | null;
    last_failure: string | null;
  }>(
    ownerId,
    "SELECT state, next_poll_at, last_checked_at, last_failure FROM triggers"
  );
  return row;
};

export const sentTexts = () =>
  fakeTelegram.sent.map(({ body }) => body.text ?? "");
