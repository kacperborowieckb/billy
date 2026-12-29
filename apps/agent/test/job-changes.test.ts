import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { backgroundJobsToolName } from "../src/background-job/background-jobs-tool-names.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { takeJobChangesFor } from "../src/background-job/untold-job-changes.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { changesToolName } from "../src/receipt/changes-tool-names.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram } from "./fakes.ts";
import { agentOf, execute, rowsOf } from "./forget-test-agent.ts";
import {
  brief,
  ownerWithBrief,
  says,
  startMorning,
} from "./nights-and-briefs.ts";
import { longWait } from "./nights.ts";

const ferry = "The ferry leaves at 9";
const savedFerry = `I saved the note "${ferry}".`;

const savesFerry = {
  callTool: notesToolName,
  input: { op: "add", text: ferry },
} as const;

const keepsWorking = {
  callTool: keepWorkingToolName,
  input: { notepad: "The ferry is saved." },
} as const;

const finishes = (result: unknown) =>
  ({ callTool: finishJobToolName, input: { result } }) as const;

const lastText = () => fakeTelegram.sent.at(-1)?.body.text;

const startsJob = async (userId: number, steps: readonly ScriptedJobStep[]) => {
  scriptJobModel(steps);
  await says(userId, "Go through my trip plan", [
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
};

const untoldChangesOf = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT job_id FROM background_job_changes WHERE shown_at IS NULL"
  );

const jobHoldsAfterItsChange = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  const { promise, resolve } = Promise.withResolvers<undefined>();
  await startsJob(userId, [
    savesFerry,
    keepsWorking,
    { waitsFor: promise },
    finishes("The plan is ready."),
  ]);
  await vi.waitFor(
    async () => expect(await untoldChangesOf(ownerId)).toHaveLength(1),
    longWait
  );
  await vi.waitFor(
    () => expect(fakeJobModel.doGenerateCalls).toHaveLength(3),
    longWait
  );
  return { ownerId, goesOn: () => resolve(undefined) };
};

useFakeClock();

beforeEach(() => {
  startMorning();
  resetJobModel();
});

describe("a change of a Background Job", { timeout: 60_000 }, () => {
  it("is told in the next message of the job, and not again in the Brief", async () => {
    const { ownerId, goesOn } = await jobHoldsAfterItsChange(1_154_301);
    const sent = fakeTelegram.sent.length;

    goesOn();

    await vi.waitFor(
      () => expect(lastText()).toBe(`The plan is ready.\n\n${savedFerry}`),
      longWait
    );
    expect(fakeTelegram.sent).toHaveLength(sent + 1);
    await brief(ownerId);
    expect(lastText()).toBe("Good morning.");
  });

  it("gets no sentence of code when the result names it", async () => {
    const userId = 1_154_302;
    const ownerId = await ownerWithBrief(userId);
    const result = `I kept this: ${ferry}.`;

    await startsJob(userId, [savesFerry, finishes(result)]);

    await vi.waitFor(() => expect(lastText()).toBe(result), longWait);
    expect(await untoldChangesOf(ownerId)).toEqual([]);
  });

  it("gets no sentence when an earlier text of the result names it", async () => {
    const userId = 1_154_307;
    await ownerWithBrief(userId);
    const sent = fakeTelegram.sent.length;

    await startsJob(userId, [
      savesFerry,
      finishes([{ text: `I kept this: ${ferry}.` }, { text: "All set." }]),
    ]);

    await vi.waitFor(() => expect(lastText()).toBe("All set."), longWait);
    expect(fakeTelegram.sent).toHaveLength(sent + 3);
  });

  it("is told once in the Brief when the job sent nothing before it", async () => {
    const { ownerId, goesOn } = await jobHoldsAfterItsChange(1_154_303);

    const instructions = await brief(ownerId);

    expect(instructions).not.toContain(ferry);
    expect(lastText()).toBe(`Good morning.\n\n${savedFerry}`);
    expect(fakeTelegram.sent.at(-1)?.body.reply_markup).toBeUndefined();

    goesOn();
    await vi.waitFor(
      () => expect(lastText()).toBe("The plan is ready."),
      longWait
    );
    await brief(ownerId);
    expect(lastText()).toBe("Good morning.");
  });

  it("is told in the Brief after a stop, also when the model has nothing to say", async () => {
    const userId = 1_154_304;
    const { ownerId } = await jobHoldsAfterItsChange(userId);
    await says(userId, "stop that", [
      { callTool: backgroundJobsToolName, input: { op: "stop" } },
      { say: "I stopped it." },
    ]);

    await brief(ownerId, [{ say: "" }]);

    expect(lastText()).toBe(savedFerry);
  });

  it("stays due after a Brief that failed", async () => {
    const { ownerId } = await jobHoldsAfterItsChange(1_154_305);
    const down = { error: "down" };

    await brief(ownerId, [down, down, down]);
    expect(lastText()).not.toContain(ferry);
    fakeTelegram.answerWith("refuse");
    await brief(ownerId);
    fakeTelegram.answerWith("confirm");
    await brief(ownerId);

    expect(lastText()).toBe(`Good morning.\n\n${savedFerry}`);
  });

  it("is told in the next message of the job after a Brief that failed", async () => {
    const { ownerId, goesOn } = await jobHoldsAfterItsChange(1_154_308);
    const down = { error: "down" };
    await brief(ownerId, [down, down, down]);

    goesOn();

    await vi.waitFor(
      () => expect(lastText()).toBe(`The plan is ready.\n\n${savedFerry}`),
      longWait
    );
  });

  it("belongs to a Brief that did not end, and no job message takes it", async () => {
    const { ownerId } = await jobHoldsAfterItsChange(1_154_309);
    const [change] = await rowsOf<{ job_id: string }>(
      ownerId,
      "SELECT job_id FROM background_job_changes"
    );
    const now = DateTime.formatIso(DateTime.nowUnsafe());
    const taken = await runInDurableObject(
      await agentOf(ownerId),
      (instance, { storage }) => {
        const takes = () =>
          instance.runtime.runPromise(
            takeJobChangesFor({
              jobId: change?.job_id ?? "",
              messageId: "message",
            }).pipe(Effect.map(({ changeIds }) => changeIds.length))
          );
        return storage.transaction(async () => {
          storage.sql.exec(
            `INSERT INTO inbox_events (event_id, kind, schedule_id, due_at, received_at, state) VALUES ('brief', 'ScheduleFired', 'schedule', '${now}', '${now}', 'pending')`
          );
          storage.sql.exec(
            "UPDATE background_job_changes SET told_in = 'brief'"
          );
          const whilePending = await takes();
          storage.sql.exec(
            "UPDATE inbox_events SET state = 'done' WHERE event_id = 'brief'"
          );
          return { whilePending, afterwards: await takes() };
        });
      }
    );

    expect(taken).toEqual({ whilePending: 0, afterwards: 1 });
  });

  it.each([
    {
      name: "the send failed",
      userId: 1_154_310,
      release: "UPDATE background_job_messages SET state = 'waiting'",
    },
    {
      name: "a reset stopped the send",
      userId: 1_154_311,
      release:
        "UPDATE background_job_messages SET send_at = '2020-01-01T00:00:00.000Z'",
    },
    {
      name: "the message is gone",
      userId: 1_154_312,
      release: "DELETE FROM background_job_messages",
    },
  ])(
    "belongs to a job message that is being sent, and to the Brief after $name",
    async ({ userId, release }) => {
      const { ownerId } = await jobHoldsAfterItsChange(userId);
      await execute(ownerId, [
        "INSERT INTO background_job_messages (message_id, job_id, kind, text, trust_level, send_at, state) SELECT 'message', job_id, 'result', 'Later', 'owner', '2100-01-01T00:00:00.000Z', 'sending' FROM background_job_changes",
        "UPDATE background_job_changes SET told_in = 'message'",
      ]);

      await brief(ownerId);
      expect(lastText()).toBe("Good morning.");

      await execute(ownerId, [release]);
      await brief(ownerId);
      expect(lastText()).toBe(`Good morning.\n\n${savedFerry}`);
    }
  );

  it("leaves a message that sent its pictures when a Brief told it first", async () => {
    const { ownerId } = await jobHoldsAfterItsChange(1_154_313);
    await brief(ownerId);
    expect(lastText()).toBe(`Good morning.\n\n${savedFerry}`);
    await execute(ownerId, [
      `INSERT INTO background_job_messages (message_id, job_id, kind, text, trust_level, send_at, state, items, items_sent) SELECT 'message', job_id, 'result', 'Pictures', 'owner', '2020-01-01T00:00:00.000Z', 'waiting', '[{"pictures":[{"fileId":"f","caption":"c"}]}]', 1 FROM background_jobs`,
    ]);

    await brief(ownerId);

    expect(lastText()).toBe("Good morning.");
    expect(
      await rowsOf(ownerId, "SELECT message_id FROM background_job_messages")
    ).toEqual([]);
  });

  it("is not told when the Owner undid it before", async () => {
    const userId = 1_154_306;
    const { ownerId } = await jobHoldsAfterItsChange(userId);
    const [undo] = await rowsOf<{ sequence: number }>(
      ownerId,
      "SELECT sequence FROM receipt_undos ORDER BY sequence DESC LIMIT 1"
    );
    await says(userId, "undo that note", [
      {
        callTool: changesToolName,
        input: { op: "undo", itemId: `u${undo?.sequence}` },
      },
      { say: "It is gone." },
    ]);

    await brief(ownerId);

    expect(lastText()).toBe("Good morning.");
  });
});
