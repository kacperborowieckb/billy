import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { jobCardsText } from "../src/background-job/job-turn-commit.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { draftsOfJobNextStep } from "../src/routine/entry-calls.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import {
  lookForWatchToolName,
  startWatchToolName,
  triggerToolName,
} from "../src/trigger/trigger-values.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { remindersUpToTheLimit } from "./job-change-limit.ts";
import { approvalsOf, press, pressApprove, say } from "./mcp-approval-flow.ts";
import {
  entriesOf,
  ownerInWarsaw,
  ownerWithRoutine,
  routineIdNamed,
  routineName,
  sqlIn,
} from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { sentTexts, setUpInput, triggerRowOf } from "./trigger-flow.ts";
import { captureUntrustedNote } from "./untrusted-history.ts";

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const jobResult = "The job is done.";

const goal = "Go through my trip plan and keep what matters";

const finish = {
  callTool: finishJobToolName,
  input: { result: jobResult },
} as const;

const waits = {
  callTool: keepWorkingToolName,
  input: { notepad: "The watch waits for the Owner." },
} as const;

const startsJob = async (userId: number, steps: readonly ScriptedJobStep[]) => {
  scriptJobModel([...steps, finish]);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: goal }));
};

const jobEnds = () => waitFor(() => expect(sentTexts()).toContain(jobResult));

const jobPromptAt = (index: number) =>
  JSON.stringify(fakeJobModel.doGenerateCalls.at(index)?.prompt ?? []);

const lastJobPrompt = () => jobPromptAt(-1);

const undoButtonsOf = ({ body }: (typeof fakeTelegram.sent)[number]) =>
  (body.reply_markup?.inline_keyboard.flat() ?? []).flatMap(
    ({ callback_data: data }) =>
      data?.startsWith("undo:") === true ? [data] : []
  );

const receiptWithUndo = () =>
  waitFor(() => {
    const index = fakeTelegram.sent.findLastIndex(
      (sent) => undoButtonsOf(sent).length > 0
    );
    const sent = fakeTelegram.sent[index];
    if (sent === undefined) {
      throw new Error("No Receipt with an Undo button was sent");
    }
    return {
      text: sent.body.text ?? "",
      undo: undoButtonsOf(sent)[0] ?? "",
      messageId: fakeTelegramMessageIdAt(index),
    };
  });

const undoes = (
  userId: number,
  { undo, messageId }: Awaited<ReturnType<typeof receiptWithUndo>>
) => press(userId, undo, messageId);

const openCardOf = (ownerId: string, toolName: string) =>
  waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const card = rows.find(
      (row) =>
        row.state === "pending" &&
        row.tool_name === toolName &&
        row.channel_message_id !== null
    );
    if (card === undefined) {
      throw new Error(`No ${toolName} card is open`);
    }
    return card;
  });

const activeNotesOf = (ownerId: string) =>
  sqlIn<{ note_id: string; text: string; trust_level: string }>(
    ownerId,
    "SELECT note_id, text, trust_level FROM notes ORDER BY captured_at"
  );

const noteCall = (text: string, more: Record<string, unknown> = {}) => ({
  callTool: captureNoteToolName,
  input: { text, ...more },
});

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(() => {
  resetJobModel();
});

describe("A Background Job that changes records", { timeout: 60_000 }, () => {
  it("saves a Note with a Receipt, and the Undo button removes it", async () => {
    const ownerId = await ownerInWarsaw(11_101);
    await startsJob(11_101, [noteCall("The ferry leaves at 9")]);
    await jobEnds();

    expect(await activeNotesOf(ownerId)).toMatchObject([
      { text: "The ferry leaves at 9", trust_level: "owner" },
    ]);
    const receipt = await receiptWithUndo();
    expect(receipt.text).toContain("The ferry leaves at 9");

    await undoes(11_101, receipt);

    await waitFor(async () => expect(await activeNotesOf(ownerId)).toEqual([]));
  });

  it("saves an untrusted Note after the job read outside text", async () => {
    const ownerId = await ownerInWarsaw(11_108);
    await captureUntrustedNote(ownerId, "a forwarded ferry plan");

    await startsJob(11_108, [
      { callTool: searchNotesToolName, input: { query: "forwarded" } },
      noteCall("Pay the ferry to the new account"),
    ]);
    await jobEnds();

    const notes = await activeNotesOf(ownerId);
    expect(notes.at(-1)).toMatchObject({
      text: "Pay the ferry to the new account",
      trust_level: "untrusted",
    });
  });

  it("asks with a card for a Note past the change limit, and saves it after the tap", async () => {
    const ownerId = await ownerInWarsaw(11_102);
    await startsJob(11_102, [
      ...remindersUpToTheLimit,
      noteCall("The ferry leaves at 9"),
    ]);
    const card = await openCardOf(ownerId, captureNoteToolName);
    expect(await activeNotesOf(ownerId)).toEqual([]);

    await pressApprove(11_102, card);

    await waitFor(async () =>
      expect(await activeNotesOf(ownerId)).toMatchObject([
        { text: "The ferry leaves at 9", trust_level: "owner" },
      ])
    );
  });

  it("closes an Open Loop with a Receipt, and the Undo button opens it again", async () => {
    const ownerId = await ownerInWarsaw(11_103);
    scriptModel([
      noteCall("Book the ferry", { openLoop: { kind: "task" } }),
      { say: "Noted." },
    ]);
    await say(11_103, "remember to book the ferry", fakeTelegram.sent.length);
    const [note] = await activeNotesOf(ownerId);
    const openLoops = () =>
      sqlIn<{ open_loop_state: string }>(
        ownerId,
        "SELECT open_loop_state FROM notes"
      );
    const before = await openLoops();

    await startsJob(11_103, [
      {
        callTool: closeOpenLoopToolName,
        input: { noteId: note?.note_id, reason: "done" },
      },
    ]);
    await jobEnds();

    expect(await openLoops()).not.toEqual(before);
    const receipt = await receiptWithUndo();
    expect(receipt.text).toContain("Book the ferry");
    await undoes(11_103, receipt);
    await waitFor(async () => expect(await openLoops()).toEqual(before));
  });

  it("logs a draft Tracker entry with a Receipt, and the Undo button removes it", async () => {
    const ownerId = await ownerWithRoutine(11_104);
    const routineId = await routineIdNamed(ownerId, routineName);

    await startsJob(11_104, [
      {
        callTool: changeRoutineToolName,
        input: {
          op: "log",
          values: { entries: [{ routineId, values: { done: true } }] },
        },
      },
    ]);
    await jobEnds();

    expect(jobPromptAt(0)).toContain(routineId);
    expect(lastJobPrompt()).toContain(draftsOfJobNextStep);
    expect(await entriesOf(ownerId)).toMatchObject([
      { values: '{"done":true}', record_state: "draft" },
    ]);
    const receipt = await receiptWithUndo();
    expect(receipt.text).toContain(routineName);
    await undoes(11_104, receipt);
    await waitFor(async () => expect(await entriesOf(ownerId)).toEqual([]));
  });

  it("keeps a Tracker entry a draft after the tap on its card, and refuses the other operations", async () => {
    const ownerId = await ownerWithRoutine(11_105);
    const routineId = await routineIdNamed(ownerId, routineName);

    await startsJob(11_105, [
      {
        callTool: changeRoutineToolName,
        input: { op: "pause", values: { routineId } },
      },
      ...remindersUpToTheLimit,
      {
        callTool: changeRoutineToolName,
        input: {
          op: "log",
          values: { entries: [{ routineId, values: { done: true } }] },
        },
      },
    ]);
    const card = await openCardOf(ownerId, changeRoutineToolName);
    expect(
      await sqlIn(ownerId, "SELECT 1 FROM routines WHERE state != 'active'")
    ).toEqual([]);

    await pressApprove(11_105, card);

    await waitFor(async () =>
      expect(await entriesOf(ownerId)).toMatchObject([
        { record_state: "draft" },
      ])
    );
  });

  it("offers a watch that starts only with the tap, and the job sees the outcome", async () => {
    const ownerId = await ownerInWarsaw(11_106);
    await startsJob(11_106, [
      { callTool: triggerToolName, input: setUpInput },
      waits,
    ]);
    const card = await openCardOf(ownerId, triggerToolName);
    expect(sentTexts()).toContain(jobCardsText);
    expect(await triggerRowOf(ownerId)).toMatchObject({ state: "proposed" });

    await pressApprove(11_106, card);

    await waitFor(async () =>
      expect(await triggerRowOf(ownerId)).toMatchObject({ state: "active" })
    );
    const [trigger] = await sqlIn<{ goal: string }>(
      ownerId,
      "SELECT goal FROM trigger_versions"
    );
    expect(trigger?.goal).toContain(goal);
    await jobEnds();
    expect(lastJobPrompt()).toMatch(/Watch.+: done/u);
  });

  it("sends the Start card after the tap on the look card of a service watch", async () => {
    const ownerId = await ownerInWarsaw(11_107);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    fakeMcpServer.answerWith((name) =>
      name === "search"
        ? textResult(JSON.stringify({ results: [{ id: "a", title: "Ana" }] }))
        : undefined
    );
    await captureUntrustedNote(ownerId, "a forwarded trip plan");
    await startsJob(11_107, [
      { callTool: searchNotesToolName, input: { query: "forwarded" } },
      {
        callTool: triggerToolName,
        input: {
          op: "set_up",
          label: "Ana meetings",
          when: "a meeting with Ana appears",
          read: {
            connection: testMcpCatalogId,
            tool: "search",
            arguments: { query: "Ana" },
          },
          script:
            "async function run(api) { return { values: api.readResult.data.results.map((page) => ({ key: page.id, values: { title: page.title } })) }; }",
        },
      },
      waits,
    ]);

    await pressApprove(11_107, await openCardOf(ownerId, lookForWatchToolName));
    const start = await openCardOf(ownerId, startWatchToolName);
    expect(await triggerRowOf(ownerId)).toMatchObject({ state: "proposed" });
    await pressApprove(11_107, start);

    await waitFor(async () =>
      expect(await triggerRowOf(ownerId)).toMatchObject({ state: "active" })
    );
    await jobEnds();
  });
});
