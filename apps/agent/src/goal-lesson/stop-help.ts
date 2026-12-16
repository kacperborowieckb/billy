import { and, eq, inArray, isNull } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Effect } from "effect";

import { stopGoalJobsOfKinds } from "../goal-job/goal-job-rows.ts";
import { dropHelp } from "../goal-watch/goal-watch-rows.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { goalHelps } from "../quiet-look/quiet-look-schema.ts";
import type { SelfStartedKind } from "./goal-lesson-values.ts";

type Database = AgentStorage["Service"]["database"];

const dropUntoldHelp = Effect.fnUntraced(function* dropUntoldHelp(
  database: Database,
  goalPlanId: string,
  isDropped: SQL
) {
  const untold = yield* database
    .select({ helpId: goalHelps.helpId, triggerId: goalHelps.triggerId })
    .from(goalHelps)
    .where(
      and(
        eq(goalHelps.goalPlanId, goalPlanId),
        isDropped,
        isNull(goalHelps.toldAt),
        isNull(goalHelps.outcome)
      )
    );
  yield* Effect.forEach(
    untold,
    ({ helpId, triggerId }) =>
      dropHelp(database, {
        helpId,
        ...(triggerId === null ? {} : { triggerId }),
      }),
    { discard: true }
  );
});

export const stopHelpOfKinds = Effect.fnUntraced(function* stopHelpOfKinds(
  database: Database,
  goalPlanId: string,
  kinds: readonly SelfStartedKind[]
) {
  if (kinds.length === 0) {
    return;
  }
  yield* stopGoalJobsOfKinds(database, goalPlanId, kinds);
  yield* dropUntoldHelp(
    database,
    goalPlanId,
    inArray(goalHelps.selfStartedKind, [...kinds])
  );
});

export const stopHelpByOwner = Effect.fnUntraced(function* stopHelpByOwner(
  database: Database,
  goalPlanId: string,
  kinds: readonly SelfStartedKind[]
) {
  yield* stopHelpOfKinds(database, goalPlanId, kinds);
  if (kinds.includes("research")) {
    yield* dropUntoldHelp(
      database,
      goalPlanId,
      eq(goalHelps.kind, "web_search")
    );
  }
});
