import { and, asc, eq, isNull, lt } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { goalPlans } from "../goal-plan/goal-plan-schema.ts";
import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { goalHelps } from "../quiet-look/quiet-look-schema.ts";
import { daysHelpWaitsForBrief } from "../quiet-look/quiet-look-values.ts";
import { activeBriefScheduleId } from "../schedule/brief.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { WaitingResult, WayToOwner } from "./goals-report-schema.ts";

const daysUntilListed = 1;

interface UntoldResult {
  readonly helpId: string;
  readonly goalPlanId: string;
  readonly readyAt: string;
  readonly settledAt: string | null;
  readonly planState: string;
}

const untoldResults = Effect.gen(function* untoldResultsEffect() {
  const { database } = yield* AgentStorage;
  const listedBefore = DateTime.subtract(yield* DateTime.now, {
    days: daysUntilListed,
  });
  const rows: readonly UntoldResult[] = yield* database
    .select({
      helpId: goalHelps.helpId,
      goalPlanId: goalHelps.goalPlanId,
      readyAt: goalHelps.createdAt,
      settledAt: goalHelps.settledAt,
      planState: goalPlans.state,
    })
    .from(goalHelps)
    .innerJoin(goalPlans, eq(goalPlans.goalPlanId, goalHelps.goalPlanId))
    .where(
      and(
        eq(goalHelps.kind, "result"),
        isNull(goalHelps.toldAt),
        lt(goalHelps.createdAt, DateTime.formatIso(listedBefore))
      )
    )
    .orderBy(asc(goalHelps.createdAt));
  return rows;
});

const waitedToItsEnd = (readyAt: string, settledAt: string) =>
  DateTime.isGreaterThanOrEqualTo(
    DateTime.makeUnsafe(settledAt),
    DateTime.add(DateTime.makeUnsafe(readyAt), { days: daysHelpWaitsForBrief })
  );

const isListed =
  (release: DateTime.Utc) =>
  ({ readyAt, settledAt }: UntoldResult) =>
    settledAt === null ||
    (waitedToItsEnd(readyAt, settledAt) &&
      !DateTime.isLessThan(DateTime.makeUnsafe(settledAt), release));

const wayNow = Effect.gen(function* wayNowEffect() {
  const schedules = yield* Schedules;
  const preferences = yield* OwnerPreferences;
  const { goalPlanIds: muted } = yield* preferences.proactiveMutes;
  const { mode } = yield* preferences.ownWork;
  const hasBrief = Option.isSome(
    yield* activeBriefScheduleId({ schedules, journal: yield* Journal })
  );
  const hasLooks = (yield* schedules.listActive).some(
    ({ action }) => action._tag === "QuietLook"
  );
  return ({ goalPlanId, settledAt, planState }: UntoldResult): WayToOwner => {
    if (settledAt !== null) {
      return "dropped";
    }
    if (planState !== "active") {
      return "goal_not_active";
    }
    if (mode === "paused") {
      return "paused";
    }
    if (hasBrief) {
      return "brief";
    }
    if (muted.includes(goalPlanId)) {
      return "muted";
    }
    return hasLooks ? "quiet_look" : "none";
  };
});

export const waitingResultsSince = Effect.fnUntraced(
  function* waitingResultsSince(release: DateTime.Utc) {
    const wayOf = yield* wayNow;
    return (yield* untoldResults)
      .filter(isListed(release))
      .map((result): WaitingResult => ({
        helpId: result.helpId,
        goalPlanId: result.goalPlanId,
        readyAt: result.readyAt,
        way: wayOf(result),
      }));
  }
);
