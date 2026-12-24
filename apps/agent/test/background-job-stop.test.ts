import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { listBackgroundJobsToolName } from "../src/background-job/list-background-jobs-tool-name.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  endedJobPressNotice,
  stoppedJobPressNotice,
} from "../src/personal-agent/job-press.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import {
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  remindersUpToTheLimit,
  withoutEarlierItems,
} from "./job-change-limit.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

interface JobRow extends Record<string, SqlStorageValue> {
  job_id: string;
  workflow_instance_id: string;
  status: string;
  steps_done: number;
  instance_deleted_at: string | null;
}

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  state: string;
  channel_message_id: string | null;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  statement: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(statement).toArray()
  );

const jobsOf = (ownerId: string) =>
  rowsOf<JobRow>(ownerId, "SELECT * FROM background_jobs ORDER BY started_at");

const approvalsOf = (ownerId: string) =>
  rowsOf<ApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const reminderTextsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ text: string }>(
    ownerId,
    "SELECT text FROM schedules WHERE action != 'night_review'"
  );
  return withoutEarlierItems(rows.map(({ text }) => text));
};

const sentTexts = () => fakeTelegram.sent.map((sent) => sent.body.text);

const pressAnswerTexts = () =>
  fakeTelegram.pressAnswers.map(({ text }) => text);

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const instanceExists = async (instanceId: string) => {
  try {
    const instance = await env.BACKGROUND_JOBS.get(instanceId);
    await instance.status();
    return true;
  } catch {
    return false;
  }
};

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

const reminder = (text: string) =>
  ({
    callTool: setScheduleToolName,
    input: {
      action: { _tag: "SendText", text },
      localDueTime: "2031-03-02T09:00",
    },
  }) as const;

const keepWorking = (notepad: string) =>
  ({ callTool: keepWorkingToolName, input: { notepad } }) as const;

const finishJob = (result: string) =>
  ({ callTool: finishJobToolName, input: { result } }) as const;

const stopData = (jobId: string) => `undo:j${jobId}`;

const pressStop = (telegramUserId: number, jobId: string, sentIndex: number) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: stopData(jobId),
      messageId: fakeTelegramMessageIdAt(sentIndex),
    })
  );

const jobWithStatus = (ownerId: string, jobId: string, status: string) =>
  waitFor(async () => {
    const jobs = await jobsOf(ownerId);
    const job = jobs.find((row) => row.job_id === jobId);
    expect(job?.status).toBe(status);
    if (job === undefined) {
      throw new Error("The job is gone");
    }
    return job;
  });

const startParkedJob = async (telegramUserId: number, ownerId: string) => {
  scriptJobModel([
    ...remindersUpToTheLimit,
    reminder("Call the insurer"),
    keepWorking("Proposed."),
  ]);
  await startJobInChat(telegramUserId, "Read my Notes and remind me");
  const card = await waitFor(async () => {
    const [open] = await approvalsOf(ownerId);
    expect(open?.state).toBe("pending");
    if (open === undefined) {
      throw new Error("No card is open");
    }
    return open;
  });
  const [job] = await jobsOf(ownerId);
  if (job === undefined) {
    throw new Error("No job was started");
  }
  return { card, job: await jobWithStatus(ownerId, job.job_id, "running") };
};

const armAgainAfterTheDeleteTime = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance, state) => {
    const oneMinuteAgo = DateTime.formatIso(
      DateTime.subtract(DateTime.nowUnsafe(), { minutes: 1 })
    );
    state.storage.sql.exec(
      "UPDATE background_jobs SET ended_at = ?",
      oneMinuteAgo
    );
    return instance.runtime.runPromise(
      Schedules.pipe(Effect.flatMap((schedules) => schedules.rearm))
    );
  });

const lastChatPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const askToListJobs = (telegramUserId: number, reply: string) => {
  scriptModel([
    { callTool: listBackgroundJobsToolName, input: {} },
    { say: reply },
  ]);
  return telegramWebhook(
    textUpdate({
      fromUserId: telegramUserId,
      text: "What runs in the background?",
    })
  );
};

const threeJobsOneParked = async (telegramUserId: number) => {
  const ownerId = await awakeOwner(telegramUserId);
  const parked = await startParkedJob(telegramUserId, ownerId);
  const releaseJobs = holdJobModel();
  scriptJobModel([finishJob("First."), finishJob("Second.")]);
  await startJobInChat(telegramUserId, "Summarize my week");
  await waitFor(async () => expect(await jobsOf(ownerId)).toHaveLength(2));
  await startJobInChat(telegramUserId, "Summarize my month");
  await waitFor(async () => expect(await jobsOf(ownerId)).toHaveLength(3));
  return { ownerId, parked, releaseJobs };
};

const finishHeldJobs = async (ownerId: string, releaseJobs: () => void) => {
  releaseJobs();
  await waitFor(async () => {
    const jobs = await jobsOf(ownerId);
    expect(jobs.filter(({ status }) => status === "done")).toHaveLength(2);
  });
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(() => {
  resetJobModel();
});

describe(
  "Stop, list, and the limit of Background Jobs",
  { timeout: 60_000 },
  () => {
    it("puts a Stop button on the start reply, and a tap ends the running job at its next checkpoint with no result and deletes its instance", async () => {
      const ownerId = await awakeOwner(9301);
      const releaseJob = holdJobModel();
      scriptJobModel([finishJob("Too late.")]);
      await startJobInChat(9301, "Research flights for May");
      await waitFor(() => expect(sentTexts()).toEqual([startReply]));
      const [job] = await jobsOf(ownerId);
      if (job === undefined) {
        throw new Error("No job was started");
      }
      expect(fakeTelegram.sent[0]?.body.reply_markup?.inline_keyboard).toEqual([
        [{ text: "Stop", callback_data: stopData(job.job_id) }],
        [{ text: "Show me", callback_data: `undo:b${job.job_id}` }],
      ]);

      await pressStop(9301, job.job_id, 0);

      await jobWithStatus(ownerId, job.job_id, "stopped");
      await waitFor(() =>
        expect(pressAnswerTexts()).toContain(stoppedJobPressNotice)
      );
      releaseJob();
      await waitFor(async () => {
        const [stopped] = await jobsOf(ownerId);
        expect(stopped?.instance_deleted_at).not.toBeNull();
      });
      expect(await instanceExists(job.workflow_instance_id)).toBe(false);
      expect(
        fakeTelegram.edits.at(-1)?.body.reply_markup?.inline_keyboard ?? []
      ).toEqual([]);

      await pressStop(9301, job.job_id, 0);
      await waitFor(() =>
        expect(pressAnswerTexts()).toContain(endedJobPressNotice)
      );
      await scheduler.wait(500);
      expect(sentTexts()).toEqual([startReply]);
    });

    it("cancels the open card of a parked job on Stop, so a later tap runs nothing, and sends no result", async () => {
      const ownerId = await awakeOwner(9302);
      const { card, job } = await startParkedJob(9302, ownerId);
      scriptJobModel([finishJob("The Reminder is set.")]);

      await pressStop(9302, job.job_id, 0);

      await jobWithStatus(ownerId, job.job_id, "stopped");
      expect(await approvalsOf(ownerId)).toEqual([
        expect.objectContaining({ state: "withdrawn" }),
      ]);
      await telegramWebhook(
        pressUpdate({
          fromUserId: 9302,
          data: `approve:${card.pending_approval_id}`,
          messageId: Number(card.channel_message_id),
        })
      );
      await waitFor(async () => {
        const [stopped] = await jobsOf(ownerId);
        expect(stopped?.instance_deleted_at).not.toBeNull();
      });
      await scheduler.wait(500);
      expect(await reminderTextsOf(ownerId)).toEqual([]);
      expect(sentTexts()).not.toContain("The Reminder is set.");
    });

    it("deletes the instance of a stopped job when the alarm is armed again after its delete time", async () => {
      const ownerId = await awakeOwner(9307);
      const { job } = await startParkedJob(9307, ownerId);

      await pressStop(9307, job.job_id, 0);
      await jobWithStatus(ownerId, job.job_id, "stopped");
      await armAgainAfterTheDeleteTime(ownerId);

      await waitFor(async () => {
        const [stopped] = await jobsOf(ownerId);
        expect(stopped?.instance_deleted_at).not.toBeNull();
      });
      expect(await instanceExists(job.workflow_instance_id)).toBe(false);
    });

    it("lists the running and parked jobs of the Owner, and only theirs", async () => {
      const { ownerId, releaseJobs } = await threeJobsOneParked(9303);
      const otherOwnerId = await awakeOwner(9304);
      scriptJobModel([
        finishJob("First."),
        finishJob("Second."),
        finishJob("Third."),
      ]);
      await startJobInChat(9304, "Plan the trip of the other Owner");
      await waitFor(async () =>
        expect(await jobsOf(otherOwnerId)).toHaveLength(1)
      );

      await askToListJobs(9303, "Three jobs run.");

      await waitFor(() => expect(sentTexts()).toContain("Three jobs run."));
      const prompt = lastChatPromptText();
      expect(prompt).toContain("Read my Notes and remind me");
      expect(prompt).toContain("Summarize my week");
      expect(prompt).toContain("Summarize my month");
      expect(prompt).not.toContain("Plan the trip of the other Owner");
      expect(prompt.match(/"waitsForOwnerTap":true/gu)).toHaveLength(1);
      expect(prompt.match(/"waitsForOwnerTap":false/gu)).toHaveLength(2);
      await finishHeldJobs(ownerId, releaseJobs);
      const [otherJob] = await jobsOf(otherOwnerId);
      await jobWithStatus(otherOwnerId, otherJob?.job_id ?? "", "done");
    });

    it("refuses a 4th job while 3 run, also when one of them is parked, and starts nothing", async () => {
      const { ownerId, releaseJobs } = await threeJobsOneParked(9305);

      const sentBefore = fakeTelegram.sent.length;

      await startJobInChat(9305, "Also research hotels");

      await waitFor(() =>
        expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
      );
      expect(lastChatPromptText()).toContain("3 jobs of the Owner run already");
      const jobs = await jobsOf(ownerId);
      expect(jobs).toHaveLength(3);
      expect(jobs.every(({ status }) => status === "running")).toBe(true);
      await finishHeldJobs(ownerId, releaseJobs);
    });

    it("cancels the open job cards when the Owner is forgotten", async () => {
      const ownerId = await awakeOwner(9306);
      const { card } = await startParkedJob(9306, ownerId);

      const agent = await agentOf(ownerId);
      using port = await agent.backgroundJobs();
      await port.forgetEveryJob();

      expect(await jobsOf(ownerId)).toEqual([]);
      expect(await approvalsOf(ownerId)).toEqual([
        expect.objectContaining({ state: "withdrawn" }),
      ]);
      await telegramWebhook(
        pressUpdate({
          fromUserId: 9306,
          data: `approve:${card.pending_approval_id}`,
          messageId: Number(card.channel_message_id),
        })
      );
      await scheduler.wait(500);
      expect(await reminderTextsOf(ownerId)).toEqual([]);
    });
  }
);
