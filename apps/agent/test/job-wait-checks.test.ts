import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import {
  noActiveWatchRefusal,
  noRealTimeRefusal,
  noRoomForWaitRefusal,
  noTimeZoneRefusal,
  pastTimeRefusal,
  waitUntilToolName,
} from "../src/background-job/wait-until-tool.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import { scriptModel } from "./fakes.ts";
import { agentOf, execute } from "./forget-test-agent.ts";
import {
  finishJob,
  firesTask,
  handsOver,
  keepWorking,
  sentTexts,
} from "./job-start-flow.ts";
import {
  awakeOwner,
  hoursPass,
  jobEndsAs,
  jobPromptAt,
  jobRowAt,
  jobStepsOf,
  jobWaits,
  startsChatJob,
  waitOf,
  waitsFor,
} from "./job-wait-flow.ts";
import { startMorning } from "./nights-and-briefs.ts";
import { pauses, resumes } from "./own-work-flow.ts";
import { addOwner } from "./telegram-requests.ts";

const { maxActiveAgentSchedules } = defaultBehaviorConfig;

const seedAgentSchedules = async (ownerId: string, howMany: number) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedAgentSchedulesEffect() {
        const schedules = yield* Schedules;
        const now = yield* DateTime.now;
        for (let index = 0; index < howMany; index += 1) {
          yield* schedules.set({
            action: { _tag: "RunPrompt", prompt: `Agent ${index}` },
            setBy: "agent",
            dueAt: DateTime.add(now, { days: 30 + index }),
            sourceEventId: `seed-agent-${index}`,
          });
        }
      })
    )
  );

const spendsTheLimit = (ownerId: string) =>
  execute(ownerId, [
    `INSERT INTO model_usage (owner_id, event_id, recorded_at, task, model_id, cost_usd) VALUES ('${ownerId}', 'other', '${new Date().toISOString()}', 'reply', 'seeded', 1000)`,
  ]);

const migrationName = "job_waits";

const goesBackToTheVersionBefore = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), (_, state) => {
    const { sql } = state.storage;
    for (const column of ["wait", "runner_number", "runner_due_at"]) {
      sql.exec(`ALTER TABLE background_jobs DROP COLUMN ${column}`);
    }
    const removed = sql.exec(
      `DELETE FROM __drizzle_migrations WHERE name LIKE '%${migrationName}' RETURNING name`
    );
    expect(removed.toArray()).toHaveLength(1);
    state.abort("deploy");
  }).catch(() => "restarted");
};

useFakeClock();

beforeEach(() => {
  startMorning();
  resetJobModel();
});

describe("The checks at the start of a Wait", { timeout: 60_000 }, () => {
  it("tell the model why it cannot wait, and the step goes on", async () => {
    const userId = 1_114_101;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(-1),
      {
        callTool: waitUntilToolName,
        input: { notepad: "half", until: "2027-02-30T10:00" },
      },
      waitsFor(2, { watchId: "no-watch" }),
      waitsFor(2),
      finishJob("Done."),
    ]);
    await jobWaits(ownerId);

    expect(await jobStepsOf(ownerId)).toEqual([1]);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(4);
    for (const refusal of [
      pastTimeRefusal,
      noRealTimeRefusal,
      noActiveWatchRefusal,
    ]) {
      expect(jobPromptAt(3)).toContain(refusal);
    }
    expect(await jobRowAt(ownerId)).toMatchObject({ steps_done: 1 });
  });

  it("refuse a Wait when the time zone of the Owner is not known", async () => {
    const userId = 1_114_102;
    const ownerId = await addOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(2),
      finishJob("Done."),
    ]);
    await jobEndsAs(ownerId, "done");

    expect(jobPromptAt(1)).toContain(noTimeZoneRefusal);
    expect(await jobStepsOf(ownerId)).toEqual([1]);
  });

  it("count a waiting job toward the limit of active agent Schedules", async () => {
    const userId = 1_114_103;
    const ownerId = await awakeOwner(userId);
    await seedAgentSchedules(ownerId, maxActiveAgentSchedules - 1);
    await startsChatJob(userId, "Look for a flat", [waitsFor(2)]);
    await jobWaits(ownerId);
    await startsChatJob(userId, "Look for a car", [
      waitsFor(2),
      finishJob("No car."),
    ]);
    await jobEndsAs(ownerId, "done", 1);

    expect(jobPromptAt(-1)).toContain(
      noRoomForWaitRefusal(maxActiveAgentSchedules)
    );
  });
});

describe("The checks at the end of a Wait", { timeout: 60_000 }, () => {
  it("hold a job of a Scheduled Task while own work is paused", async () => {
    const userId = 1_114_104;
    const ownerId = await awakeOwner(userId);
    scriptModel([handsOver]);
    scriptJobModel([waitsFor(2), finishJob("Two flats fit.")]);
    await firesTask(ownerId, "Look for a flat", { repeats: true });
    await jobWaits(ownerId);

    await pauses(userId);
    hoursPass(3);
    await passTime(3000);
    expect(fakeJobModel.doGenerateCalls).toHaveLength(1);
    await jobWaits(ownerId);

    await resumes(userId);
    await jobEndsAs(ownerId, "done");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);
  });

  it("make no model call past the cost limit", async () => {
    const userId = 1_114_105;
    const ownerId = await awakeOwner(userId);
    await startsChatJob(userId, "Look for a flat", [
      waitsFor(2),
      finishJob("Two flats fit."),
    ]);
    await jobWaits(ownerId);
    await spendsTheLimit(ownerId);

    hoursPass(2);
    await advanceUntil(async () =>
      expect(waitOf(await jobRowAt(ownerId))?.ended).toBeDefined()
    );
    await passTime(3000);

    expect(fakeJobModel.doGenerateCalls).toHaveLength(1);
    expect(await jobRowAt(ownerId)).toMatchObject({ status: "running" });
  });
});

describe("A job of the version before the Wait", { timeout: 60_000 }, () => {
  it("goes on from its checkpoint, and can then wait", async () => {
    const userId = 1_114_106;
    const ownerId = await awakeOwner(userId);
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const release = holdJobModel(1);
    await startsChatJob(userId, "Look for a flat", [
      keepWorking("one flat so far"),
    ]);
    await advanceUntil(() =>
      expect(fakeJobModel.doGenerateCalls).toHaveLength(2)
    );
    expect(await jobRowAt(ownerId)).toMatchObject({ steps_done: 1 });
    scriptJobModel([
      keepWorking("lost with the deploy"),
      waitsFor(2, { notepad: "two flats so far" }),
      finishJob("Two flats fit."),
    ]);
    await goesBackToTheVersionBefore(ownerId);
    release();
    await jobWaits(ownerId);
    expect(await jobStepsOf(ownerId)).toEqual([1, 2]);

    hoursPass(2);
    await jobEndsAs(ownerId, "done");

    expect(jobPromptAt(-1)).toContain("two flats so far");
    expect(await jobStepsOf(ownerId)).toEqual([1, 2, 3]);
    await advanceUntil(() =>
      expect(sentTexts()).toEqual(["I am on it.", "Two flats fit."])
    );
  });
});
