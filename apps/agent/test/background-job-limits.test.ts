import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  costWaitStepName,
  jobTurnStepName,
} from "../src/background-job/background-job-workflow.ts";
import { keepGoingQuestionText } from "../src/background-job/job-limits.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  endedJobPressNotice,
  keptGoingPressNotice,
  stoppedJobPressNotice,
} from "../src/personal-agent/job-press.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import {
  fakeJobLimits,
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import {
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import { jobMessagesSent, turnsEnd } from "./turns-end.ts";

interface JobRow extends Record<string, SqlStorageValue> {
  job_id: string;
  status: string;
  steps_done: number;
  asks_to_keep_going: number;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const jobsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<JobRow>("SELECT * FROM background_jobs ORDER BY started_at")
      .toArray()
  );

const theOnlyJob = async (ownerId: string) => {
  const [job, ...others] = await jobsOf(ownerId);
  if (job === undefined || others.length > 0) {
    throw new Error("The Owner has not exactly one job");
  }
  return job;
};

const sentTexts = () => fakeTelegram.sent.map((sent) => sent.body.text);

const pressAnswerTexts = () =>
  fakeTelegram.pressAnswers.map(({ text }) => text);

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const lastEditedKeyboard = () =>
  fakeTelegram.edits.at(-1)?.body.reply_markup?.inline_keyboard;

const twoDigits = (value: number) => String(value).padStart(2, "0");

const warsawTimeAfter = (minutes: number) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(
    DateTime.toDateUtc(DateTime.add(DateTime.nowUnsafe(), { minutes }))
  );
  const valueOf = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return `${twoDigits(valueOf("hour"))}:${twoDigits(valueOf("minute"))}`;
};

const awakeOwner = async (telegramUserId: number) => {
  const ownerId = await ownerInWarsaw(telegramUserId);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      OwnerPreferences.pipe(
        Effect.flatMap((preferences) =>
          preferences.setQuietHours(
            { start: warsawTimeAfter(180), end: warsawTimeAfter(240) },
            defaultBehaviorConfig.quietHours,
            "setup"
          )
        )
      )
    )
  );
  return ownerId;
};

const startReply = "I am on it. The result comes as a message.";

const startJobInChat = (telegramUserId: number, text: string) => {
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: startReply },
  ]);
  return telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));
};

const keepWorking = (notepad: string) =>
  ({ callTool: keepWorkingToolName, input: { notepad } }) as const;

const finishJob = (result: string) =>
  ({ callTool: finishJobToolName, input: { result } }) as const;

const keepGoingData = (jobId: string) => `undo:k${jobId}`;

const stopData = (jobId: string) => `undo:j${jobId}`;

const press = (telegramUserId: number, data: string, sentIndex: number) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data,
      messageId: fakeTelegramMessageIdAt(sentIndex),
    })
  );

const pausedJob = async (ownerId: string) => {
  const paused = await waitFor(async () => {
    const job = await theOnlyJob(ownerId);
    expect(job).toMatchObject({ status: "running", asks_to_keep_going: 1 });
    expect(sentTexts()).toEqual([startReply, keepGoingQuestionText]);
    return job;
  });
  await jobMessagesSent(ownerId);
  return paused;
};

let jobModelCallsBefore = 0;

const jobModelCalls = () =>
  fakeJobModel.doGenerateCalls.length - jobModelCallsBefore;

beforeEach(() => {
  resetFakes();
  resetJobModel();
  jobModelCallsBefore = fakeJobModel.doGenerateCalls.length;
});

afterEach(() => {
  resetJobModel();
});

describe("Job limits and Keep going", { timeout: 60_000 }, () => {
  it("pauses at the step limit with one Keep going? message that names no amount, and Keep going continues the job to its result", async () => {
    fakeJobLimits.jobMaxJobTurns = 1;
    const ownerId = await awakeOwner(9401);
    scriptJobModel([
      keepWorking("Read the first half."),
      finishJob("The summary of both halves."),
    ]);

    await startJobInChat(9401, "Summarize my Notes of this year");

    const job = await pausedJob(ownerId);
    expect(job.steps_done).toBe(1);
    expect(keepGoingQuestionText).not.toMatch(/\d|\$|USD|cost/iu);
    expect(fakeTelegram.sent[1]?.body.reply_markup?.inline_keyboard).toEqual([
      [{ text: "Keep going", callback_data: keepGoingData(job.job_id) }],
      [{ text: "Stop", callback_data: stopData(job.job_id) }],
    ]);
    await scheduler.wait(500);
    expect(sentTexts()).toEqual([startReply, keepGoingQuestionText]);
    expect(jobModelCalls()).toBe(1);

    const releaseJob = holdJobModel();
    await press(9401, keepGoingData(job.job_id), 1);
    const stopOnlyKeyboard = [
      [{ text: "Stop", callback_data: stopData(job.job_id) }],
    ];
    await waitFor(() => {
      expect(pressAnswerTexts()).toContain(keptGoingPressNotice);
      expect(lastEditedKeyboard()).toEqual(stopOnlyKeyboard);
    });
    releaseJob();

    await waitFor(() =>
      expect(sentTexts()).toEqual([
        startReply,
        keepGoingQuestionText,
        expect.stringContaining("The summary of both halves."),
      ])
    );
    expect(await theOnlyJob(ownerId)).toMatchObject({
      status: "done",
      steps_done: 2,
      asks_to_keep_going: 0,
    });
    expect(lastEditedKeyboard()).toEqual(stopOnlyKeyboard);
  });

  it("pauses at the cost cap, and Stop on the question ends the job with no result", async () => {
    fakeJobLimits.jobCostCapUsd = 0.0000001;
    const ownerId = await awakeOwner(9402);
    scriptJobModel([
      keepWorking("Found three flights."),
      finishJob("Too late."),
    ]);

    await startJobInChat(9402, "Research flights for May");

    const job = await pausedJob(ownerId);
    await press(9402, stopData(job.job_id), 1);

    await waitFor(async () =>
      expect(await theOnlyJob(ownerId)).toMatchObject({ status: "stopped" })
    );
    await waitFor(() =>
      expect(pressAnswerTexts()).toContain(stoppedJobPressNotice)
    );
    await press(9402, keepGoingData(job.job_id), 1);
    await waitFor(() =>
      expect(pressAnswerTexts()).toContain(endedJobPressNotice)
    );
    await scheduler.wait(500);
    expect(sentTexts()).toEqual([startReply, keepGoingQuestionText]);
    expect(jobModelCalls()).toBe(1);
  });

  it("waits at the Owner Cost Limit with no message and no model call", async () => {
    const ownerId = await awakeOwner(9403);
    const releaseJob = holdJobModel();
    scriptJobModel([keepWorking("Read the first half."), finishJob("Done.")]);
    await startJobInChat(9403, "Summarize my Notes of this year");
    await waitFor(() => expect(sentTexts()).toEqual([startReply]));
    await turnsEnd(ownerId);

    const agent = await agentOf(ownerId);
    await agent.setCostLimit("daily", 0.0000001);
    releaseJob();

    await waitFor(async () =>
      expect(await theOnlyJob(ownerId)).toMatchObject({
        status: "running",
        steps_done: 1,
      })
    );
    await scheduler.wait(1000);
    expect(await theOnlyJob(ownerId)).toMatchObject({
      status: "running",
      steps_done: 1,
      asks_to_keep_going: 0,
    });
    expect(jobModelCalls()).toBe(1);
    expect(sentTexts()).toEqual([startReply]);
    const waiting = await theOnlyJob(ownerId);
    await press(9403, stopData(waiting.job_id), 0);
    await waitFor(() =>
      expect(pressAnswerTexts()).toContain(stoppedJobPressNotice)
    );
  });

  it("goes on after the cost reset and sends only its result", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.mockStepResult(
        { name: jobTurnStepName(2, 0) },
        {
          _tag: "CostLimitReached",
          resetsAt: DateTime.formatIso(
            DateTime.add(DateTime.nowUnsafe(), { days: 1 })
          ),
        }
      );
      await modifier.disableSleeps([{ name: costWaitStepName(2, 1) }]);
    });
    const ownerId = await awakeOwner(9404);
    scriptJobModel([
      keepWorking("Read the first half."),
      finishJob("Done after the reset."),
    ]);

    await startJobInChat(9404, "Summarize my Notes of this year");

    await waitFor(() =>
      expect(sentTexts()).toEqual([
        startReply,
        expect.stringContaining("Done after the reset."),
      ])
    );
    expect(await theOnlyJob(ownerId)).toMatchObject({
      status: "done",
      steps_done: 2,
    });
  });
});
