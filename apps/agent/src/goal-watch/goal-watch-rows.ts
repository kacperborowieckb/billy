import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { plannedJobs } from "../planned-job/planned-job-schema.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { goalHelps, quietLooks } from "../quiet-look/quiet-look-schema.ts";
import { deleteTriggerRows } from "../trigger/trigger-drafts.ts";
import { triggers, triggerVersions } from "../trigger/trigger-schema.ts";
import { triggerDays } from "../trigger/trigger-values.ts";

type Database = AgentStorage["Service"]["database"];

type SuggestionRow = Pick<GoalHelp, "helpId" | "triggerId">;

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

export const markWatchSuggested = Effect.fnUntraced(
  function* markWatchSuggested(database: Database, lookEventId: string) {
    const watchSuggestedAt = yield* nowIso;
    yield* database
      .update(quietLooks)
      .set({ watchSuggestedAt })
      .where(eq(quietLooks.eventId, lookEventId));
    yield* database
      .update(plannedJobs)
      .set({ watchSuggestedAt })
      .where(eq(plannedJobs.startEventId, lookEventId));
  }
);

export const watchSuggestedSince = (database: Database, since: DateTime.Utc) =>
  database
    .select({ eventId: quietLooks.eventId })
    .from(quietLooks)
    .where(gte(quietLooks.watchSuggestedAt, DateTime.formatIso(since)))
    .union(
      database
        .select({ eventId: plannedJobs.plannedInEventId })
        .from(plannedJobs)
        .where(gte(plannedJobs.watchSuggestedAt, DateTime.formatIso(since)))
    )
    .limit(1)
    .pipe(Effect.map((rows) => rows.length > 0));

export const endSuggestedWatchFromNow = Effect.fnUntraced(
  function* endSuggestedWatchFromNow(database: Database, triggerId: string) {
    const endsAt = DateTime.add(yield* DateTime.now, { days: triggerDays });
    yield* database
      .update(triggerVersions)
      .set({ endsAt: DateTime.formatIso(endsAt) })
      .where(
        and(
          eq(triggerVersions.triggerId, triggerId),
          inArray(
            triggerVersions.triggerId,
            database
              .select({ triggerId: triggers.triggerId })
              .from(triggers)
              .where(eq(triggers.state, "proposed"))
          )
        )
      );
  }
);

const deleteProposedTrigger = Effect.fnUntraced(function* deleteProposedTrigger(
  database: Database,
  triggerId: string
) {
  const proposed = yield* database
    .select({ triggerId: triggers.triggerId })
    .from(triggers)
    .where(
      and(eq(triggers.triggerId, triggerId), eq(triggers.state, "proposed"))
    );
  yield* deleteTriggerRows(
    database,
    proposed.map((row) => row.triggerId)
  );
});

const passUntoldHelp = Effect.fnUntraced(function* passUntoldHelp(
  database: Database,
  helpId: string
) {
  yield* database
    .update(goalHelps)
    .set({
      outcome: "passed",
      messageEventId: null,
      settledAt: yield* nowIso,
    })
    .where(and(eq(goalHelps.helpId, helpId), isNull(goalHelps.toldAt)));
});

export const dropHelp = (
  database: Database,
  { helpId, triggerId }: SuggestionRow
) =>
  database.transaction(() =>
    Effect.gen(function* dropHelpEffect() {
      if (triggerId !== undefined) {
        yield* deleteProposedTrigger(database, triggerId);
      }
      yield* passUntoldHelp(database, helpId);
    })
  );

export const dropWatchSuggestionsOf = Effect.fnUntraced(
  function* dropWatchSuggestionsOf(database: Database, goalPlanId: string) {
    const suggestions = yield* database
      .select({ helpId: goalHelps.helpId, triggerId: goalHelps.triggerId })
      .from(goalHelps)
      .where(
        and(
          eq(goalHelps.goalPlanId, goalPlanId),
          eq(goalHelps.kind, "watch"),
          isNull(goalHelps.answer)
        )
      );
    yield* Effect.forEach(
      suggestions,
      ({ helpId, triggerId }) =>
        dropHelp(database, {
          helpId,
          ...(triggerId === null ? {} : { triggerId }),
        }),
      { discard: true }
    );
  }
);
