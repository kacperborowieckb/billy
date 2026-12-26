import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { testSitePath } from "../browser-trial/test-site/test-site.ts";
import { keepGoingQuestionText } from "../src/background-job/job-limits.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { ownerComputerStepName } from "../src/browser/owner-computer-forget-step.ts";
import { ForgetSteps } from "../src/forget/forget-steps.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  fakeJobLimits,
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import {
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const siteUrl = `https://site.test${testSitePath}`;
const startReply = "I am on it. The result comes as a message.";
const ownerWords = "Look at the site for me";
const modelCallTimeoutMillis = 30_000;

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  statement: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(statement).toArray()
  );

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const move = (callTool: string, input: object = {}): ScriptedJobStep => ({
  callTool,
  input,
});

const browse = move(runBrowserTaskToolName, {
  goal: "Find it on the site",
  startUrl: `${siteUrl}/flats`,
  locale: "en-GB",
});

const browseInOwnerWords = move(runBrowserTaskToolName, {
  goal: ownerWords,
  locale: "en-GB",
});

const notFound = move("finish", { result: "not_found", quotes: [] });

const finishJob = (result: string) => move(finishJobToolName, { result });

const startJob = async (telegramUserId: number, ownerId: string) => {
  const replies = sentTexts().length;
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: startReply },
  ]);
  await telegramWebhook(
    textUpdate({
      fromUserId: telegramUserId,
      text: ownerWords,
      messageId: 100 + replies,
    })
  );
  await waitFor(() => expect(sentTexts()[replies]).toBe(startReply));
  const jobs = await rowsOf<{ job_id: string }>(
    ownerId,
    "SELECT job_id FROM background_jobs ORDER BY started_at DESC LIMIT 1"
  );
  return { jobId: jobs[0]?.job_id ?? "", replyIndex: replies };
};

const stop = (
  telegramUserId: number,
  { jobId, replyIndex }: Awaited<ReturnType<typeof startJob>>
) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `undo:j${jobId}`,
      messageId: fakeTelegramMessageIdAt(replyIndex),
    })
  );

const tasksOf = async (ownerId: string) => {
  const entries = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM journal_entries WHERE kind = 'BrowserTaskRan' ORDER BY rowid"
  );
  return entries.map(({ record }) => {
    const { outcome, reason, steps } = JSON.parse(record);
    return { outcome, reason, steps };
  });
};

const machineRowsOf = (ownerId: string) =>
  rowsOf<{ event_id: string; cost_usd: number }>(
    ownerId,
    "SELECT event_id, cost_usd FROM model_usage WHERE task = 'browser_task' ORDER BY sequence"
  );

const jobModelCalls = () => fakeJobModel.doGenerateCalls.length;

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.hourCostUsd = 3600;
});

afterEach(() => {
  resetJobModel();
});

describe("The control of a Browser Task", { timeout: 60_000 }, () => {
  it("ends at a Stop during a step, runs no more moves, and keeps the machine time in Usage", async () => {
    const ownerId = await addOwner(9501);
    const click = fakeOwnerBrowser.holdNext("Click");
    scriptJobModel([browse, move("click", { element: 3 }), notFound]);
    const job = await startJob(9501, ownerId);
    await click.arrived;
    const calls = jobModelCalls();

    await stop(9501, job);

    await waitFor(async () =>
      expect(await tasksOf(ownerId)).toEqual([
        { outcome: "failed", reason: "stopped", steps: ["open"] },
      ])
    );
    expect(fakeOwnerBrowser.running).toBe(0);
    expect(jobModelCalls()).toBe(calls);
    const [row, ...others] = await machineRowsOf(ownerId);
    expect(others).toEqual([]);
    expect(row?.event_id).toBe(`${job.jobId}:1`);
    expect(row?.cost_usd).toBeGreaterThan(0);
    click.release();
  });

  it("lets a model call that runs at the Stop end with its Usage row, and takes no step after it", async () => {
    const ownerId = await addOwner(9502);
    const open = fakeOwnerBrowser.holdNext("Open");
    scriptJobModel([browse, move("click", { element: 3 }), notFound]);
    const job = await startJob(9502, ownerId);
    await open.arrived;
    const releaseModel = holdJobModel();
    const calls = jobModelCalls();
    open.release();
    await waitFor(() => expect(jobModelCalls()).toBe(calls + 1));

    await stop(9502, job);
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT status FROM background_jobs")
      ).toEqual([{ status: "stopped" }])
    );
    releaseModel();

    await waitFor(async () =>
      expect(await tasksOf(ownerId)).toEqual([
        { outcome: "failed", reason: "stopped", steps: ["open"] },
      ])
    );
    expect(jobModelCalls()).toBe(calls + 1);
    expect(fakeOwnerBrowser.running).toBe(0);
    expect(
      await rowsOf(
        ownerId,
        "SELECT sequence FROM model_usage WHERE task = 'background_job'"
      )
    ).toHaveLength(calls + 1);
  });

  it("ends at a Stop while the machine starts", async () => {
    const ownerId = await addOwner(9503);
    const start = fakeOwnerBrowser.holdNextStart();
    scriptJobModel([browse, notFound]);
    const job = await startJob(9503, ownerId);
    await start.arrived;

    await stop(9503, job);

    await waitFor(async () =>
      expect(await tasksOf(ownerId)).toEqual([
        { outcome: "failed", reason: "stopped", steps: [] },
      ])
    );
    expect(fakeOwnerBrowser.running).toBe(0);
    expect(await machineRowsOf(ownerId)).toHaveLength(1);
  });

  it("runs one task at a time for one Owner, and the second one waits for the first", async () => {
    const ownerId = await addOwner(9504);
    const firstStart = fakeOwnerBrowser.holdNextStart();
    const secondStart = fakeOwnerBrowser.holdNextStart();
    scriptJobModel([
      browse,
      browse,
      notFound,
      finishJob("First answer."),
      notFound,
      finishJob("Second answer."),
    ]);
    await startJob(9504, ownerId);
    await firstStart.arrived;
    await startJob(9504, ownerId);
    await waitFor(() => expect(jobModelCalls()).toBe(2));
    await scheduler.wait(200);
    expect(fakeOwnerBrowser.starts).toBe(1);

    firstStart.release();
    await secondStart.arrived;
    await waitFor(() => expect(sentTexts()).toContain("First answer."));
    secondStart.release();
    await waitFor(() => expect(sentTexts()).toContain("Second answer."));

    expect(fakeOwnerBrowser).toMatchObject({
      starts: 2,
      mostRunning: 1,
      running: 0,
    });
  });

  it("ends at a Stop while the task waits, and the running task goes on", async () => {
    const ownerId = await addOwner(9505);
    const start = fakeOwnerBrowser.holdNextStart();
    scriptJobModel([browse, browse, notFound, finishJob("First answer.")]);
    await startJob(9505, ownerId);
    await start.arrived;
    const waiting = await startJob(9505, ownerId);
    await waitFor(() => expect(jobModelCalls()).toBe(2));

    await stop(9505, waiting);
    await waitFor(async () =>
      expect(await tasksOf(ownerId)).toEqual([
        { outcome: "failed", reason: "stopped", steps: [] },
      ])
    );
    expect(fakeOwnerBrowser).toMatchObject({ starts: 1, running: 1 });

    start.release();
    await waitFor(() => expect(sentTexts()).toContain("First answer."));
    expect(await machineRowsOf(ownerId)).toHaveLength(1);
  });

  it("waits no longer than the time limit of its Job Turn", async () => {
    const ownerId = await addOwner(9506);
    fakeJobLimits.jobTurnTimeLimitMillis = modelCallTimeoutMillis + 2000;
    fakeOwnerBrowser.holdNextStart();
    scriptJobModel([browse, finishJob("I could not look.")]);
    await startJob(9506, ownerId);

    await waitFor(() => expect(sentTexts()).toContain("I could not look."));
    expect(await tasksOf(ownerId)).toEqual([
      { outcome: "failed", reason: "time_limit", steps: [] },
    ]);
    expect(fakeOwnerBrowser.running).toBe(0);
  });

  it("starts no task at a reached Owner Cost Limit, also when the machine time of the task before reached it", async () => {
    const ownerId = await addOwner(9507);
    fakeOwnerBrowser.hourCostUsd = 3_600_000 * 1000;
    const start = fakeOwnerBrowser.holdNextStart();
    scriptJobModel([
      browse,
      notFound,
      browseInOwnerWords,
      finishJob("The limit is reached."),
    ]);
    await startJob(9507, ownerId);
    await start.arrived;
    await scheduler.wait(20);
    start.release();

    await waitFor(() => expect(sentTexts()).toContain("The limit is reached."));
    expect(await tasksOf(ownerId)).toEqual([
      { outcome: "not_found", reason: undefined, steps: ["open"] },
      { outcome: "failed", reason: "cost_limit", steps: [] },
    ]);
    expect(fakeOwnerBrowser.starts).toBe(1);
  });

  it("ends during the task when the money of its job is used up, and the job then asks to keep going", async () => {
    const ownerId = await addOwner(9512);
    fakeJobLimits.jobCostCapUsd = 0.0000001;
    scriptJobModel([
      browse,
      move("scroll", { direction: "down" }),
      move("scroll", { direction: "down" }),
      move(keepWorkingToolName, { notepad: "The money is used up." }),
    ]);
    await startJob(9512, ownerId);

    await waitFor(async () =>
      expect(await tasksOf(ownerId)).toEqual([
        {
          outcome: "failed",
          reason: "job_cost_limit",
          steps: ["open", "scroll"],
        },
      ])
    );
    await waitFor(() => expect(sentTexts()).toContain(keepGoingQuestionText));
  });

  it("leaves no running machine after two dropped connections, and keeps the time of both sessions in Usage", async () => {
    const ownerId = await addOwner(9508);
    fakeOwnerBrowser.dropsAt = "Click";
    scriptJobModel([
      browse,
      move("click", { element: 3 }),
      move("click", { element: 3 }),
      finishJob("The browser failed."),
    ]);
    await startJob(9508, ownerId);

    await waitFor(() => expect(sentTexts()).toContain("The browser failed."));
    expect(await tasksOf(ownerId)).toEqual([
      {
        outcome: "failed",
        reason: "connection_dropped",
        steps: ["open", "open"],
      },
    ]);
    expect(fakeOwnerBrowser).toMatchObject({
      starts: 2,
      mostRunning: 1,
      running: 0,
    });
    expect(await machineRowsOf(ownerId)).toHaveLength(2);
  });

  it("ends at a Stop while a new browser starts after a dropped connection", async () => {
    const ownerId = await addOwner(9509);
    fakeOwnerBrowser.dropsAt = "Click";
    fakeOwnerBrowser.holdNextStart().release();
    const secondStart = fakeOwnerBrowser.holdNextStart();
    scriptJobModel([browse, move("click", { element: 3 }), notFound]);
    const job = await startJob(9509, ownerId);
    await secondStart.arrived;

    await stop(9509, job);

    await waitFor(async () =>
      expect(await tasksOf(ownerId)).toEqual([
        { outcome: "failed", reason: "stopped", steps: ["open"] },
      ])
    );
    expect(fakeOwnerBrowser).toMatchObject({ starts: 2, running: 0 });
    expect(await machineRowsOf(ownerId)).toHaveLength(2);
  });

  it("ends at a Stop while it waits for a late page", async () => {
    const ownerId = await addOwner(9511);
    scriptJobModel([
      move(runBrowserTaskToolName, {
        goal: "Find it on the site",
        startUrl: `${siteUrl}/blocked`,
        locale: "en-GB",
      }),
    ]);
    const job = await startJob(9511, ownerId);
    await waitFor(() => expect(fakeOwnerBrowser.starts).toBe(1));

    await stop(9511, job);

    await waitFor(async () =>
      expect(await tasksOf(ownerId)).toEqual([
        { outcome: "failed", reason: "stopped", steps: ["open"] },
      ])
    );
    expect(fakeOwnerBrowser.running).toBe(0);
  });

  it("ends at a Forget and opens no new browser after it", async () => {
    const ownerId = await addOwner(9510);
    const click = fakeOwnerBrowser.holdNext("Click");
    scriptJobModel([
      browse,
      move("click", { element: 3 }),
      finishJob("I could not look."),
    ]);
    await startJob(9510, ownerId);
    await click.arrived;

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        ForgetSteps.pipe(
          Effect.map(({ steps }) =>
            steps.find(({ name }) => name === ownerComputerStepName)
          ),
          Effect.flatMap((step) => step?.run("forget-1") ?? Effect.void)
        )
      )
    );

    await waitFor(() => expect(sentTexts()).toContain("I could not look."));
    expect(await tasksOf(ownerId)).toEqual([
      { outcome: "failed", reason: "stopped", steps: ["open"] },
    ]);
    expect(fakeOwnerBrowser).toMatchObject({ starts: 1, running: 0 });
  });
});
