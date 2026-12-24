import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { stopBackgroundJobToolName } from "../src/background-job/stop-background-job-tool-name.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-output.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeTelegram } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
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
  callTool: captureNoteToolName,
  input: { text: ferry },
} as const;

const keepsWorking = {
  callTool: keepWorkingToolName,
  input: { notepad: "The ferry is saved." },
} as const;

const finishes = (result: string) =>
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
      { callTool: stopBackgroundJobToolName, input: {} },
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

  it("is not told when the Owner undid it before", async () => {
    const userId = 1_154_306;
    const { ownerId } = await jobHoldsAfterItsChange(userId);
    const [undo] = await rowsOf<{ sequence: number }>(
      ownerId,
      "SELECT sequence FROM receipt_undos ORDER BY sequence DESC LIMIT 1"
    );
    await says(userId, "undo that note", [
      {
        callTool: undoReceiptItemToolName,
        input: { itemId: `u${undo?.sequence}` },
      },
      { say: "It is gone." },
    ]);

    await brief(ownerId);

    expect(lastText()).toBe("Good morning.");
  });
});
