import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Option, Schema } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import type { SetScheduleRequest } from "../src/schedule/schedules.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { runTraceRetentionWhenDue } from "../src/tracing/trace-retention.ts";
import { wakeReasonText } from "../src/wake-reason/wake-reason-text.ts";
import { WakeReasonsOfDaySchema } from "../src/wake-reason/wake-reasons-of-day-schema.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import { resetJobModel } from "./fake-job-model.ts";
import { pickNoGoal, resetLookModel } from "./fake-look-model.ts";
import {
  failModel,
  fakeMemoryReviewModel,
  fakeModel,
  fakeTraceRetention,
  holdMemoryReview,
  holdModel,
  scriptModel,
} from "./fakes.ts";
import { agentOf, execute } from "./forget-test-agent.ts";
import { finishes, reads, runsJob, searches } from "./goal-job-flow.ts";
import {
  brings,
  changesGoal,
  daysPass,
  forgetsGoal,
  goal,
  look,
  otherTopic,
  ownerWithGoal,
  picks,
  startGoal,
} from "./goal-looks.ts";
import {
  brief,
  briefEnds,
  fireDue,
  makeDue,
  says,
  startMorning,
} from "./nights-and-briefs.ts";
import { pauses, resumes } from "./own-work-flow.ts";
import {
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import { wakeReasonRowsOf, wakeReasonsOf } from "./wake-reason-rows.ts";

const slow = { timeout: 90_000 };

const goalReasonsOf = (ownerId: string) => wakeReasonsOf(ownerId, "goal_plan");

const scheduleReasonsOf = (ownerId: string) =>
  wakeReasonsOf(ownerId, "schedule");

const spends = (ownerId: string, task: string, costUsd: number) =>
  execute(ownerId, [
    `INSERT INTO model_usage (owner_id, recorded_at, task, model_id, cost_usd) VALUES ('${ownerId}', '${DateTime.formatIso(DateTime.nowUnsafe())}', '${task}', 'seeded', ${costUsd})`,
  ]);

const taskPrompt = "List my secret plans";

const setsTask = async (
  ownerId: string,
  request: Partial<SetScheduleRequest> = {}
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Schedules.pipe(
        Effect.flatMap((schedules) =>
          schedules.set({
            action: { _tag: "RunPrompt", prompt: taskPrompt },
            setBy: "owner",
            dueAt: DateTime.add(DateTime.nowUnsafe(), { days: 1 }),
            sourceEventId: crypto.randomUUID(),
            ...request,
          })
        )
      )
    )
  );

const runsTask = async (ownerId: string) => {
  await setsTask(ownerId);
  await makeDue(ownerId, `text = '${taskPrompt}'`);
  await fireDue(ownerId);
  await briefEnds(ownerId);
};

const firesNight = async (ownerId: string) => {
  await makeDue(ownerId, "action = 'night_review'");
  await fireDue(ownerId);
};

const runsLastEventAgain = (ownerId: string, table: string) =>
  execute(ownerId, [
    `UPDATE inbox_events SET state = 'pending' WHERE event_id IN (SELECT event_id FROM ${table})`,
  ]);

const operatorReads = (query: Record<string, string>, token?: string) =>
  sendToEdge(
    new Request(
      `https://agent.test/operator/wake-reasons?${new URLSearchParams(query).toString()}`,
      {
        headers: {
          Authorization: `Bearer ${token ?? env.OPERATOR_TOKEN}`,
        },
      }
    )
  );

const localToday = () =>
  DateTime.formatIsoDate(
    DateTime.setZone(
      DateTime.nowUnsafe(),
      DateTime.zoneMakeNamedUnsafe("Europe/Warsaw")
    )
  );

const lastPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

useFakeClock();

beforeEach(() => {
  startMorning();
  resetLookModel();
  resetJobModel();
});

describe("the reason of each goal in a Quiet Look", slow, () => {
  it("tells the chosen goal from the other goal", async () => {
    const userId = 1_112_001;
    const ownerId = await ownerWithGoal(userId);
    await says(userId, "I want to learn Spanish", startGoal("learn Spanish"));
    await briefEnds(ownerId);

    await look(ownerId, "first", [
      picks(["n1", "n2"]),
      otherTopic,
      brings("help one"),
    ]);

    const reasons = await goalReasonsOf(ownerId);
    expect(reasons.toSorted()).toEqual(["help_ready", "other_goal_chosen"]);
  });

  it("says that nothing was useful, and then that nothing was new", async () => {
    const ownerId = await ownerWithGoal(1_112_002);
    await look(ownerId, "first", [pickNoGoal]);
    await look(ownerId, "second");

    expect(await goalReasonsOf(ownerId)).toEqual([
      "nothing_useful",
      "nothing_new",
    ]);
  });

  it("says that earlier help waits, and that the goal is in its quiet week", async () => {
    const ownerId = await ownerWithGoal(1_112_003);
    const ignoresIt = async () => {
      await daysPass(ownerId, 2);
      await execute(ownerId, [
        "UPDATE proactive_messages SET outcome = 'ignored' WHERE outcome IS NULL AND sent_at IS NOT NULL",
      ]);
    };
    await look(ownerId, "first", [picks(), otherTopic, brings("help one")]);
    await changesGoal(ownerId);
    await look(ownerId, "second");
    await ignoresIt();
    await look(ownerId, "third", [picks(), brings("help two")]);
    await ignoresIt();
    await changesGoal(ownerId);
    await look(ownerId, "first");

    expect(await goalReasonsOf(ownerId)).toEqual([
      "help_ready",
      "waits_for_owner",
      "help_ready",
      "quiet_week",
    ]);
  });

  it("names a job that started", async () => {
    const ownerId = await ownerWithGoal(1_112_004);
    await runsJob(ownerId, [searches(), reads(), finishes()]);
    expect(await goalReasonsOf(ownerId)).toEqual(["job_started"]);
  });

  it("says that notes from outside text kept a goal from a job", async () => {
    const ownerId = await ownerWithGoal(1_112_005);
    await execute(ownerId, [
      "UPDATE goal_plans SET notes_trust_level = 'untrusted'",
    ]);
    await look(ownerId, "first", [pickNoGoal]);
    expect(await goalReasonsOf(ownerId)).toEqual(["not_trusted"]);
  });

  it.each([
    {
      reason: "budget",
      userId: 1_112_006,
      before: (ownerId: string) => spends(ownerId, "quiet_look", 0.4),
    },
    {
      reason: "daily_limit",
      userId: 1_112_007,
      before: (ownerId: string) =>
        execute(ownerId, [
          `INSERT INTO quiet_looks (event_id, started_at, result) VALUES ('earlier', '${DateTime.formatIso(DateTime.nowUnsafe())}', 'job_started')`,
        ]),
    },
  ])(
    "says $reason when it kept a goal from a job and the look found nothing",
    async ({ reason, userId, before }) => {
      const ownerId = await ownerWithGoal(userId);
      await before(ownerId);
      await look(ownerId, "first", [pickNoGoal]);
      expect(await goalReasonsOf(ownerId)).toEqual([reason]);
    }
  );

  it.each([
    {
      reason: "budget",
      userId: 1_112_010,
      before: (ownerId: string) => spends(ownerId, "quiet_look", 0.5),
    },
    {
      reason: "cost_limit",
      userId: 1_112_011,
      before: (ownerId: string) => spends(ownerId, "reply", 1000),
    },
    {
      reason: "paused",
      userId: 1_112_012,
      before: () => pauses(1_112_012),
    },
    {
      reason: "daily_limit",
      userId: 1_112_013,
      before: (ownerId: string) =>
        execute(
          ownerId,
          ["a", "b", "c"].map(
            (id) =>
              `INSERT INTO quiet_looks (event_id, started_at, result) VALUES ('${id}', '${DateTime.formatIso(DateTime.nowUnsafe())}', 'silent')`
          )
        ),
    },
    {
      reason: "no_time_zone",
      userId: 1_112_014,
      before: (ownerId: string) =>
        execute(ownerId, [
          "DELETE FROM owner_preferences WHERE key = 'time_zone'",
        ]),
    },
    {
      reason: "quiet_hours",
      userId: 1_112_015,
      before: (ownerId: string) =>
        execute(ownerId, [
          `INSERT OR REPLACE INTO owner_preferences (key, value, source, source_event_id, changed_at) VALUES ('quiet_hours', '{"start":"00:00","end":"23:00"}', 'owner', 'seed', '${DateTime.formatIso(DateTime.nowUnsafe())}')`,
        ]),
    },
  ])(
    "says $reason when the look ends early",
    async ({ reason, userId, before }) => {
      const ownerId = await ownerWithGoal(userId);
      await before(ownerId);
      await look(ownerId, "first");
      expect(await goalReasonsOf(ownerId)).toEqual([reason]);
    }
  );

  it("says that the model failed", async () => {
    const ownerId = await ownerWithGoal(1_112_020);
    await look(ownerId, "first", [picks(), otherTopic, { say: "no json" }]);
    expect(await goalReasonsOf(ownerId)).toEqual(["failed"]);
  });

  it("says that a late look gave its place to a later one", async () => {
    const ownerId = await ownerWithGoal(1_112_021);
    await makeDue(ownerId, "action = 'quiet_look'");
    await execute(ownerId, [
      "UPDATE schedules SET next_due_at = strftime('%Y-%m-%dT%H:%M:%fZ', next_due_at, '-2 hours') WHERE text = 'first'",
      "UPDATE schedules SET next_due_at = strftime('%Y-%m-%dT%H:%M:%fZ', next_due_at, '-1 hours') WHERE text = 'second'",
    ]);
    await fireDue(ownerId);
    await briefEnds(ownerId);

    const reasons = await goalReasonsOf(ownerId);
    expect(reasons.toSorted()).toEqual([
      "nothing_useful",
      "too_late",
      "too_late",
    ]);
  });

  it("names a look that a restart cut, and keeps a reason that was already known", async () => {
    const ownerId = await ownerWithGoal(1_112_022);
    await look(ownerId, "first", [pickNoGoal]);
    const runsAgain = async () => {
      await runsLastEventAgain(ownerId, "quiet_looks");
      await execute(ownerId, [
        "UPDATE schedules SET state = 'active', next_due_at = (SELECT due_at FROM inbox_events WHERE event_id IN (SELECT event_id FROM quiet_looks)) WHERE action = 'quiet_look' AND text = 'first'",
      ]);
      await fireDue(ownerId);
      await briefEnds(ownerId);
    };

    await runsAgain();
    expect(await goalReasonsOf(ownerId)).toEqual(["nothing_useful"]);

    await execute(ownerId, ["UPDATE wake_reasons SET reason = 'unfinished'"]);
    await runsAgain();
    expect(await goalReasonsOf(ownerId)).toEqual(["interrupted"]);
  });
});

describe("the reason of a Schedule", slow, () => {
  it.each([
    {
      reason: "work_done",
      userId: 1_112_030,
      before: () => scriptModel([{ say: "Three plans." }]),
    },
    {
      reason: "failed",
      userId: 1_112_031,
      before: () => failModel(1000),
    },
    {
      reason: "budget",
      userId: 1_112_032,
      before: (ownerId: string) =>
        spends(
          ownerId,
          "scheduled_task",
          defaultBehaviorConfig.scheduledTaskDailyCostBudgetUsd
        ),
    },
    {
      reason: "cost_limit",
      userId: 1_112_033,
      before: (ownerId: string) => spends(ownerId, "reply", 1000),
    },
    {
      reason: "paused",
      userId: 1_112_034,
      before: () => pauses(1_112_034),
    },
  ])("is $reason for a Scheduled Task", async ({ reason, userId, before }) => {
    const ownerId = await ownerWithGoal(userId);
    await before(ownerId);
    await runsTask(ownerId);
    expect(await scheduleReasonsOf(ownerId)).toEqual([reason]);
  });

  it("is open while the run waits in a pause, and tells the end after the resume", async () => {
    const userId = 1_112_040;
    const ownerId = await ownerWithGoal(userId);
    await setsTask(ownerId);
    const before = fakeModel.doGenerateCalls.length;
    const release = holdModel(before);
    await makeDue(ownerId, `text = '${taskPrompt}'`);
    await fireDue(ownerId);
    await advanceUntil(() =>
      expect(fakeModel.doGenerateCalls).toHaveLength(before + 1)
    );
    expect(await scheduleReasonsOf(ownerId)).toEqual(["unfinished"]);

    await pauses(userId);
    release();
    await advanceUntil(async () =>
      expect(await scheduleReasonsOf(ownerId)).toEqual(["paused"])
    );
    scriptModel([{ say: "Three plans." }]);
    await resumes(userId);
    await briefEnds(ownerId);
    expect(await scheduleReasonsOf(ownerId)).toEqual(["work_done"]);
  });

  it("tells a Night Review that ran from one that an Owner message stopped", async () => {
    const userId = 1_112_041;
    const ownerId = await ownerWithGoal(userId);
    await firesNight(ownerId);
    await briefEnds(ownerId);
    expect(await scheduleReasonsOf(ownerId)).toEqual(["nothing_useful"]);

    await says(userId, "a new day starts");
    const release = holdMemoryReview();
    const calls = fakeMemoryReviewModel.doGenerateCalls.length;
    await firesNight(ownerId);
    await advanceUntil(() =>
      expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(calls + 1)
    );
    scriptModel([{ say: "Hi." }]);
    await telegramWebhook(textUpdate({ fromUserId: userId, text: "hello" }));
    await advanceUntil(async () =>
      expect(await scheduleReasonsOf(ownerId)).toEqual([
        "nothing_useful",
        "owner_first",
      ])
    );
    release();
    await briefEnds(ownerId);
  });

  it("says that the Schedule changed before its work", async () => {
    const ownerId = await ownerWithGoal(1_112_042);
    await firesNight(ownerId);
    await briefEnds(ownerId);
    await runsLastEventAgain(ownerId, "wake_reasons");
    await execute(ownerId, ["DELETE FROM wake_reasons"]);
    await fireDue(ownerId);
    await briefEnds(ownerId);
    expect(await scheduleReasonsOf(ownerId)).toEqual(["subject_changed"]);
  });

  it("is not written for a Reminder, which is work of the Owner", async () => {
    const ownerId = await ownerWithGoal(1_112_043);
    await setsTask(ownerId, {
      action: { _tag: "SendText", text: "Go to the dentist" },
    });
    await makeDue(ownerId, "text = 'Go to the dentist'");
    await fireDue(ownerId);
    await briefEnds(ownerId);
    expect(await wakeReasonRowsOf(ownerId)).toEqual([]);
  });
});

describe("the reasons that the Operator reads", slow, () => {
  it("are by Owner and local day, one for each wake and subject, with no Owner text", async () => {
    const ownerId = await ownerWithGoal(1_112_050);
    await look(ownerId, "first", [picks(), otherTopic, brings("help one")]);
    await runsTask(ownerId);
    await brief(ownerId);

    const response = await operatorReads({ ownerId, day: localToday() });
    const body = await response.text();
    expect(response.status, body).toBe(200);
    const { timeZone, reasons } = Schema.decodeUnknownSync(
      Schema.fromJsonString(WakeReasonsOfDaySchema)
    )(body);

    expect(timeZone).toBe("Europe/Warsaw");
    expect(
      reasons.map(({ subjectKind, reason }) => [subjectKind, reason])
    ).toEqual([
      ["goal_plan", "help_ready"],
      ["schedule", expect.any(String)],
      ["schedule", "work_done"],
    ]);
    expect(
      new Set(
        reasons.map(({ eventId, subjectId }) => `${eventId} ${subjectId}`)
      ).size
    ).toBe(reasons.length);
    for (const text of [goal, "help one", taskPrompt]) {
      expect(body).not.toContain(text);
    }

    const otherDay = await operatorReads({ ownerId, day: "2026-01-01" });
    expect(await otherDay.json()).toMatchObject({ reasons: [] });
  });

  it("need the token, a known Owner, and a real day", async () => {
    const ownerId = await ownerWithGoal(1_112_051);
    const day = localToday();
    const statuses = await Promise.all([
      operatorReads({ ownerId, day }, "wrong"),
      operatorReads({ ownerId, day: "2026-02-30" }),
      operatorReads({ ownerId }),
      operatorReads({ ownerId: "nobody", day }),
    ]);
    expect(statuses.map(({ status }) => status)).toEqual([401, 400, 400, 404]);
  });

  it("go at the end of the Trace retention", async () => {
    const ownerId = await ownerWithGoal(1_112_052);
    await look(ownerId, "first", [pickNoGoal]);
    await execute(ownerId, [
      `UPDATE wake_reasons SET woke_at = '${DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { days: fakeTraceRetention.days, minutes: 1 }))}'`,
      "DELETE FROM trace_retention_runs",
    ]);
    await changesGoal(ownerId);
    await look(ownerId, "second", [pickNoGoal]);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        runTraceRetentionWhenDue({
          days: fakeTraceRetention.days,
          retryNotBefore: Option.none(),
        })
      )
    );

    expect(await goalReasonsOf(ownerId)).toEqual(["nothing_useful"]);
  });

  it("go with a Forget of the goal", async () => {
    const userId = 1_112_053;
    const ownerId = await ownerWithGoal(userId);
    await look(ownerId, "first", [pickNoGoal]);
    await forgetsGoal(userId, ownerId);
    expect(await goalReasonsOf(ownerId)).toEqual([]);
  });
});

describe("the chat", slow, () => {
  it("gets the reasons of a goal as facts from code, newest first", async () => {
    const userId = 1_112_060;
    const ownerId = await ownerWithGoal(userId);
    await look(ownerId, "first", [pickNoGoal]);
    await pauses(userId);
    await look(ownerId, "second");
    await resumes(userId);

    await says(userId, "why did you do nothing for my marathon?", [
      { callTool: goalPlanToolName, input: { op: "list" } },
      { say: "I looked in the morning, and then you paused me." },
    ]);

    const prompt = lastPrompt();
    const paused = prompt.indexOf(wakeReasonText.paused);
    expect(paused).toBeGreaterThan(-1);
    expect(prompt.indexOf(wakeReasonText.nothing_useful)).toBeGreaterThan(
      paused
    );
  });
});
