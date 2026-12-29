import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { BackgroundJobs } from "../src/background-job/background-jobs.ts";
import { JobWorkflowFailed } from "../src/background-job/job-workflow-failed.ts";
import { startJob } from "../src/background-job/start-job.ts";
import type { JobRequest } from "../src/background-job/start-job.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import type { Burst } from "../src/personal-agent/burst.ts";
import { reasonAfterRun } from "../src/wake-reason/wake-reason-values.ts";
import { resetJobModel, scriptJobModel } from "./fake-job-model.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import {
  finishJob,
  firesTask,
  handsOver,
  jobsOf,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { agentOf, say } from "./mcp-approval-flow.ts";
import { addOwner } from "./telegram-requests.ts";
import { capture, ringAlarm, startWatch } from "./trigger-flow.ts";
import { wakeReasonRowsOf, wakeReasonsOf } from "./wake-reason-rows.ts";

const slow = { timeout: 60_000 };

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

const requestOf = (scheduleId: string): JobRequest => ({
  subject: {
    origin: "schedule",
    schedule: {
      scheduleId,
      action: { _tag: "RunPrompt", prompt: "Look for a flat" },
      promptOrigin: "owner_asked",
    },
  },
  startEventId: `event-${scheduleId}`,
  data: { forwards: [], fileIds: [] },
  trust: {
    trustLevel: "owner",
    sourceConnections: [],
    ownAccountsRead: [],
    gotUntrustedFileText: false,
    mayHoldPrivateText: false,
    knowsPrivateText: false,
  },
  recordIds: [],
});

const chatRequest: JobRequest = {
  ...requestOf("chat"),
  subject: {
    origin: "owner_message",
    burst: [
      {
        _tag: "OwnerMessage",
        text: "Look for a flat",
        trustLevel: "owner",
      },
    ] as unknown as Burst,
  },
};

describe("the closed list of reasons", () => {
  it("keeps the more exact reason when the run ends", () => {
    expect(reasonAfterRun("unfinished", "subject_changed")).toBe(
      "subject_changed"
    );
    expect(reasonAfterRun("job_started", "nothing_useful")).toBe("job_started");
    expect(reasonAfterRun("no_free_place", "work_done")).toBe("no_free_place");
    expect(reasonAfterRun("no_free_place", "failed")).toBe("failed");
    expect(reasonAfterRun("paused", "work_done")).toBe("work_done");
    expect(reasonAfterRun("work_done", "interrupted")).toBe("work_done");
  });
});

describe("the reason of the start of a job", slow, () => {
  it("names the job of a Schedule, and the job that still runs at the next fire", async () => {
    const ownerId = await ownerWhoWrote(1_112_101);
    scriptModel([handsOver]);
    const scheduleId = await firesTask(ownerId, "Look for a flat", {
      repeats: true,
    });
    await waitFor(async () =>
      expect(await wakeReasonsOf(ownerId, "schedule")).toEqual(["job_started"])
    );
    await waitFor(async () => expect(await jobsOf(ownerId)).toHaveLength(1));
    await rowsOf(
      ownerId,
      `UPDATE background_jobs SET status = 'running', waits_for_place = 1, start_context = '{"goal":"Look for a flat","forwards":[],"fileIds":[]}'`
    );
    scriptModel([handsOver, { say: "The search still runs." }]);
    await rowsOf(
      ownerId,
      `UPDATE schedules SET next_due_at = '${new Date(Date.now() - 1000).toISOString()}' WHERE schedule_id = '${scheduleId}'`
    );
    await ringAlarm(ownerId);
    await waitFor(() =>
      expect(sentTexts()).toContain("The search still runs.")
    );

    await waitFor(async () =>
      expect(await wakeReasonsOf(ownerId, "schedule")).toEqual([
        "job_started",
        "already_running",
      ])
    );
    const rows = await wakeReasonRowsOf(ownerId);
    expect(new Set(rows.map(({ subject_id }) => subject_id))).toEqual(
      new Set([scheduleId])
    );
  });

  it("names a start with no free place and a start that failed", async () => {
    const ownerId = await ownerWhoWrote(1_112_103);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* refusedStarts() {
          const jobs = yield* BackgroundJobs;
          yield* startJob(chatRequest, {
            ...defaultBehaviorConfig,
            maxRunningBackgroundJobs: 0,
          }).pipe(Effect.flip);
          yield* startJob(requestOf("broken"), defaultBehaviorConfig).pipe(
            Effect.provideService(BackgroundJobs, {
              ...jobs,
              start: () =>
                Effect.fail(
                  new JobWorkflowFailed({
                    action: "start",
                    cause: "no Workflow",
                  })
                ),
            }),
            Effect.flip
          );
        })
      )
    );
    expect(await wakeReasonsOf(ownerId, "chat")).toEqual(["no_free_place"]);
    expect(await wakeReasonsOf(ownerId, "schedule")).toEqual([
      "job_not_started",
    ]);
  });
});

describe("the reason of a Trigger fire", slow, () => {
  it("tells the short run, its silence, and the job", async () => {
    const userId = 1_112_104;
    const ownerId = await addOwner(userId);
    await startWatch(userId, ownerId);
    await capture(userId, "invoice Bob 12", ["Bob sent an invoice."]);
    await waitFor(async () =>
      expect(await wakeReasonsOf(ownerId, "trigger")).toEqual(["work_done"])
    );

    scriptJobModel([finishJob("Ana sent one.")]);
    scriptModel([
      {
        callTool: notesToolName,
        input: { op: "add", text: "invoice Ana 40" },
      },
      { say: "Noted." },
      handsOver,
    ]);
    await say(userId, "note: invoice Ana 40", fakeTelegram.sent.length);
    await waitFor(() => expect(sentTexts()).toContain("Ana sent one."));

    const [watch] = await rowsOf<{ trigger_id: string }>(
      ownerId,
      "SELECT trigger_id FROM triggers"
    );
    const rows = await wakeReasonRowsOf(ownerId);
    expect(
      rows.map(({ subject_kind, subject_id, reason }) => [
        subject_kind,
        subject_id,
        reason,
      ])
    ).toEqual([
      ["trigger", watch?.trigger_id, "work_done"],
      ["trigger", watch?.trigger_id, "job_started"],
    ]);
  });
});
