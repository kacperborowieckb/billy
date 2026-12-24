import { env, runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  fakeJobModel,
  holdJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import { resetFakes, scriptModel } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import {
  finishJob,
  handsOver,
  jobsOf,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "./job-start-flow.ts";
import { agentOf, say } from "./mcp-approval-flow.ts";
import { addOwner } from "./telegram-requests.ts";

const jobStartsMigration = "20261223155439_job_starts";

const migrationsBefore = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < jobStartsMigration
  )
);

const migrationsWithJobStarts = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name <= jobStartsMigration
  )
);

const inStorage = <Value, Failure>(
  storage: DurableObjectStorage,
  work: Effect.Effect<Value, Failure, AgentStorage>,
  options?: Parameters<typeof AgentStorage.layer>[1]
) =>
  Effect.runPromise(
    work.pipe(
      Effect.provide(AgentStorage.layer(storage, options).pipe(Layer.orDie))
    )
  );

const oldStartContext = '{"goal":"Look for a flat","forwards":[],"fileIds":[]}';

const oldJobColumns =
  "job_id, owner_id, origin, status, workflow_instance_id, start_event_id, goal_plan_id, start_context, trust_level, source_connections, own_accounts_read, got_untrusted_file_text, may_hold_private_text, notepad, steps_done, work_millis, allowance_from_cost_usd, allowance_from_job_turns, allowance_from_work_millis, asks_to_keep_going, started_at, ended_at, instance_deleted_at, forget_id";

const insertsOldJobs = AgentStorage.pipe(
  Effect.flatMap(({ database }) =>
    database.run(
      sql`INSERT INTO background_jobs (job_id, owner_id, origin, status, workflow_instance_id, start_event_id, goal_plan_id, start_context, trust_level, source_connections, own_accounts_read, got_untrusted_file_text, may_hold_private_text, notepad, steps_done, work_millis, allowance_from_cost_usd, allowance_from_job_turns, allowance_from_work_millis, asks_to_keep_going, started_at) VALUES
        ('chat-job', 'owner', 'owner_message', 'running', 'chat-job', 'event-1', NULL, ${oldStartContext}, 'untrusted', '["mail"]', '["mail"]', 1, 1, 'half', 2, 900, 0.2, 1, 500, 1, '2026-12-23T10:00:00.000Z'),
        ('goal-job', 'owner', 'goal_plan', 'done', 'goal-job', 'event-2', 'plan-1', NULL, 'owner', '[]', '[]', 0, 0, NULL, 3, 100, 0, 0, 0, 0, '2026-12-23T11:00:00.000Z')`
    )
  )
);

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

describe("The Job starts migration", { timeout: 60_000 }, () => {
  it("keeps each job row of the version before", async () => {
    const agent = await personalAgentFor(
      env.PERSONAL_AGENT,
      OwnerIdSchema.make(await addOwner(1_111_201))
    );

    await runInDurableObject(agent, async (_instance, state) => {
      const oldRows = () =>
        state.storage.sql
          .exec(`SELECT ${oldJobColumns} FROM background_jobs ORDER BY job_id`)
          .toArray();
      await inStorage(state.storage, insertsOldJobs, {
        migrations: migrationsBefore,
      });
      const before = oldRows();
      expect(before).toHaveLength(2);

      await inStorage(state.storage, AgentStorage, {
        migrations: migrationsWithJobStarts,
      });

      expect(oldRows()).toEqual(before);
      expect(
        state.storage.sql
          .exec(
            "SELECT DISTINCT subject_id, asked_in_event_id, waits_for_place, kept_going FROM background_jobs"
          )
          .toArray()
      ).toEqual([
        {
          subject_id: null,
          asked_in_event_id: null,
          waits_for_place: 0,
          kept_going: 0,
        },
      ]);
    });
  });

  it("lets a chat job with the start context of the version before go on to its result", async () => {
    const userId = 1_111_202;
    const ownerId = await ownerWhoWrote(userId);
    const release = holdJobModel();
    scriptJobModel([keepWorking("half"), finishJob("One flat fits.")]);
    scriptModel([handsOver, { say: "I am on it." }]);
    await say(userId, "Look for a flat", 0);
    await waitFor(() =>
      expect(fakeJobModel.doGenerateCalls.length).toBeGreaterThan(0)
    );
    await rowsOf(
      ownerId,
      `UPDATE background_jobs SET start_context = '${oldStartContext}'`
    );
    await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.abort("deploy")
    ).catch(() => "restarted");
    release();

    await waitFor(() => expect(sentTexts()).toContain("One flat fits."));
    const [job, ...others] = await jobsOf(ownerId);
    expect(others).toEqual([]);
    expect(job).toMatchObject({ origin: "owner_message", status: "done" });
    expect(sentTexts()).toEqual(["I am on it.", "One flat fits."]);
  });
});
