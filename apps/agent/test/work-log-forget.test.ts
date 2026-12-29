import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { filesToolName } from "../src/file/file-tool-names.ts";
import { Files } from "../src/file/files.ts";
import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { workLogToolName } from "../src/work-log/work-log-tool-names.ts";
import type { WorkLogSubject } from "../src/work-log/work-log-values.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  everyStoreText,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
} from "./forget-test-agent.ts";
import {
  finishJob,
  handsOver,
  jobsOf,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  setsDueTask,
  waitFor,
} from "./job-start-flow.ts";
import { keptPhoto } from "./kept-files.ts";
import { agentOf, say } from "./mcp-approval-flow.ts";
import { approveForget, askToForget } from "./trigger-forget-flow.ts";
import {
  entriesOf,
  firesAgain,
  logs,
  runEndsOf,
  seedEntry,
} from "./work-log-flow.ts";

const slow = { timeout: 60_000 };

const secret = "Falcon lease";

const storesOfCounts = /^(?:turn_model_steps|model_usage): /u;

interface KeptRecord {
  readonly id: string;
  readonly pick: Record<string, unknown>;
  readonly read: ScriptedJobStep;
}

const keepsNote = async (ownerId: string): Promise<KeptRecord> => {
  await keepNote(ownerId, secret, "turn-note");
  const id = await noteIdOf(ownerId, secret);
  return {
    id,
    pick: { noteIds: [id] },
    read: { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
  };
};

const keepsFile = async (ownerId: string): Promise<KeptRecord> => {
  const id = await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* keepsFileEffect() {
        const files = yield* Files;
        const { fileId } = yield* files.keep(keptPhoto);
        yield* files.recordExtract(fileId, { state: "done", text: secret });
        return fileId;
      })
    )
  );
  return {
    id,
    pick: { fileIds: [id] },
    read: { callTool: filesToolName, input: { op: "read", fileId: id } },
  };
};

const keepsGoal = async (
  ownerId: string,
  userId: number
): Promise<KeptRecord> => {
  scriptModel([
    {
      callTool: goalPlanToolName,
      input: {
        op: "start",
        goal: secret,
        why: "It is good for you.",
        doneWhen: "You did it once.",
        nextStep: "Pick a day.",
        billyCan: "Remind you.",
      },
    },
    { say: "Nice goal." },
  ]);
  await say(userId, `I want to ${secret}`, fakeTelegram.sent.length);
  await execute(ownerId, ["DELETE FROM conversation_messages"]);
  const [plan] = await rowsOf<{ goal_plan_id: string }>(
    ownerId,
    "SELECT goal_plan_id FROM goal_plans"
  );
  const id = plan?.goal_plan_id ?? "";
  return {
    id,
    pick: { goalPlanIds: [id] },
    read: keepWorking(`The goal ${id} is: ${secret}`),
  };
};

const laterTask = async (ownerId: string, prompt: string) => {
  const scheduleId = await setsDueTask(ownerId, prompt, { repeats: true });
  await execute(ownerId, [
    `UPDATE schedules SET next_due_at = '2099-01-01T07:00:00.000Z' WHERE schedule_id = '${scheduleId}'`,
  ]);
  return { kind: "schedule", id: scheduleId } as const satisfies WorkLogSubject;
};

const runsJobThatWaits = async (
  ownerId: string,
  subject: WorkLogSubject,
  steps: readonly ScriptedJobStep[]
) => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  scriptModel([handsOver]);
  scriptJobModel([
    ...steps,
    { waitsFor: promise },
    finishJob(`The ${secret} ends soon.`),
  ]);
  await firesAgain(ownerId, subject.id);
  await waitFor(() =>
    expect(fakeJobModel.doGenerateCalls).toHaveLength(steps.length + 1)
  );
  return () => resolve(undefined);
};

const textsOf = async (ownerId: string) => {
  const entries = await entriesOf(ownerId);
  return entries.map(({ text }) => text);
};

const settledJobsOf = async (ownerId: string) => {
  const jobs = await jobsOf(ownerId);
  return jobs.map(({ status }) => status);
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

describe("A Forget", slow, () => {
  it.each([
    { kind: "a Note", userId: 1_113_101, keeps: keepsNote },
    { kind: "a File", userId: 1_113_102, keeps: keepsFile },
    { kind: "a goal", userId: 1_113_103, keeps: keepsGoal },
  ])(
    "of $kind removes the entries that hold it, and stops the running job that read it",
    async ({ userId, keeps }) => {
      const ownerId = await ownerWhoWrote(userId);
      const record = await keeps(ownerId, userId);
      const watched = await laterTask(ownerId, "Look at my papers");
      const other = await laterTask(ownerId, "Look for a flat");
      await seedEntry(ownerId, other, {
        kind: "found",
        text: `Paraphrase of the ${secret}`,
        recordIds: [record.id],
      });
      await seedEntry(ownerId, other, {
        kind: "done",
        text: "Looked at 10 flats",
        runId: "other-run",
      });
      const release = await runsJobThatWaits(ownerId, watched, [record.read]);
      const [job] = await jobsOf(ownerId);

      const card = await askToForget(userId, ownerId, record.pick);
      expect(card.owner_summary).toContain("1 Background Job");
      expect(card.owner_summary).toContain("Work Log");
      await approveForget(userId, card);
      release();

      await waitFor(async () =>
        expect(await settledJobsOf(ownerId)).toEqual([])
      );
      expect(await textsOf(ownerId)).toEqual(["Looked at 10 flats"]);
      expect(sentTexts().join("\n")).not.toContain("ends soon");
      const stored = await everyStoreText(ownerId);
      expect(stored.filter((row) => row.includes(secret))).toEqual([]);
      expect(
        stored.filter(
          (row) =>
            row.includes(job?.job_id ?? "no job") && !storesOfCounts.test(row)
        )
      ).toEqual([]);
    }
  );

  it("of a Note reaches an entry that a run wrote after it read an entry of the Note, and the running job that has that entry in its input", async () => {
    const userId = 1_113_104;
    const ownerId = await ownerWhoWrote(userId);
    const record = await keepsNote(ownerId);
    const subject = await laterTask(ownerId, "Look at my papers");
    const fromNote = await seedEntry(ownerId, subject, {
      kind: "found",
      text: "A lease ends in May",
      recordIds: [record.id],
    });
    await seedEntry(ownerId, subject, {
      kind: "next",
      text: "Ask about May",
      recordIds: [fromNote],
    });
    const release = await runsJobThatWaits(ownerId, subject, []);

    const card = await askToForget(userId, ownerId, record.pick);
    await approveForget(userId, card);
    release();

    await waitFor(async () => expect(await settledJobsOf(ownerId)).toEqual([]));
    expect(await textsOf(ownerId)).toEqual([]);
    expect(sentTexts().join("\n")).not.toContain("ends soon");
  });

  it("of a Note removes the Traces, the entry, and the sent result of a job that ended", async () => {
    const userId = 1_113_105;
    const ownerId = await ownerWhoWrote(userId);
    const record = await keepsNote(ownerId);
    const subject = await laterTask(ownerId, "Look at my papers");
    scriptModel([handsOver]);
    scriptJobModel([
      record.read,
      logs({ kind: "found", text: "It ends in May" }) as ScriptedJobStep,
      finishJob("The paper ends in May."),
    ]);
    await firesAgain(ownerId, subject.id);
    await waitFor(() =>
      expect(sentTexts()).toContain("The paper ends in May.")
    );
    expect(await runEndsOf(ownerId)).toHaveLength(1);

    const card = await askToForget(userId, ownerId, record.pick);
    await approveForget(userId, card);

    await waitFor(async () => expect(await settledJobsOf(ownerId)).toEqual([]));
    expect(await entriesOf(ownerId)).toEqual([]);
    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes("in May"))).toEqual([]);
  });

  it("asks once when a job that read nothing of it goes on and writes entries between the card and the tap", async () => {
    const userId = 1_113_106;
    const ownerId = await ownerWhoWrote(userId);
    const record = await keepsNote(ownerId);
    const subject = await laterTask(ownerId, "Look for a flat");
    const release = await runsJobThatWaits(ownerId, subject, []);
    const card = await askToForget(userId, ownerId, record.pick);
    release();
    await waitFor(() => expect(sentTexts().join("\n")).toContain("ends soon"));

    await approveForget(userId, card);

    expect(await settledJobsOf(ownerId)).toEqual(["done"]);
    expect(await runEndsOf(ownerId)).toHaveLength(1);
  });

  it("of a Note behind an entry that the Owner listed leaves each tool call with its result, and the next message gets a reply", async () => {
    const userId = 1_113_107;
    const ownerId = await ownerWhoWrote(userId);
    const record = await keepsNote(ownerId);
    const subject = await laterTask(ownerId, "Look at my papers");
    const entryId = await seedEntry(ownerId, subject, {
      kind: "found",
      text: `Paraphrase of the ${secret}`,
      recordIds: [record.id],
    });
    scriptModel([
      { callTool: workLogToolName, input: { op: "list" } },
      { say: "One entry is there." },
    ]);
    await say(userId, "What did you find?", fakeTelegram.sent.length);
    const runningTurn = "turn-that-runs";
    await execute(ownerId, [
      `INSERT INTO turn_progress (event_id, message, recorded_at) SELECT '${runningTurn}', message, recorded_at FROM conversation_messages WHERE instr(message, '"${workLogToolName}"') > 0 ORDER BY sequence`,
    ]);

    const card = await askToForget(userId, ownerId, record.pick);
    await approveForget(userId, card);

    const stored = await everyStoreText(ownerId);
    expect(
      stored.filter((row) => row.includes(entryId) || row.includes(secret))
    ).toEqual([]);
    const progress = await rowsOf<{ message: string }>(
      ownerId,
      `SELECT message FROM turn_progress WHERE event_id = '${runningTurn}' ORDER BY sequence`
    );
    expect(
      progress.map(({ message }) => JSON.parse(message) as unknown)
    ).toMatchObject([
      { role: "assistant", content: [{ type: "tool-call" }] },
      {
        role: "tool",
        content: [
          { type: "tool-result", output: { type: "text", value: "Forgotten" } },
        ],
      },
    ]);
    scriptModel([{ say: "It is sunny." }]);
    await say(userId, "How is the weather today?", fakeTelegram.sent.length);
    expect(sentTexts().at(-1)).toContain("It is sunny.");
  });
});
