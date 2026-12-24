import { DateTime, Effect, Layer } from "effect";

import { ownerZone } from "../eval/owner-clock.ts";
import { moveQuietHoursAwayFromNow } from "../eval/quiet-hours-away.ts";
import type { JobStatus } from "../src/background-job/background-job-values.ts";
import type { OwnerId } from "../src/owner-id.ts";
import {
  PersonalAgent,
  personalAgentFor,
} from "../src/personal-agent/personal-agent.ts";
import { liveTurnServices } from "../src/personal-agent/turn-services.ts";
import type { QuietLookResult } from "../src/quiet-look/quiet-look-values.ts";
import type { ScheduleAction } from "../src/schedule/schedule-action.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import type { TriggerState } from "../src/trigger/trigger-values.ts";
import { daysLaterStatements } from "./days-later.ts";
import type {
  JobWaitReport,
  NightReport,
  PlannedJobReport,
  QuietLookReport,
  WatchHourReport,
} from "./look-contract.ts";
import { lookCatalogFor } from "./look-mcp-hub.ts";
import { lookPageReader, pageReads, showPlaces } from "./look-page-reader.ts";

const controlEventId = "look-step";
const pollMillis = 50;

const isoTime = "%Y-%m-%dT%H:%M:%fZ";

const dueNow = Effect.fnUntraced(function* dueNow(action: ScheduleAction) {
  const dueAt = yield* DateTime.now;
  const { schedule } = yield* (yield* Schedules).set({
    action,
    setBy: "owner",
    dueAt,
    sourceEventId: `${controlEventId}-${DateTime.formatIso(dueAt)}`,
  });
  return schedule.scheduleId;
});

const dueLook = Effect.gen(function* dueLookEffect() {
  yield* ownerZone;
  yield* moveQuietHoursAwayFromNow(controlEventId);
  return yield* dueNow({ _tag: "QuietLook", slot: "first" });
});

const dueNight = dueNow({ _tag: "NightReview" });

const lookTurnServices = (env: Env, ownerId: OwnerId) =>
  Layer.mergeAll(liveTurnServices(env, ownerId), lookPageReader);

export class LookPersonalAgent extends PersonalAgent {
  protected override readonly mcpCatalog = lookCatalogFor(this.env);

  protected override readonly turnServices = lookTurnServices;

  async lookAfter(daysLater: number) {
    this.moveDaysLater(daysLater);
    const usageBefore = this.lookUsageRows();
    const looksBefore = this.looks().length;
    const scheduleId = await this.runtime.runPromise(dueLook);
    const jobsBefore = this.goalJobs().length;
    await this.hasRun(scheduleId);
    return {
      result: this.looks().slice(looksBefore).at(-1)?.result ?? null,
      usageRows: this.lookUsageRows() - usageBefore,
      goalJob: this.goalJobs().slice(jobsBefore).at(-1) ?? null,
    };
  }

  async nightAfter(daysLater: number): Promise<NightReport> {
    this.moveDaysLater(daysLater);
    await this.hasRun(await this.runtime.runPromise(dueNight));
    return {
      helps: this.ctx.storage.sql
        .exec<NightReport["helps"][number]>(
          "SELECT p.goal, h.self_started_kind AS kind, h.label FROM goal_helps h JOIN goal_plans p ON p.goal_plan_id = h.goal_plan_id WHERE h.self_started_kind IS NOT NULL ORDER BY h.rowid"
        )
        .toArray(),
    };
  }

  async runPlannedJob(): Promise<PlannedJobReport> {
    const [open] = this.ctx.storage.sql
      .exec<{ plannedJobId: string; scheduleId: string }>(
        "SELECT planned_job_id AS plannedJobId, schedule_id AS scheduleId FROM planned_jobs WHERE state = 'open' ORDER BY due_at LIMIT 1"
      )
      .toArray();
    if (open === undefined) {
      return { planned: null };
    }
    this.ctx.storage.sql.exec(
      `UPDATE schedules SET next_due_at = strftime('${isoTime}', 'now') WHERE schedule_id = ?`,
      open.scheduleId
    );
    await this.fireDueSchedules();
    await this.hasRun(open.scheduleId);
    return {
      planned: this.ctx.storage.sql
        .exec<NonNullable<PlannedJobReport["planned"]>>(
          "SELECT p.task, p.state, (SELECT j.status FROM background_jobs j WHERE j.start_event_id = p.start_event_id) AS job FROM planned_jobs p WHERE p.planned_job_id = ?",
          open.plannedJobId
        )
        .one(),
    };
  }

  async watchHour(places: number): Promise<WatchHourReport> {
    showPlaces(places);
    const readsBefore = pageReads();
    this.ctx.storage.sql.exec(
      `UPDATE triggers SET next_poll_at = strftime('${isoTime}', next_poll_at, '-65 minutes')`
    );
    await this.fireDueSchedules();
    while (this.dueWatches() > 0) {
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(pollMillis);
    }
    return {
      watches: this.ctx.storage.sql
        .exec<{ label: string; state: TriggerState }>(
          "SELECT v.label, t.state FROM triggers t JOIN trigger_versions v ON v.trigger_id = t.trigger_id AND v.version = t.version ORDER BY t.rowid"
        )
        .toArray(),
      readsBefore,
      readsAfter: pageReads(),
    };
  }

  async endJobWait(withoutInstance: boolean): Promise<JobWaitReport> {
    while (this.waitingJobs().length === 0 && this.runsJob()) {
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(pollMillis);
    }
    const [job] = this.waitingJobs();
    if (job === undefined) {
      return {
        waitedUntil: null,
        runnerBefore: null,
        runner: null,
        status: null,
        steps: 0,
      };
    }
    if (withoutInstance) {
      const instance = await this.env.BACKGROUND_JOBS.get(job.runner);
      await instance.delete();
    }
    await this.runtime.runPromise(moveQuietHoursAwayFromNow(controlEventId));
    this.ctx.storage.sql.exec(
      `UPDATE background_jobs SET wait = json_set(wait, '$.until', strftime('${isoTime}', 'now')) WHERE job_id = ?`,
      job.jobId
    );
    await this.fireDueSchedules();
    while (this.runsJob()) {
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(pollMillis);
    }
    const after = this.ctx.storage.sql
      .exec<{ status: JobStatus; steps: number; runner: string }>(
        "SELECT status, steps_done AS steps, workflow_instance_id AS runner FROM background_jobs WHERE job_id = ?",
        job.jobId
      )
      .one();
    return {
      ...after,
      waitedUntil: job.waitedUntil,
      runnerBefore: job.runner,
    };
  }

  private waitingJobs() {
    return this.ctx.storage.sql
      .exec<{ jobId: string; runner: string; waitedUntil: string }>(
        "SELECT job_id AS jobId, workflow_instance_id AS runner, json_extract(wait, '$.until') AS waitedUntil FROM background_jobs WHERE status = 'running' AND wait IS NOT NULL AND json_extract(wait, '$.ended') IS NULL ORDER BY started_at LIMIT 1"
      )
      .toArray();
  }

  private runsJob() {
    return (
      this.ctx.storage.sql
        .exec("SELECT job_id FROM background_jobs WHERE status = 'running'")
        .toArray().length > 0
    );
  }

  private moveDaysLater(daysLater: number) {
    for (const statement of daysLaterStatements(daysLater)) {
      this.ctx.storage.sql.exec(statement);
    }
  }

  private async hasRun(scheduleId: string) {
    while (this.stillRuns(scheduleId) || this.goalJobRuns()) {
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(pollMillis);
    }
  }

  private dueWatches() {
    return this.ctx.storage.sql
      .exec(
        `SELECT trigger_id FROM triggers WHERE state = 'active' AND next_poll_at <= strftime('${isoTime}', 'now')`
      )
      .toArray().length;
  }

  private stillRuns(scheduleId: string) {
    return (
      this.ctx.storage.sql
        .exec(
          "SELECT schedule_id FROM schedules WHERE schedule_id = ? AND state = 'active'",
          scheduleId
        )
        .toArray().length > 0
    );
  }

  private goalJobs() {
    return this.ctx.storage.sql
      .exec<NonNullable<QuietLookReport["goalJob"]>>(
        "SELECT status, budget_wait_until AS waitsForBudgetUntil, (SELECT count(*) FROM model_usage WHERE instr(event_id, job_id) = 1) AS usageRows, (SELECT coalesce(sum(cost_usd), 0) FROM model_usage WHERE instr(event_id, job_id) = 1) AS costUsd FROM background_jobs WHERE origin = 'goal_plan' ORDER BY started_at"
      )
      .toArray();
  }

  private goalJobRuns() {
    return this.goalJobs().some(
      ({ status, waitsForBudgetUntil }) =>
        status === "running" && waitsForBudgetUntil === null
    );
  }

  private looks() {
    return this.ctx.storage.sql
      .exec<{ result: QuietLookResult | null }>(
        "SELECT result FROM quiet_looks ORDER BY started_at"
      )
      .toArray();
  }

  private lookUsageRows() {
    return this.ctx.storage.sql
      .exec("SELECT task FROM model_usage WHERE task = 'quiet_look'")
      .toArray().length;
  }
}

export const lookPersonalAgentFor = (env: Env, ownerId: OwnerId) =>
  personalAgentFor(
    env.PERSONAL_AGENT as unknown as DurableObjectNamespace<LookPersonalAgent>,
    ownerId
  );
