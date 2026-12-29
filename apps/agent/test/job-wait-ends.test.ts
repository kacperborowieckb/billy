import { runInDurableObject } from "cloudflare:test";
import { DateTime } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { waitEndedByOwnerText } from "../src/background-job/job-wait-context.ts";
import { listBackgroundJobsToolName } from "../src/background-job/list-background-jobs-tool-name.ts";
import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { localTimeOf } from "../src/time/local-time.ts";
import { passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import { fakeModel, fakeTelegramMessageIdAt, scriptModel } from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  keepNote,
  noteIdOf,
} from "./forget-test-agent.ts";
import {
  finishJob,
  firesTask,
  handsOver,
  sentTexts,
} from "./job-start-flow.ts";
import {
  awakeOwner,
  capturesInvoice,
  hoursPass,
  inOrder,
  instanceStatusOf,
  jobEndsAs,
  jobPromptAt,
  jobRowAt,
  jobRowsOf,
  jobStepsOf,
  jobWaits,
  startsChatJob,
  tellsOwner,
  waitOf,
  waitsFor,
  watchIdOf,
} from "./job-wait-flow.ts";
import { press } from "./mcp-approval-flow.ts";
import { startMorning } from "./nights-and-briefs.ts";
import { startWatch } from "./trigger-flow.ts";
import {
  approveForget,
  askToForget,
  forgetsWatch,
} from "./trigger-forget-flow.ts";

const slow = { timeout: 60_000 };

useFakeClock();

beforeEach(() => {
  startMorning();
  resetJobModel();
});

const nothingGoesOn = async (jobModelCalls: number) => {
  const sent = sentTexts().length;
  hoursPass(30);
  await passTime(3000);
  expect(fakeJobModel.doGenerateCalls).toHaveLength(jobModelCalls);
  expect(sentTexts().slice(sent)).toEqual([]);
};

const topics = ["Flats", "Cars", "Boats"];

describe("Three waiting jobs", slow, () => {
  it("do not stop a new job of the chat, and get their places back after the Wait", async () => {
    const userId = 1_114_201;
    const ownerId = await awakeOwner(userId);
    await inOrder(topics, async (topic, index) => {
      await startsChatJob(userId, `Look at ${topic}`, [waitsFor(2)]);
      await jobWaits(ownerId, index);
    });

    hoursPass(2 - 10 / 3600);
    const release = holdJobModel();
    await startsChatJob(userId, "Sum up my Notes", [
      finishJob("one"),
      finishJob("two"),
      finishJob("three"),
      finishJob("four"),
    ]);
    expect(await jobRowAt(ownerId, 3)).toMatchObject({
      status: "running",
      waits_for_place: 0,
    });

    await passTime(12_000);
    const rows = await jobRowsOf(ownerId);
    expect(
      rows.map(({ waits_for_place }) => waits_for_place).toSorted()
    ).toEqual([0, 0, 0, 1]);
    release();
    await inOrder([0, 1, 2, 3], (index) => jobEndsAs(ownerId, "done", index));
    const steps = await jobStepsOf(ownerId);
    expect(steps.toSorted()).toEqual([1, 1, 1, 1, 2, 2, 2]);
  });

  it("do not stop a new job of a Scheduled Task", async () => {
    const userId = 1_114_202;
    const ownerId = await awakeOwner(userId);
    await inOrder(topics, async (topic, index) => {
      scriptModel([handsOver]);
      scriptJobModel([waitsFor(2)]);
      await firesTask(ownerId, `Look at ${topic}`);
      await jobWaits(ownerId, index);
    });

    scriptModel([handsOver]);
    scriptJobModel([finishJob("The new one.")]);
    await firesTask(ownerId, "Look at trains");

    await jobEndsAs(ownerId, "done", 3);
    await inOrder(topics, (_, index) => jobWaits(ownerId, index));
  });
});

describe("During the Wait", slow, () => {
  it("the Stop button ends the job", async () => {
    const userId = 1_114_203;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(2),
      finishJob("Too late."),
    ]);
    const { job_id } = await jobWaits(ownerId);

    await press(userId, `undo:j${job_id}`, fakeTelegramMessageIdAt(0));
    await jobEndsAs(ownerId, "stopped");

    await nothingGoesOn(1);
  });

  it("words of the Owner end the Wait, and the job reads them", async () => {
    const userId = 1_114_204;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(48, { notepad: "one flat so far" }),
      finishJob("One flat with a balcony."),
    ]);
    await jobWaits(ownerId);

    await tellsOwner(userId, "It must have a balcony", [
      {
        callTool: messageBackgroundJobToolName,
        input: { withMessageBefore: false },
      },
      { say: "The job knows it." },
    ]);
    await jobEndsAs(ownerId, "done");

    expect(jobPromptAt(1)).toContain("It must have a balcony");
    expect(jobPromptAt(1)).toContain(waitEndedByOwnerText);
    expect(jobPromptAt(1)).toContain("one flat so far");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
  });

  it("words that came in the step before the Wait do not rest until its end", async () => {
    const userId = 1_114_205;
    const ownerId = await awakeOwner(userId);
    const release = holdJobModel();
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(48),
      finishJob("One flat with a balcony."),
    ]);
    await tellsOwner(userId, "It must have a balcony", [
      {
        callTool: messageBackgroundJobToolName,
        input: { withMessageBefore: false },
      },
      { say: "The job knows it." },
    ]);
    release();
    await jobEndsAs(ownerId, "done");

    expect(jobPromptAt(1)).toContain("It must have a balcony");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
  });

  it("the list shows until when the job waits, in the local time of the Owner", async () => {
    const userId = 1_114_206;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [waitsFor(2)]);
    await jobWaits(ownerId);

    await tellsOwner(userId, "What do you do now?", [
      { callTool: listBackgroundJobsToolName, input: {} },
      { say: "One job waits." },
    ]);

    const wait = waitOf(await jobRowAt(ownerId));
    const localUntil = localTimeOf(
      DateTime.makeUnsafe(wait?.until ?? 0),
      DateTime.zoneMakeNamedUnsafe("Europe/Warsaw")
    );
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      `"waitsUntil":"${localUntil}"`
    );
  });

  it("the end of its Scheduled Task ends the job", async () => {
    const userId = 1_114_207;
    const ownerId = await awakeOwner(userId);
    scriptModel([handsOver]);
    scriptJobModel([waitsFor(2), finishJob("Too late.")]);
    const scheduleId = await firesTask(ownerId, "Look for a flat", {
      repeats: true,
    });
    await jobWaits(ownerId);

    await tellsOwner(userId, "Do not look any more", [
      { callTool: schedulesToolName, input: { op: "cancel", scheduleId } },
      { say: "It is off." },
    ]);
    await jobEndsAs(ownerId, "stopped");

    await nothingGoesOn(1);
  });
});

describe("A Forget during the Wait", slow, () => {
  it("of a Note that the job read ends the job and removes each instance", async () => {
    const userId = 1_114_208;
    const ownerId = await awakeOwner(userId);
    await keepNote(ownerId, "Falcon lease", "seed-note");
    await startsChatJob(userId, "Look at my papers", [
      waitsFor(1),
      { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
      waitsFor(3, { notepad: "The Falcon lease ends soon" }),
      finishJob("Too late."),
    ]);
    const first = await jobWaits(ownerId);
    hoursPass(1);
    const second = await jobWaits(ownerId, 0, 1);

    const card = await askToForget(userId, ownerId, {
      noteIds: [await noteIdOf(ownerId, "Falcon lease")],
    });
    await approveForget(userId, card);

    expect(await jobRowsOf(ownerId)).toEqual([]);
    expect(await instanceStatusOf(first.workflow_instance_id)).toBe("missing");
    expect(await instanceStatusOf(second.workflow_instance_id)).toBe("missing");
    await nothingGoesOn(3);
    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes("Falcon"))).toEqual([]);
  });

  it("of its subject ends the job", async () => {
    const userId = 1_114_209;
    const ownerId = await awakeOwner(userId);
    await startWatch(userId, ownerId);
    const watchId = await watchIdOf(ownerId);
    scriptJobModel([waitsFor(24, { watchId }), finishJob("Too late.")]);
    await capturesInvoice(userId, "invoice 7", [handsOver]);
    const { workflow_instance_id } = await jobWaits(ownerId);

    await forgetsWatch(userId, ownerId, watchId);

    expect(await jobRowsOf(ownerId)).toEqual([]);
    expect(await instanceStatusOf(workflow_instance_id)).toBe("missing");
    await nothingGoesOn(1);
  });

  it("of the Owner ends the job", async () => {
    const userId = 1_114_210;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(2),
      finishJob("Too late."),
    ]);
    const { workflow_instance_id } = await jobWaits(ownerId);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.ownerAccess().deleteOwnerData()
    ).catch((error: unknown) => {
      expect(String(error)).toContain("deleted");
    });

    expect(await instanceStatusOf(workflow_instance_id)).toBe("missing");
    hoursPass(30);
    await passTime(3000);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(1);
    expect(sentTexts()).toEqual(["I am on it."]);
  });
});
