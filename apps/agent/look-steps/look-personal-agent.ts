import { DateTime, Effect } from "effect";

import { ownerZone } from "../eval/owner-clock.ts";
import { moveQuietHoursAwayFromNow } from "../eval/quiet-hours-away.ts";
import type { OwnerId } from "../src/owner-id.ts";
import {
  PersonalAgent,
  personalAgentFor,
} from "../src/personal-agent/personal-agent.ts";
import type { QuietLookResult } from "../src/quiet-look/quiet-look-values.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { daysLaterStatements } from "./days-later.ts";
import { lookCatalogFor } from "./look-mcp-hub.ts";

const controlEventId = "look-step";
const pollMillis = 50;

const dueLook = Effect.gen(function* dueLookEffect() {
  yield* ownerZone;
  yield* moveQuietHoursAwayFromNow(controlEventId);
  const dueAt = yield* DateTime.now;
  const { schedule } = yield* (yield* Schedules).set({
    action: { _tag: "QuietLook", slot: "first" },
    setBy: "owner",
    dueAt,
    sourceEventId: `${controlEventId}-${DateTime.formatIso(dueAt)}`,
  });
  return schedule.scheduleId;
});

export class LookPersonalAgent extends PersonalAgent {
  protected override readonly mcpCatalog = lookCatalogFor(this.env);

  async lookAfter(daysLater: number) {
    for (const statement of daysLaterStatements(daysLater)) {
      this.ctx.storage.sql.exec(statement);
    }
    const usageBefore = this.lookUsageRows();
    const looksBefore = this.looks().length;
    const scheduleId = await this.runtime.runPromise(dueLook);
    while (this.stillRuns(scheduleId)) {
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(pollMillis);
    }
    return {
      result: this.looks().slice(looksBefore).at(-1)?.result ?? null,
      usageRows: this.lookUsageRows() - usageBefore,
    };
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
