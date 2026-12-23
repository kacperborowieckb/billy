import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { jobReceiptLead } from "../src/background-job/job-receipt.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import {
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf, rowsOf } from "./forget-test-agent.ts";
import {
  finishJob,
  firesTask,
  handsOver,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { press, say } from "./mcp-approval-flow.ts";
import { pauses, resumes } from "./own-work-flow.ts";
import {
  entriesOf,
  ownerWithRoutine,
  routineIdNamed,
  routineName,
} from "./routine-flow.ts";

const slow = { timeout: 60_000 };

const noteText = "The ferry leaves at 9";

const notesOf = (ownerId: string) =>
  rowsOf<{ text: string }>(ownerId, "SELECT text FROM notes");

const undoButtons = () =>
  fakeTelegram.sent.flatMap(({ body }, index) =>
    (body.reply_markup?.inline_keyboard.flat() ?? []).flatMap(
      ({ callback_data: data }) =>
        data?.startsWith("undo:") === true && !data.startsWith("undo:j")
          ? [{ data, messageId: fakeTelegramMessageIdAt(index) }]
          : []
    )
  );

const logsEntryOf = async (ownerId: string): Promise<ScriptedJobStep> => ({
  callTool: changeRoutineToolName,
  input: {
    op: "log",
    values: {
      entries: [
        {
          routineId: await routineIdNamed(ownerId, routineName),
          values: { done: true },
        },
      ],
    },
  },
});

const changesOf = async (ownerId: string): Promise<ScriptedJobStep[]> => [
  { callTool: captureNoteToolName, input: { text: noteText } },
  await logsEntryOf(ownerId),
];

const receipts = () =>
  sentTexts().filter((sent) => sent.includes(jobReceiptLead));

const jobPromptAt = (index: number) =>
  JSON.stringify(fakeJobModel.doGenerateCalls.at(index)?.prompt ?? []);

const loggedOnceWithUndo = async (ownerId: string) => {
  expect(await entriesOf(ownerId)).toMatchObject([{ record_state: "draft" }]);
  await waitFor(() => expect(receipts()).toHaveLength(1));
  expect(receipts()[0]).toContain(routineName);
};

const pressesEachUndo = (userId: number) =>
  Promise.all(
    undoButtons().map(({ data, messageId }) => press(userId, data, messageId))
  );

const changedOnceWithUndo = async (userId: number, ownerId: string) => {
  expect(jobPromptAt(-1)).toContain(noteText);
  expect(await notesOf(ownerId)).toEqual([{ text: noteText }]);
  await loggedOnceWithUndo(ownerId);
  expect(receipts()[0]).toContain(noteText);

  await pressesEachUndo(userId);
  await waitFor(async () => expect(await notesOf(ownerId)).toEqual([]));
  await waitFor(async () => expect(await entriesOf(ownerId)).toEqual([]));
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

describe("A job step that runs again", slow, () => {
  it("after it ended with no ending call keeps its changes and its Receipt", async () => {
    const userId = 1_114_301;
    const ownerId = await ownerWithRoutine(userId);
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    scriptJobModel([
      ...(await changesOf(ownerId)),
      { say: "I am done." },
      { say: "I am done." },
      finishJob("All is kept."),
    ]);
    scriptModel([handsOver, { say: "I am on it." }]);
    await say(userId, "Keep my trip", fakeTelegram.sent.length);
    await waitFor(() => expect(sentTexts()).toContain("All is kept."));

    await changedOnceWithUndo(userId, ownerId);
  });

  it("after a restart of the Personal Agent keeps its changes and gets their Receipt", async () => {
    const userId = 1_114_302;
    const ownerId = await ownerWithRoutine(userId);
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const { promise, resolve } = Promise.withResolvers<undefined>();
    scriptJobModel([
      ...(await changesOf(ownerId)),
      { waitsFor: promise },
      finishJob("Lost with the restart."),
      finishJob("All is kept."),
    ]);
    scriptModel([handsOver, { say: "I am on it." }]);
    await say(userId, "Keep my trip", fakeTelegram.sent.length);
    await waitFor(() => expect(fakeJobModel.doGenerateCalls).toHaveLength(3));

    await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.abort("deploy")
    ).catch(() => "restarted");
    resolve(undefined);
    await waitFor(() => expect(sentTexts()).toContain("All is kept."));

    await changedOnceWithUndo(userId, ownerId);
  });

  it("after the pause of own work goes on after its last change", async () => {
    const userId = 1_114_303;
    const ownerId = await ownerWithRoutine(userId);
    const { promise, resolve } = Promise.withResolvers<undefined>();
    scriptJobModel([
      await logsEntryOf(ownerId),
      { waitsFor: promise },
      await logsEntryOf(ownerId),
    ]);
    scriptModel([handsOver]);
    await firesTask(ownerId, "Keep my trip");
    await waitFor(() => expect(fakeJobModel.doGenerateCalls).toHaveLength(2));

    await pauses(userId);
    resolve(undefined);
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT kind FROM background_job_messages")
      ).toEqual([{ kind: "receipt" }])
    );
    scriptJobModel([finishJob("All is kept.")]);
    await resumes(userId);
    await waitFor(() => expect(sentTexts()).toContain("All is kept."));

    expect(jobPromptAt(-1)).toContain('"recordState":"draft"');
    await loggedOnceWithUndo(ownerId);
    await pressesEachUndo(userId);
    await waitFor(async () => expect(await entriesOf(ownerId)).toEqual([]));
  });
});
