import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import {
  waitEndedAtLatestText,
  waitEndedByDateText,
  waitEndedByFireText,
} from "../src/background-job/job-wait-context.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import { fakeModel, fakeTelegram } from "./fakes.ts";
import { agentOf } from "./forget-test-agent.ts";
import { finishJob, handsOver, sentTexts } from "./job-start-flow.ts";
import {
  awakeOwner,
  capturesInvoice,
  deletesInstance,
  hoursPass,
  instanceStatusOf,
  jobEndsAs,
  jobPromptAt,
  jobRowAt,
  jobRowsOf,
  jobStepsOf,
  jobWaits,
  startsChatJob,
  waitOf,
  waitsFor,
  watchIdOf,
} from "./job-wait-flow.ts";
import { startMorning } from "./nights-and-briefs.ts";
import { ringAlarm, startWatch } from "./trigger-flow.ts";

useFakeClock();

beforeEach(() => {
  startMorning();
  resetJobModel();
});

const search = {
  callTool: searchWebToolName,
  input: { query: "flats near the park" },
};

describe("A job that waits for a date", { timeout: 60_000 }, () => {
  it("goes on at the date with its notepad, trust facts, and used limits, and runs each step once", async () => {
    const userId = 1_114_001;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      search,
      waitsFor(2, { notepad: "one flat so far" }),
      finishJob("Two flats fit."),
    ]);
    const waiting = await jobWaits(ownerId);
    expect(waiting).toMatchObject({ steps_done: 1, trust_level: "untrusted" });
    expect(fakeJobModel.doGenerateCalls).toHaveLength(2);

    hoursPass(1);
    await passTime(2000);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(2);
    expect(sentTexts()).toEqual(["I am on it."]);

    hoursPass(1);
    const done = await jobEndsAs(ownerId, "done");
    await passTime(2000);

    expect(jobPromptAt(2)).toContain("one flat so far");
    expect(jobPromptAt(2)).toContain(waitEndedByDateText);
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(3);
    expect(done).toMatchObject({
      steps_done: 2,
      trust_level: "untrusted",
      source_connections: waiting.source_connections,
      runner_number: 1,
    });
    expect(sentTexts()).toEqual(["I am on it.", "Two flats fit."]);
  });

  it("goes on after its Workflow instance was deleted during the Wait", async () => {
    const userId = 1_114_002;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(2, { notepad: "one flat so far" }),
      finishJob("Two flats fit."),
    ]);
    const { workflow_instance_id } = await jobWaits(ownerId);
    await deletesInstance(workflow_instance_id);

    hoursPass(2);
    await jobEndsAs(ownerId, "done");
    await passTime(2000);

    expect(await instanceStatusOf(workflow_instance_id)).toBe("missing");
    expect(jobPromptAt(1)).toContain("one flat so far");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(2);
    expect(sentTexts()).toEqual(["I am on it.", "Two flats fit."]);
  });

  it("runs each step once when the instance of before the Wait wakes together with the new one", async () => {
    const userId = 1_114_003;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(2),
      finishJob("Two flats fit."),
    ]);
    const { job_id, workflow_instance_id } = await jobWaits(ownerId);
    const release = holdJobModel();

    await deletesInstance(workflow_instance_id);
    hoursPass(2);
    await env.BACKGROUND_JOBS.create({
      id: workflow_instance_id,
      params: { ownerId: OwnerIdSchema.make(ownerId), jobId: job_id },
    });
    await ringAlarm(ownerId);
    await passTime(2000);
    expect(await instanceStatusOf(workflow_instance_id)).toBe("complete");
    const agent = await agentOf(ownerId);
    using port = await agent.backgroundJobs();
    await port.failBackgroundJob(job_id, workflow_instance_id);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(2);
    expect(await jobRowAt(ownerId)).toMatchObject({ status: "running" });
    release();
    await jobEndsAs(ownerId, "done");
    await passTime(2000);

    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(2);
    expect(sentTexts()).toEqual(["I am on it.", "Two flats fit."]);
  });
});

describe("A job that waits for a watch", { timeout: 60_000 }, () => {
  it("goes on at the match and knows what code found", async () => {
    const userId = 1_114_004;
    const ownerId = await awakeOwner(userId);
    await startWatch(userId, ownerId);
    const watchId = await watchIdOf(ownerId);
    const sent = fakeTelegram.sent.length;
    await startsChatJob(userId, "Pay the next invoice", [
      waitsFor(24, { notepad: "no invoice yet", watchId }),
      finishJob("The invoice is there."),
    ]);
    const waiting = await jobWaits(ownerId);
    expect(waitOf(waiting)).toMatchObject({ triggerId: watchId });

    await capturesInvoice(userId, "invoice 7 for the roof", [
      { say: "A new invoice is there." },
    ]);
    await jobEndsAs(ownerId, "done");
    await passTime(2000);

    expect(jobPromptAt(1)).toContain(waitEndedByFireText);
    expect(jobPromptAt(1)).toContain("invoice 7 for the roof");
    expect(jobPromptAt(1)).toContain("no invoice yet");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
    expect(sentTexts().slice(sent)).toContain("The invoice is there.");
  });

  it("ends at its latest date with no match, and the job knows it", async () => {
    const userId = 1_114_005;
    const ownerId = await awakeOwner(userId);
    await startWatch(userId, ownerId);
    await startsChatJob(userId, "Pay the next invoice", [
      waitsFor(3, { watchId: await watchIdOf(ownerId) }),
      finishJob("No invoice came."),
    ]);
    await jobWaits(ownerId);

    hoursPass(3);
    await jobEndsAs(ownerId, "done");

    expect(jobPromptAt(1)).toContain(waitEndedAtLatestText);
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
    expect(waitOf(await jobRowAt(ownerId))).toMatchObject({
      ended: { by: "latest_date" },
    });
  });

  it("gets the next match of the watch that started it, and the Owner gets one message", async () => {
    const userId = 1_114_006;
    const ownerId = await awakeOwner(userId);
    await startWatch(userId, ownerId);
    const watchId = await watchIdOf(ownerId);
    scriptJobModel([
      waitsFor(24, { notepad: "first invoice seen", watchId }),
      finishJob("Two invoices are there."),
    ]);
    await capturesInvoice(userId, "invoice 7", [handsOver]);
    expect(await jobWaits(ownerId)).toMatchObject({
      origin: "trigger",
      subject_id: watchId,
    });
    const sent = fakeTelegram.sent.length;
    const chatCalls = fakeModel.doGenerateCalls.length;

    await capturesInvoice(userId, "invoice 8", []);
    await jobEndsAs(ownerId, "done");
    await passTime(2000);

    expect(jobPromptAt(1)).toContain("invoice 8");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
    expect(await jobRowsOf(ownerId)).toHaveLength(1);
    expect(fakeModel.doGenerateCalls).toHaveLength(chatCalls + 2);
    expect(sentTexts().slice(sent)).toEqual([
      "Noted.",
      expect.stringContaining("Two invoices are there."),
    ]);
  });
});
